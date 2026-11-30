package study

import org.scalajs.dom
import scala.scalajs.js
import scala.concurrent.Future
import scala.scalajs.concurrent.JSExecutionContext.Implicits.queue
import scala.collection.mutable
import scala.util.{Success,Failure}

/** Browser clock, durable delivery queue and Markdown recording boundary. */
object WorkUI {
  import Main.{str,array}
  def now: BigInt=BigInt(math.max(0,dom.window.performance.now().toLong))
  def number(v: js.Dynamic): Long=if(js.typeOf(v)=="number")math.max(0,v.asInstanceOf[Double].toLong)else 0L
  def isAway: Boolean=dom.document.hidden || !dom.document.hasFocus()
  def uuid(): String=js.Dynamic.global.crypto.randomUUID().asInstanceOf[String]
  var inputType="edit"
  var active: Option[Recorder]=None
  val records=mutable.Map.empty[String,Recorder]
  var timer=0
  def limitOf(raw: String): Long={
    val header=if(raw.startsWith("---\n"))raw.split("\n---",2).head else ""
    val pattern="^limit:\\s*(\\d+(?:\\.\\d+)?)\\s*([sm])\\s*(?:#.*)?$".r
    header.linesIterator.flatMap(pattern.findFirstMatchIn).nextOption().map(m=>(m.group(1).toDouble*(if(m.group(2)=="m")60000 else 1000)).toLong).filter(n=>n>0&&n<=86400000).getOrElse(0L)
  }
  class Recorder(val path: String,val problem: String,val limit: Long,initialText: String){
    val slot="study.work.session:"+path
    val existing=try{Option(dom.window.sessionStorage.getItem(slot))}catch{case _:Throwable=>None}
    val session=existing.getOrElse(uuid())
    val key="study.work.queue:"+session
    var seq=0L;var ack=0L;var attempt=1L;var text=initialText
    var pending=Vector.empty[js.Dynamic]
    var clock=Work.initial(now)
    var failure="";var storageFailure=false
    try{dom.window.sessionStorage.setItem(slot,session)}catch{case _:Throwable=>failure="Browser recovery storage is unavailable";storageFailure=true}
    var sending: Option[Future[Unit]]=None
    var lastPulse=now
    var nextRetry=BigInt(0);var failures=0
    try{
      Option(dom.window.localStorage.getItem(key)).foreach{raw=>
        val saved=js.JSON.parse(raw).asInstanceOf[js.Dynamic]
        if(str(saved.path)!=path||str(saved.problem)!=problem)throw new Exception("Problem changed; the previous editing queue is preserved in browser storage")
        seq=number(saved.seq);ack=number(saved.ack);attempt=math.max(1,number(saved.attempt));pending=array(saved.pending)
        if(pending.nonEmpty)text=str(saved.text)
        clock=Work.Clock(BigInt(number(saved.workMs)),BigInt(number(saved.coachMs)),BigInt(number(saved.awayMs)),now,if(str(saved.mode)=="finished")Work.Finished()else Work.Away())
      }
    }catch{case e:Throwable=>failure=Option(e.getMessage).getOrElse("Cannot restore work queue");storageFailure=true}
    def persist(): Unit={
      if(storageFailure)return
      try{dom.window.localStorage.setItem(key,js.JSON.stringify(js.Dynamic.literal(path=path,problem=problem,seq=seq.toDouble,ack=ack.toDouble,attempt=attempt.toDouble,text=text,pending=js.Array(pending*),workMs=clock.work.toDouble,coachMs=clock.coach.toDouble,awayMs=clock.away.toDouble,mode=if(clock.mode==Work.Finished())"finished"else"active")))}
      catch{case _:Throwable=>failure="Browser recovery storage is full or unavailable; keep this page open and copy the answer";storageFailure=true}
    }
    def capture(value: String,kind: String,source: String=""): Long={
      if(kind=="edit"&&value==text)return seq
      if(kind=="edit"&&clock.mode==Work.Finished()){attempt+=1;clock=Work.initial(now)}
      clock=Work.advance(clock,now);text=value;seq+=1
      pending=pending:+js.Dynamic.literal(session=session,seq=seq.toDouble,attempt=attempt.toDouble,kind=kind,inputType=source,at=new js.Date().toISOString(),text=text,workMs=clock.work.toDouble,coachMs=clock.coach.toDouble,awayMs=clock.away.toDouble)
      persist();display();seq
    }
    def mode(value: Work.Mode,kind: String): Unit={
      if(clock.mode!=Work.Finished()){clock=Work.switch(clock,value,now);capture(text,kind)}
    }
    def flush(target: Long=seq,keepalive: Boolean=false): Future[Unit]={
      if(storageFailure)return Future.failed(new Exception(failure))
      if(ack>=target)return Future.successful(())
      sending match {case Some(job)=>return job.flatMap(_=>flush(target,keepalive));case _=>()}
      var batch=Vector.empty[js.Dynamic];var size=0;var full=false
      pending.takeWhile(e=>number(e.seq)<=target).take(100).foreach{e=>val n=js.JSON.stringify(e).length;if(!full && size+n<=200000){batch=batch:+e;size+=n}else full=true}
      if(batch.isEmpty)return Future.failed(new Exception("Work event is too large to send"))
      val controller=new dom.AbortController();val timeout=dom.window.setTimeout(()=>controller.abort(),15000)
      val options=new dom.RequestInit{};options.method=dom.HttpMethod.POST;options.signal=controller.signal
      options.headers=js.Dictionary("content-type"->"application/json","x-study-coach"->CoachUI.token)
      options.body=js.JSON.stringify(js.Dynamic.literal(path=path,problem=problem,events=js.Array(batch*)))
      options.asInstanceOf[js.Dynamic].keepalive=keepalive
      val end=number(batch.last.seq)
      val job=dom.fetch("/api/coach/work",options).toFuture.flatMap(r=>r.json().toFuture.map{raw=>
        val data=raw.asInstanceOf[js.Dynamic];if(!r.ok)throw new Exception(str(data.error))
        if(str(data.session)!=session||number(data.seq)!=end)throw new Exception("Wrong work acknowledgement")
        ack=end;pending=pending.filter(e=>number(e.seq)>ack);failure="";persist()
      })
      sending=Some(job)
      job.transform{result=>dom.window.clearTimeout(timeout);sending=None;result match {case Failure(e)=>failure=Option(e.getMessage).getOrElse("Recording offline");failures=math.min(5,failures+1);nextRetry=now+BigInt(1000L*(1L<<failures));case _=>failures=0;nextRetry=BigInt(0)};display();result}.flatMap(_=>flush(target,keepalive))
    }
    def pulse(): Unit={
      clock=Work.advance(clock,now)
      if(now-lastPulse>=5000 && clock.mode!=Work.Finished()){lastPulse=now;capture(text,"tick")}
      if(pending.nonEmpty&&sending.isEmpty&&now>=nextRetry)flush().failed.foreach(_=>())
    }
  }
  def enter(frame: Coach.Frame): Coach.Frame={
    active.filter(_.path!=frame.path).foreach(r=>{r.mode(Work.Away(),"pause");r.flush().failed.foreach(_=>())})
    val r=records.getOrElseUpdate(frame.path,new Recorder(frame.path,frame.problem,limitOf(frame.problem),frame.draft))
    active=Some(r);if(r.clock.mode==Work.Finished()){r.attempt+=1;r.clock=Work.initial(now)};r.mode(if(isAway)Work.Away()else Work.Working(),if(r.seq==0)"open"else"resume")
    r.flush().failed.foreach(_=>())
    frame.copy(draft=r.text)
  }
  def edited(path: String,text: String): Unit=active.filter(_.path==path).foreach(_.capture(text,"edit",inputType))
  def before(w: Coach.Waiting): Future[js.Dynamic]={
    val relevant=Set[Coach.Kind](Coach.Chat(),Coach.Child(),Coach.Example(),Coach.Submit()).contains(w.kind)
    if(relevant){
      val r=active.filter(_.path==w.frame.path).getOrElse(throw new Exception("Work recording has not started"))
      if(r.clock.mode==Work.Finished()){r.attempt+=1;r.clock=Work.initial(now)}
      val seq=r.capture(w.frame.draft,"checkpoint");r.mode(Work.Coaching(),"coach")
      r.flush(seq).map(_=>js.Dynamic.literal(session=r.session,seq=seq.toDouble))
    }else if(w.kind==Coach.Load()||w.kind==Coach.FinishStudy()){
      if(w.kind==Coach.FinishStudy())active.foreach{r=>r.clock=Work.switch(r.clock,Work.Finished(),now);r.capture(r.text,"pause")}
      active.map(_.flush().map(_=>null.asInstanceOf[js.Dynamic])).getOrElse(Future.successful(null.asInstanceOf[js.Dynamic]))
    }else Future.successful(null.asInstanceOf[js.Dynamic])
  }
  def retry(w: Coach.Waiting,reference: js.Dynamic): Future[js.Dynamic]={
    val r=active.filter(_.path==w.frame.path).getOrElse(throw new Exception("Work recording has not started"))
    r.mode(Work.Coaching(),"coach");r.flush().map(_=>reference)
  }
  def after(w: Coach.Waiting,success: Boolean,currentText: String): Unit=records.get(w.frame.path).foreach{r=>
    if(w.kind==Coach.Submit()&&success){
      r.clock=Work.switch(r.clock,Work.Finished(),now);r.capture(w.frame.draft,"submitted")
      if(currentText!=w.frame.draft)r.capture(currentText,"edit","continued-during-submit")
    }else if(Set[Coach.Kind](Coach.Chat(),Coach.Child(),Coach.Example(),Coach.Submit()).contains(w.kind))r.mode(if(active.contains(r)&& !isAway)Work.Working()else Work.Away(),"resume")
    r.flush().failed.foreach(_=>())
  }
  def cancel(): Unit=active.foreach(_.mode(if(isAway)Work.Away()else Work.Working(),"resume"))
  def pause(): Unit=active.foreach(r=>{r.mode(Work.Away(),"pause");r.flush(keepalive=true).failed.foreach(_=>())})
  def formatted(ms: BigInt): String={val sec=ms/1000;s"${sec/60}:${(sec%60).toString.reverse.padTo(2,'0').reverse}"}
  def display(): Unit={
    val node=dom.document.getElementById("coach-work-status")
    if(node!=null)active.foreach{r=>
      val c=r.clock;val limit=if(r.limit>0)formatted(BigInt(r.limit))else CoachUI.t("not set","미설정")
      val remaining=if(r.limit>0)CoachUI.t(" · left "," · 남음 ")+formatted(Work.remaining(c,BigInt(r.limit)))else""
      val over=if(r.limit>0&&c.work>r.limit)CoachUI.t(" · overtime "," · 초과 ")+formatted(c.work-r.limit)else""
      val delivery=if(r.failure.nonEmpty)CoachUI.t(" · recording pending: "," · 기록 전송 대기: ")+r.failure else if(r.ack<r.seq)CoachUI.t(" · saving history…"," · 작성 이력 저장 중…")else CoachUI.t(" · history saved"," · 작성 이력 저장됨")
      node.textContent=CoachUI.t("Limit ","제한 ")+limit+CoachUI.t(" · solving "," · 풀이 ")+formatted(c.work)+CoachUI.t(" · coach wait "," · 코치 대기 ")+formatted(c.coach)+CoachUI.t(" · away "," · 다른 화면 ")+formatted(c.away)+remaining+over+delivery
    }
  }
  def mount(): Unit={
    if(timer==0)timer=dom.window.setInterval(()=>{active.foreach(_.pulse());display()},500)
    def presence(): Unit=active.foreach{r=>
      val waiting=CoachUI.model.pending match {case w:Coach.Waiting=>Set[Coach.Kind](Coach.Chat(),Coach.Child(),Coach.Example(),Coach.Submit()).contains(w.kind);case _=>false}
      r.mode(if(isAway)Work.Away()else if(waiting)Work.Coaching()else Work.Working(),if(isAway)"pause"else"resume")
    }
    dom.document.addEventListener("visibilitychange",(_:dom.Event)=>presence())
    dom.window.addEventListener("blur",(_:dom.Event)=>presence())
    dom.window.addEventListener("focus",(_:dom.Event)=>presence())
  }
}
