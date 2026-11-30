package study

import org.scalajs.dom
import scala.scalajs.js
import scala.scalajs.concurrent.JSExecutionContext.Implicits.queue
import scala.util.{Success,Failure}
import Coach.*

/** Unverified DOM/JSON/HTTP boundary over the verified Coach state machine. */
object CoachUI {
  import Main.{el,append,clear,button,str,bool,array,optionalText}
  val stage=dom.document.getElementById("stage")
  var model=Coach.initial
  // The server's catalogue of models and efforts per coach CLI; the screen only offers what it lists.
  case class ModelInfo(id: String, name: String, efforts: Vector[String])
  case class AgentInfo(id: String, name: String, models: Vector[ModelInfo], recModel: String, recEffort: String, fallback: String)
  var agents=Vector.empty[AgentInfo]
  val agentKey="study-coach-agent"
  val agentIds=Vector("codex","claude","qwen","agy")
  def decodeAgents(raw: js.Dynamic): Vector[AgentInfo]=array(raw).map{a=>
    AgentInfo(str(a.id),str(a.name),array(a.models).map(m=>ModelInfo(str(m.id),str(m.name),array(m.efforts).map(str))),str(a.recommended.model),str(a.recommended.effort),
      // What the CLI default resolves to, when the server knows it; display only.
      if(js.isUndefined(a.fallback)||a.fallback==null)"" else Vector(str(a.fallback.model),str(a.fallback.effort)).filter(_.nonEmpty).mkString(" · "))
  }
  def info(provider: String): Option[AgentInfo]=agents.find(_.id==provider)
  def listed(provider: String,id: String): Option[ModelInfo]=info(provider).flatMap(_.models.find(_.id==id))
  def recommended(provider: String): (String,String)=info(provider).map(a=>(a.recModel,a.recEffort)).getOrElse(("",""))
  /** The CLI default, or a listed model with an effort it supports. */
  def usable(provider: String,id: String,effort: String): Boolean=if(id=="")effort=="" else listed(provider,id).exists(m=>effort==""||m.efforts.contains(effort))
  /** Unverified browser storage: the last provider and each provider's choice, validated against the catalogue. First visit: Codex, recommended pair. */
  def initialAgent(): (String,String,String)={
    val stored=try{
      val v=js.JSON.parse(dom.window.localStorage.getItem(agentKey));val p=str(v.provider);val c=v.selectDynamic(p)
      Some((p,str(c.model),str(c.effort)))
    }catch{case _:Throwable=>scala.None}
    val provider=stored.map(_._1).filter(agentIds.contains).getOrElse("codex")
    stored.filter(c=>c._1==provider&&usable(provider,c._2,c._3)).map(c=>(provider,c._2,c._3)).getOrElse{val (m,e)=recommended(provider);(provider,m,e)}
  }
  def saveAgent(): Unit=try{
    val box=js.Dynamic.literal()
    try{val old=js.JSON.parse(dom.window.localStorage.getItem(agentKey));agentIds.foreach(k=>{val c=old.selectDynamic(k);if(!js.isUndefined(c))box.updateDynamic(k)(c)})}catch{case _:Throwable=>()}
    box.updateDynamic(model.provider)(js.Dynamic.literal(model=model.model,effort=model.effort));box.updateDynamic("provider")(model.provider)
    dom.window.localStorage.setItem(agentKey,js.JSON.stringify(box))
  }catch{case _:Throwable=>()}
  var token=""
  var notionReady=false
  var paths=Vector.empty[String]
  var reviewCards=0
  var reviewNotes=Vector.empty[String]
  var abort: Option[dom.AbortController]=scala.None
  var korean=dom.window.localStorage.getItem("drill-language")=="ko"
  var noteEditorOpen=false
  var sessionActive=false
  var observing=false
  var pollTimer=0
  // The wait indicator's poll: one timer, owned by the request it watches.
  var progressTimer=0
  var progressFetching=false
  var watched=BigInt(-1)
  var arrive=false
  var retryWork: js.Dynamic=null
  var retryId=""
  var retryDraft=""
  var retryPath=""
  val boxSizes=scala.collection.mutable.Map.empty[String,(String,String)]
  var workShare=0.6
  var workspaceWidth=1320.0
  def resizeWorkspace(width: Double): Unit={
    val available=dom.document.documentElement.clientWidth.toDouble
    workspaceWidth=math.max(math.min(760.0,available),math.min(available,width))
    stage.asInstanceOf[dom.html.Element].style.setProperty("--workspace-width",s"${workspaceWidth}px")
    val grip=dom.document.getElementById("coach-workspace-grip")
    if(grip!=null){grip.setAttribute("aria-valuemin",math.min(760.0,available).toInt.toString);grip.setAttribute("aria-valuemax",available.toInt.toString);grip.setAttribute("aria-valuenow",workspaceWidth.toInt.toString)}
  }
  def workspaceGrip(): dom.html.Element={
    val grip=el("div","coach-workspace-grip").asInstanceOf[dom.html.Element];grip.id="coach-workspace-grip";grip.tabIndex=0
    grip.setAttribute("role","separator");grip.setAttribute("aria-orientation","vertical")
    val label=t("Resize page width","페이지 전체 폭 조절");grip.setAttribute("aria-label",label);grip.title=label
    var pointer: Option[Double]=scala.None;var startX=0.0;var startWidth=0.0
    grip.addEventListener("pointerdown",(event:dom.Event)=>{val e=event.asInstanceOf[dom.PointerEvent];if(e.button==0){e.preventDefault();pointer=Some(e.pointerId);startX=e.clientX;startWidth=stage.getBoundingClientRect().width;grip.focus();grip.asInstanceOf[js.Dynamic].setPointerCapture(e.pointerId)}})
    grip.addEventListener("pointermove",(event:dom.Event)=>{val e=event.asInstanceOf[dom.PointerEvent];if(pointer.contains(e.pointerId))resizeWorkspace(startWidth+2*(e.clientX-startX))})
    Vector("pointerup","pointercancel","lostpointercapture").foreach(name=>grip.addEventListener(name,(_:dom.Event)=>pointer=scala.None))
    grip.onkeydown=(e:dom.KeyboardEvent)=>e.key match {
      case "ArrowLeft"=>e.preventDefault();resizeWorkspace(workspaceWidth-40)
      case "ArrowRight"=>e.preventDefault();resizeWorkspace(workspaceWidth+40)
      case "Home"=>e.preventDefault();resizeWorkspace(760)
      case "End"=>e.preventDefault();resizeWorkspace(dom.document.documentElement.clientWidth)
      case _=>()
    }
    grip
  }
  def resizable(node: dom.html.Element,id: String): dom.html.Element={
    node.id=id;node.classList.add("coach-resizable")
    boxSizes.get(id).foreach{(width,height)=>node.style.width=width;node.style.height=height}
    node
  }
  def divider(layout: dom.html.Element): dom.html.Element={
    val grip=el("div","coach-divider").asInstanceOf[dom.html.Element];grip.id="coach-divider";grip.tabIndex=0
    grip.setAttribute("role","separator");grip.setAttribute("aria-orientation","vertical")
    grip.setAttribute("aria-label",t("Resize answer and coach columns","답안과 코치 영역 폭 조절"))
    grip.setAttribute("aria-valuemin","25");grip.setAttribute("aria-valuemax","75")
    def resize(value: Double): Unit={
      workShare=math.max(0.25,math.min(0.75,value))
      layout.style.setProperty("--work-share",s"${workShare}fr");layout.style.setProperty("--coach-share",s"${1-workShare}fr")
      grip.setAttribute("aria-valuenow",math.round(workShare*100).toString)
    }
    var pointer: Option[Double]=scala.None
    grip.addEventListener("pointerdown",(event:dom.Event)=>{val e=event.asInstanceOf[dom.PointerEvent];if(e.button==0){e.preventDefault();pointer=Some(e.pointerId);grip.focus();grip.asInstanceOf[js.Dynamic].setPointerCapture(e.pointerId)}})
    grip.addEventListener("pointermove",(event:dom.Event)=>{val e=event.asInstanceOf[dom.PointerEvent];if(pointer.contains(e.pointerId)){val rect=layout.getBoundingClientRect();resize((e.clientX-rect.left)/rect.width)}})
    grip.addEventListener("pointerup",(_:dom.Event)=>pointer=scala.None)
    grip.addEventListener("pointercancel",(_:dom.Event)=>pointer=scala.None)
    grip.addEventListener("lostpointercapture",(_:dom.Event)=>pointer=scala.None)
    grip.onkeydown=(e:dom.KeyboardEvent)=>e.key match {
      case "ArrowLeft"=>e.preventDefault();resize(workShare-0.02)
      case "ArrowRight"=>e.preventDefault();resize(workShare+0.02)
      case "Home"=>e.preventDefault();resize(0.25)
      case "End"=>e.preventDefault();resize(0.75)
      case _=>()
    }
    resize(workShare);grip
  }
  def t(en: String,ko: String): String=if(korean)ko else en
  def decode(v: js.Dynamic): Frame=Frame(str(v.path),str(v.problem),str(v.draft),str(v.saved),str(v.version),str(v.dialogue),"","",bool(v.proposal),str(v.submission),str(v.nextProblem),str(v.learningStatus),optionalText(v.verdict),optionalText(v.grade))
  def decodeNote(v: js.Dynamic): Note=Note(str(v.path),str(v.markdown),str(v.saved),str(v.version),str(v.url),str(v.status),str(v.error),str(v.pending))
  def textArea(id: String,label: String,value: String)(edit: String=>Unit): dom.html.TextArea = {
    val a=el("textarea").asInstanceOf[dom.html.TextArea];a.id=id;a.setAttribute("aria-label",label);a.value=value;a.spellcheck=false;if(id=="coach-draft")a.maxLength=32000;a.disabled=model.pending match {case w:Waiting=>w.kind==Load();case _=>false}
    a.oninput=(e:dom.Event)=>{if(id=="coach-draft")WorkUI.inputType=Option(e.asInstanceOf[dom.InputEvent].inputType).getOrElse("edit");edit(a.value)};resizable(a,id);a
  }
  def indentAnswer(a: dom.html.TextArea, outdent: Boolean): Unit={
    val text=a.value;val from=a.selectionStart;val until=a.selectionEnd
    if(!outdent && from==until){
      a.asInstanceOf[js.Dynamic].setRangeText("  ",from,until,"end")
    }else{
      val lineStart=text.lastIndexOf("\n",from-1)+1
      val includedEnd=if(until>from && text.charAt(until-1)=='\n')until-1 else until
      val boundary=text.indexOf("\n",includedEnd);val lineEnd=if(boundary<0)text.length else boundary
      val lines=text.substring(lineStart,lineEnd).split("\n",-1).toVector
      val changed=lines.map{line=>if(!outdent)"  "+line else if(line.startsWith("\t"))line.drop(1)else line.drop(line.take(2).takeWhile(_==' ').length)}
      val firstDelta=changed.head.length-lines.head.length
      val totalDelta=changed.map(_.length).sum-lines.map(_.length).sum
      val nextStart=lineStart+math.max(0,from-lineStart+firstDelta)
      val nextEnd=if(from==until)nextStart else math.max(nextStart,until+totalDelta)
      a.asInstanceOf[js.Dynamic].setRangeText(changed.mkString("\n"),lineStart,lineEnd,"preserve")
      a.setSelectionRange(nextStart,nextEnd)
    }
    WorkUI.inputType=if(outdent)"outdent"else"indent";dispatch(Edit(a.value))
  }
  def action(label: String,id: String,enabled: Boolean)(f: =>Unit): dom.html.Button={
    val serial=model.serial;val b=button(label){if(serial==model.serial)f};b.id=id;b.disabled = !enabled;b
  }
  def notice(): dom.html.Element={
    val node=el("p","coach-status",model.notice).asInstanceOf[dom.html.Element]
    node.id="coach-notice";node.setAttribute("role","status");node.setAttribute("aria-live","polite");node
  }
  def dispatch(msg: Msg): Unit={
    msg match {
      case Completed(ticket,result,_) if accepts(model,ticket)=>model.pending match {case w:Waiting if w.kind==Chat()||w.kind==Submit()||w.kind==Example()||(w.kind==Child()&&result.path==model.frame.path)=>sessionActive=true;case _=>()}
      case NoteCompleted(ticket,_,_) if accepts(model,ticket)=>model.pending match {case w:Waiting if w.kind==FinishStudy()=>sessionActive=false;case _=>()}
      case _=>()
    }
    arrive=msg match {case Completed(ticket,_,_)=>accepts(model,ticket);case _=>false}
    val previous=model;val result=Coach.update(model,msg);model=result.model
    msg match {case Agent(_,_,_) if model!=previous=>saveAgent();case Edit(text)=>WorkUI.edited(model.frame.path,text);case Cancel()=>WorkUI.cancel();case Back() if model.frame.path!=previous.frame.path=>WorkUI.enter(model.frame);case _=>()}
    if(model.frame.path!="" && !paths.contains(model.frame.path))paths=paths:+model.frame.path
    if(model!=previous)msg match {case Edit(_)|Question(_)|EditNote(_)=>patch();case ObservedNote(_,_)=>patchNotes();case Stage(_,_)=>patchStage();case _=>render()}
    msg match {
      case Completed(ticket,_,_) if accepts(previous,ticket)=>previous.pending match {
        case w:Waiting if w.kind==Feedback()=>Option(dom.document.getElementById("coach-dialogue")).foreach(_.scrollIntoView(false))
        case _=>()
      }
      case _=>()
    }
    execute(result.effect)
  }
  def patch(): Unit={
    patchNotes();WorkUI.display()
    val send=dom.document.getElementById("coach-send");if(send!=null)send.asInstanceOf[dom.html.Button].disabled = !enabled(model,Chat())
    val submit=dom.document.getElementById("coach-submit");if(submit!=null)submit.asInstanceOf[dom.html.Button].disabled = !enabled(model,Submit())
    val dirty=dom.document.getElementById("coach-dirty");if(dirty!=null)dirty.textContent=if(Coach.dirty(model))t("Unsubmitted changes","제출하지 않은 변경")else t("No unsubmitted changes","제출하지 않은 변경 없음")
    val back=dom.document.getElementById("coach-back");if(back!=null)back.asInstanceOf[dom.html.Button].disabled = !ready(model)||Coach.dirty(model)||model.frame.question!=""
    val picker=dom.document.getElementById("coach-problem");if(picker!=null)picker.asInstanceOf[dom.html.Select].disabled = !enabled(model,Load())||Coach.stackUnsaved(model.parents)
    val next=dom.document.getElementById("coach-next");if(next!=null)next.asInstanceOf[dom.html.Button].disabled = !Coach.nextEnabled(model)
  }
  def providerName(id: String): String=id match {case "codex"=>"Codex";case "claude"=>"Claude Code";case "qwen"=>"Qwen Code";case _=>"agy"}
  /** The coach as the page already knows it: its name, then the model and effort when they are not the CLI default. */
  def agentLine(w: Waiting): String=Vector(providerName(w.provider),if(w.model=="")"" else listed(w.provider,w.model).map(_.name).getOrElse(w.model),w.effort).filter(_.nonEmpty).mkString(" · ")
  def stageLabel(stage: String): String=stage match {
    case "saving"=>t("Saving","저장 중")
    case "grading"=>t("Grading","채점 중")
    case "coach"=>t("Thinking","생각 중")
    case "checking"=>t("Checking","검증 중")
    case "opening"=>t("Opening","여는 중")
    case _=>t("Notes","노트")
  }
  /** Updates the indicator in place: the editors around it keep their focus, selection and scroll. */
  def paint(node: dom.Element,w: Waiting): Unit={
    val stage=shownStage(w)
    if(node.getAttribute("data-stage")!=stage)node.setAttribute("data-stage",stage)
    val label=node.querySelector(".coach-progress-label");val text=stageLabel(stage);if(label.textContent!=text)label.textContent=text
    val agent=node.querySelector(".coach-progress-agent");val line=if(stage=="coach")agentLine(w)else "";if(agent.textContent!=line)agent.textContent=line
  }
  def patchStage(): Unit=model.pending match {
    case w:Waiting=>val node=dom.document.getElementById("coach-progress");if(node!=null)paint(node,w)
    case _=>()
  }
  def progress(w: Waiting): dom.html.Element={
    val wrap=el("div","coach-wait");wrap.id="coach-wait"
    val status=el("div","coach-progress");status.id="coach-progress";status.setAttribute("role","status");status.setAttribute("aria-live","polite")
    val dots=el("span","coach-progress-dots");dots.setAttribute("aria-hidden","true");(0 until 3).foreach(_=>append(dots,el("i")))
    append(status,dots,el("span","coach-progress-label"),el("small","coach-progress-agent"));paint(status,w)
    append(wrap,status,button(t("Cancel request","요청 취소")){dispatch(Cancel())});wrap
  }
  def stopProgress(ticket: BigInt): Unit=if(watched==ticket && progressTimer!=0){dom.window.clearInterval(progressTimer);progressTimer=0;progressFetching=false}
  /** Polls what the server is doing while this one request is pending; a reading is a message carrying the ticket it was taken under. */
  def watchProgress(ticket: BigInt): Unit={
    stopProgress(watched);watched=ticket
    progressTimer=dom.window.setInterval(()=>{
      if(!accepts(model,ticket))stopProgress(ticket)
      else if(!progressFetching){
        progressFetching=true
        dom.fetch("/api/coach/progress").toFuture.flatMap{r=>if(!r.ok)throw new Exception("Progress unavailable")else r.json().toFuture}.onComplete{result=>
          progressFetching=false
          result match {case Success(raw)=>dispatch(Stage(ticket,str(raw.asInstanceOf[js.Dynamic].stage)));case Failure(_)=>()}
        }
      }
    },400)
  }
  def request(w: Waiting): Unit={
    val controller=new dom.AbortController();abort=Some(controller)
    val timeout=dom.window.setTimeout(()=>controller.abort(),130000)
    if(stageKind(w.kind))watchProgress(w.ticket)
    val f=w.frame
    val kind=w.kind match {case Chat()=>"chat";case Child()=>"subproblem";case Example()=>"example";case _=>""}
    val path=w.kind match {case Load()=>"open";case Save()=>"save";case Submit()=>"submit";case Feedback()=>"feedback";case ReadNote()=>"notes-read";case FinishStudy()=>"session-ended";case SaveNote()=>"notes-save";case RetryNotes()=>"notes-retry";case _=>"ask"}
    if(w.kind==Submit() && (retryId==""||retryDraft!=f.draft||retryPath!=f.path)){
      retryWork=null;retryId=js.Dynamic.global.crypto.randomUUID().asInstanceOf[String];retryDraft=f.draft;retryPath=f.path
    }
    val recorded=if(w.kind==Submit() && retryWork!=null)WorkUI.retry(w,retryWork)else WorkUI.before(w)
    recorded.flatMap{reference=>
      if(w.kind==Submit())retryWork=reference
      if(!accepts(model,w.ticket))throw new Exception("Request cancelled")
      val payload=js.Dynamic.literal(path=if(w.kind==Load())w.target else f.path,problem=f.problem,draft=f.draft,version=f.version,
        provider=w.provider,model=w.model,effort=w.effort,action=kind,message=if(w.kind==Child())(if(f.question.nonEmpty)f.question else t("I don't know","모르겠다"))else if(w.kind==Example())t("Show an example","예제를 보여줘")else f.question,
        selection=f.selection,requestId=retryId,answer=f.submission,language=if(korean)"ko"else"en",work=reference,note=js.Dynamic.literal(path=w.note.path,markdown=w.note.markdown,version=w.note.version))
      val options=new dom.RequestInit{};options.method=dom.HttpMethod.POST;options.headers=js.Dictionary("content-type"->"application/json","x-study-coach"->token)
      options.body=js.JSON.stringify(payload);options.signal=controller.signal
      dom.fetch("/api/coach/"+path,options).toFuture.flatMap{r=>r.json().toFuture.map{raw=>val data=raw.asInstanceOf[js.Dynamic];if(!r.ok)throw new Exception(str(data.error));data}}
    }.onComplete{r=>
      dom.window.clearTimeout(timeout);if(abort.contains(controller))abort=scala.None;stopProgress(w.ticket)
      if(accepts(model,w.ticket))r match {
        case Success(data)=>try{
          WorkUI.after(w,true,model.frame.draft)
          if(w.kind==Submit()){retryId="";retryWork=null}
          if(noteKind(w.kind))dispatch(NoteCompleted(w.ticket,decodeNote(data.note),str(data.message)))
          else {
            val next=decode(data.frame)
            dispatch(Completed(w.ticket,if(w.kind==Load()||(w.kind==Child()&&next.path!=f.path))WorkUI.enter(next)else next,str(data.message)))
          }
        }catch{case e:Throwable=>WorkUI.cancel();dispatch(Failed(w.ticket,Option(e.getMessage).getOrElse("Could not open work record")))}
        case Failure(e)=>WorkUI.after(w,false,model.frame.draft);dispatch(Failed(w.ticket,(if(w.kind==Feedback())t("Answer saved. Feedback failed; retry feedback: ","답안은 저장됐어. 피드백 실패 · 피드백 다시 요청: ")else"")+Option(e.getMessage).getOrElse(t("Request failed","요청 실패"))))
      }
    }
  }
  def sendQuestion(): Unit={
    val normalized=model.frame.question.trim.toLowerCase.replaceAll("[.!?。！？]+$","")
    dispatch(Start(Work.questionKind(normalized),""))
  }
  def execute(effect: Effect): Unit=effect match {
    case Request(w)=>request(w)
    case Abort()=>abort.foreach(_.abort());abort=scala.None;stopProgress(watched)
    case Coach.None()=>()
  }
  def problemBody(raw: String): String={
    val lines=raw.linesIterator.toVector
    val closing=lines.drop(1).indexOf("---")
    val body=if(lines.headOption.contains("---") && closing>=0)lines.drop(closing+2)else lines
    val section=if(korean)"## 한국어"else"## English"
    val from=body.indexOf(section)
    if(from>=0)body.drop(from+1).takeWhile(line=> !Set("## English","## 한국어","## Grading / 채점","## Grading","## 채점").contains(line)).mkString("\n").trim
    else body.mkString("\n").trim
  }
  def latestReply(raw: String): String={
    val turn="## \\d{4}-\\d{2}-\\d{2}T\\S+ · (codex|claude|qwen|agy) · (chat|example|subproblem|feedback)".r
    var reply=Vector.empty[String];var inTurn=false;var inReply=false
    var fence=' ';var fenceLength=0
    raw.linesIterator.foreach{line=>
      val trimmed=line.dropWhile(_==' ')
      val marker=trimmed.headOption.getOrElse(' ')
      val run=trimmed.takeWhile(_==marker).length
      val isFence=(marker=='`'||marker=='~') && run>=3 && line.length-trimmed.length<=3
      if(fenceLength>0){
        if(inReply)reply=reply:+line
        if(marker==fence && run>=fenceLength && trimmed.drop(run).trim.isEmpty)fenceLength=0
      }else if(turn.matches(line)){
        inTurn=true;inReply=false;reply=Vector.empty
      }else if(inTurn && !inReply && line=="### Coach")inReply=true
      else {
        if(inReply)reply=reply:+line
        if(isFence){fence=marker;fenceLength=run}
      }
    }
    reply.mkString("\n").trim
  }
  def render(): Unit={
    val previousEditor=dom.document.getElementById("note-editor");if(previousEditor!=null)noteEditorOpen=previousEditor.hasAttribute("open")
    val boxes=stage.querySelectorAll(".coach-resizable")
    (0 until boxes.length).foreach{i=>val box=boxes(i).asInstanceOf[dom.html.Element];boxSizes(box.id)=(box.style.width,box.style.height)}
    clear(stage);stage.setAttribute("class","coach-workspace")
    append(stage,workspaceGrip());resizeWorkspace(workspaceWidth)
    dom.document.documentElement.setAttribute("lang",if(korean)"ko"else"en")
    val header=el("header","coach-header")
    val recall=el("a","",t("Recall","암기 · 복습")).asInstanceOf[dom.html.Anchor];recall.href="/"
    append(header,el("b","brand","study"),el("span","",t("Problem study","문제 학습")),recall,
      button(if(korean)"English"else"한국어"){korean = !korean;dom.window.localStorage.setItem("drill-language",if(korean)"ko"else"en");render()},
      button(t("Full width","화면 폭 채우기")){resizeWorkspace(dom.document.documentElement.clientWidth)})
    append(stage,header)
    if(model.frame.path.isEmpty && (reviewCards>0 || reviewNotes.nonEmpty)){
      val review=el("section","coach-review");review.id="coach-review"
      val link=el("a","",t("Review","복습")+(if(reviewCards>0)" · "+reviewCards else "")).asInstanceOf[dom.html.Anchor];link.id="coach-review-link";link.href="/";append(review,link)
      if(reviewNotes.nonEmpty){val notes=el("small","",t("Notes","노트")+" · "+reviewNotes.mkString(" · "));notes.id="coach-review-notes";append(review,notes)}
      append(stage,review)
    }
    val toolbar=el("div","coach-toolbar")
    val picker=el("select").asInstanceOf[dom.html.Select];picker.id="coach-problem";picker.setAttribute("aria-label",t("Problem file","문제 파일"))
    val options=(if(model.frame.path.nonEmpty && !paths.contains(model.frame.path))paths:+model.frame.path else paths)
    val blank=el("option","",t("Choose a Markdown problem","Markdown 문제 선택")).asInstanceOf[dom.html.Option];blank.value="";append(picker,blank)
    options.foreach{path=>val o=el("option","",path).asInstanceOf[dom.html.Option];o.value=path;append(picker,o)}
    picker.value=model.frame.path;picker.onchange=(_:dom.Event)=>if(picker.value.nonEmpty)dispatch(Start(Load(),picker.value))
    append(toolbar,picker,action(t("Reload file","파일 다시 읽기"),"coach-reload",ready(model)&&model.frame.path!=""){if(!dirty(model)&&model.frame.question=="" || dom.window.confirm(t("Discard the current answer and question, and reload from disk?","현재 답안과 작성 중인 질문을 버리고 디스크 파일을 다시 읽을까?")))dispatch(Reload())})
    append(stage,toolbar)
    if(model.frame.path!=""){
      val layout=el("div","coach-columns");val work=el("section","coach-editor");val panel=el("aside","coach-panel")
      append(work,el("small","",model.frame.path))
      if(model.frame.proposal)append(work,el("p","coach-warning",t("Unverified problem · answers can be submitted; not automatically graded","미검증 하위 문제 · 답 제출 가능 · 자동 채점 없음")))
      append(work,el("h2","",t("Problem","문제")),resizable(Markdown.render(problemBody(model.frame.problem)),"coach-problem-preview"))
      val problem=el("details","coach-problem-text")
      append(problem,el("summary","",t("Problem · Markdown source","문제 · Markdown 원문")),resizable(el("pre","",model.frame.problem).asInstanceOf[dom.html.Element],"coach-problem-source"));append(work,problem)
      model.parents match {case Parent(_,_)=>append(work,action(t("Back to parent","원래 문제로 돌아가기"),"coach-back",ready(model)&& !dirty(model)&&model.frame.question==""){dispatch(Back())});case _=>()}
      append(work,el("h2","",t("My answer","내 답안")))
      val draft=textArea("coach-draft",t("Answer","답안"),model.frame.draft)(s=>dispatch(Edit(s)))
      draft.onkeydown=(e:dom.KeyboardEvent)=>if(e.key=="Tab" && !e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey){e.preventDefault();indentAnswer(draft,e.shiftKey)}
      val tracking=el("p","coach-status");tracking.id="coach-work-status";tracking.setAttribute("hidden","");append(work,tracking,draft)
      val editorActions=el("div","coach-actions")
      val waiting=model.pending match {case w:Waiting=>Some(w);case _=>scala.None}
      append(editorActions,action(t("Submit answer","답 제출"),"coach-submit",enabled(model,Submit())){dispatch(Start(Submit(),""))})
      waiting.filter(_.kind==Submit()).foreach(w=>append(editorActions,progress(w)))
      if(model.frame.submission.nonEmpty)append(editorActions,action(t("Request feedback","피드백 다시 요청"),"coach-feedback",enabled(model,Feedback())){dispatch(Start(Feedback(),""))})
      val verdictWord=model.frame.verdict match {case "pass"=>t("Pass","통과");case "fail"=>t("Fail","미통과");case "partial"=>t("Partial","부분");case "unknown"=>t("Unclear","미확인");case "unavailable"=>t("Ungraded","미채점");case _=>""}
      if(verdictWord.nonEmpty){val mark=el("span","coach-verdict coach-verdict-"+model.frame.verdict+(if(arrive)" coach-arrive"else""),verdictWord);mark.id="coach-verdict";mark.setAttribute("role","status");append(editorActions,mark)}
      append(work,editorActions)
      if(verdictWord.nonEmpty && model.frame.grade.nonEmpty){val out=el("pre",if(arrive)"coach-arrive"else"",model.frame.grade);out.id="coach-grade";out.tabIndex=0;out.setAttribute("aria-label",t("Test output","실행 결과"));append(work,out)}
      append(work,notice())
      val dirtyLabel=el("p","coach-status");dirtyLabel.id="coach-dirty";append(work,dirtyLabel)
      if(dirty(model))append(work,el("small","",t("Submit your answer before changing problems or returning.","문제를 바꾸거나 돌아가기 전에 답안을 제출해.")))
      append(panel,el("h2","",t("Talk to your coach","코치와 대화")))
      val provider=el("select").asInstanceOf[dom.html.Select];provider.id="coach-provider";provider.setAttribute("aria-label",t("Coach agent","코치 에이전트"))
      Vector("codex"->"Codex","claude"->"Claude Code","qwen"->"Qwen Code","agy"->"agy").foreach{(id,name)=>val o=el("option","",name).asInstanceOf[dom.html.Option];o.value=id;append(provider,o)}
      provider.value=model.provider;provider.disabled = !ready(model);provider.onchange=(_:dom.Event)=>{val (m,e)=recommended(provider.value);dispatch(Agent(provider.value,m,e))}
      val agent=el("div","coach-agent");append(agent,provider)
      val (recModel,recEffort)=recommended(model.provider);val mark=t(" · recommended"," · 권장")
      val models=el("select").asInstanceOf[dom.html.Select];models.id="coach-model";models.setAttribute("aria-label",t("Coach model","코치 모델"))
      val resolved=info(model.provider).map(_.fallback).filter(_.nonEmpty).map(" · "+_).getOrElse("")
      val plain=el("option","",t("CLI default","CLI 기본값")+resolved+(if(recModel=="")mark else "")).asInstanceOf[dom.html.Option];plain.value="";append(models,plain)
      info(model.provider).foreach(_.models.foreach{m=>val o=el("option","",m.name+(if(m.id==recModel)mark else "")).asInstanceOf[dom.html.Option];o.value=m.id;append(models,o)})
      models.value=model.model;models.disabled = !ready(model)
      models.onchange=(_:dom.Event)=>{
        val supported=model.effort==""||listed(model.provider,models.value).exists(_.efforts.contains(model.effort))
        val effort=AgentChoice.afterModelChange(supported,models.value==recModel) match {case AgentChoice.KeepEffort()=>model.effort;case AgentChoice.RecommendedEffort()=>recEffort;case _=>""}
        dispatch(Agent(model.provider,models.value,effort))
      }
      append(agent,models)
      val efforts=listed(model.provider,model.model).map(_.efforts).getOrElse(Vector.empty)
      if(efforts.nonEmpty){
        val levels=el("select").asInstanceOf[dom.html.Select];levels.id="coach-effort";levels.setAttribute("aria-label",t("Reasoning effort","추론 강도"))
        val recommendedHere=model.model==recModel
        val none=el("option","",t("default","기본값")+(if(recommendedHere&&recEffort=="")mark else "")).asInstanceOf[dom.html.Option];none.value="";append(levels,none)
        efforts.foreach{e=>val o=el("option","",e+(if(recommendedHere&&e==recEffort)mark else "")).asInstanceOf[dom.html.Option];o.value=e;append(levels,o)}
        levels.value=model.effort;levels.disabled = !ready(model)
        levels.onchange=(_:dom.Event)=>dispatch(Agent(model.provider,model.model,levels.value))
        append(agent,levels)
      }
      append(panel,agent)
      val reply=latestReply(model.frame.dialogue)
      val dialogue=el("div","coach-dialogue").asInstanceOf[dom.html.Element];dialogue.id="coach-dialogue"
      dialogue.setAttribute("role","region");dialogue.setAttribute("aria-label",t("Latest coach reply","최근 코치 답변"));dialogue.tabIndex=0
      resizable(dialogue,"coach-dialogue")
      val awaitingCoach=waiting.filter(w=>stageKind(w.kind) && w.kind!=Submit())
      awaitingCoach.foreach(w=>append(dialogue,progress(w)))
      if(awaitingCoach.exists(_.kind==Feedback())){}
      else if(reply.isEmpty){if(awaitingCoach.isEmpty)dialogue.textContent=t("Ask freely. Questions do not submit your answer.","자유롭게 질문해. 채팅은 답안 제출과 별개야.")}
      else {val shown=Markdown.render(reply);if(arrive)shown.classList.add("coach-arrive");append(dialogue,shown)}
      append(panel,dialogue,el("small","",t("Latest reply · drag the bottom-right corner to resize","최근 답변 · 오른쪽 아래 모서리를 끌어 크기 조절")))
      if(model.frame.learningStatus=="mastered")append(panel,el("p","coach-mastery",t("Goal met","목표 달성")))
      if(model.frame.nextProblem.nonEmpty)append(panel,action(t("Next","다음"),"coach-next",Coach.nextEnabled(model)){dispatch(Coach.nextMsg(model))})
      val question=textArea("coach-question",t("Question to coach","코치에게 질문"),model.frame.question)(s=>dispatch(Question(s)))
      question.placeholder=t("Why? What does this syntax mean? My intention was…","왜? 이 문법은 뭐야? 내 의도는…")
      question.onkeydown=(e:dom.KeyboardEvent)=>if(!e.isComposing && e.key=="Enter" && (e.ctrlKey||e.metaKey)){e.preventDefault();sendQuestion()}
      append(panel,question)
      val actions=el("div","coach-actions")
      append(actions,action(t("Send","보내기"),"coach-send",enabled(model,Chat())){sendQuestion()},
        action(t("I don't know · smaller problem","모르겠어 · 하위 문제"),"coach-child",enabled(model,Child())){dispatch(Start(Child(),""))},
        action(t("Example","예제 요청"),"coach-example",enabled(model,Example())){dispatch(Start(Example(),""))})
      append(panel,actions);append(layout,work,divider(layout.asInstanceOf[dom.html.Element]),panel);append(stage,layout)
    }
    renderNotes()
    model.pending match {
      case w:Waiting if model.frame.path=="" || !stageKind(w.kind)=>append(stage,progress(w))
      case _=>()
    }
    if(model.frame.path.isEmpty)append(stage,notice())
    patch()
  }
  def patchNotes(): Unit={
    val status=dom.document.getElementById("note-status")
    val label=model.note.status match {
      case "generating"=>t("Organizing saved learning records…","저장된 학습 기록 정리 중…")
      case "queued"|"saved"=>t("Markdown saved · sync queued","Markdown 저장됨 · 동기화 대기")
      case "syncing"=>t("Syncing to Notion…","Notion 동기화 중…")
      case "synced"=>t("Markdown saved · Notion synced","Markdown 저장 · Notion 동기화 완료")
      case "retrying"=>t("Saved locally · will retry automatically","로컬 저장됨 · 자동 재시도 예정")
      case "unconfigured"=>t("Saved locally · Notion not connected","로컬 저장됨 · Notion 미연결")
      case "error"=>t("Automatic notes need attention","자동 노트 처리 오류")
      case _=>t("Notes update when the session ends, a root problem passes, or daily questions/errors exceed three.","세션 종료·루트 문제 통과·하루 질문/오답 4건부터 노트가 자동 정리돼.")
    }
    if(status!=null)status.textContent=label+(if(model.note.error.nonEmpty)" · "+model.note.error else "")
    Vector("note-read"->ReadNote(),"note-save"->SaveNote(),"note-retry"->RetryNotes(),"coach-finish"->FinishStudy()).foreach{(id,kind)=>
      val b=dom.document.getElementById(id);if(b!=null)b.asInstanceOf[dom.html.Button].disabled = !enabled(model,kind)
    }
    val retry=dom.document.getElementById("note-retry");if(retry!=null)retry.asInstanceOf[dom.html.Element].style.display=if(Set("retrying","error","unconfigured").contains(model.note.status))""else"none"
    val discard=dom.document.getElementById("note-discard");if(discard!=null)discard.asInstanceOf[dom.html.Button].disabled = !ready(model)||model.note.markdown==model.note.saved
    val editor=dom.document.getElementById("note-draft")
    if(editor!=null){val a=editor.asInstanceOf[dom.html.TextArea];if(a.value!=model.note.markdown)a.value=model.note.markdown;a.disabled = !ready(model)||model.note.saved.isEmpty}
    val preview=dom.document.getElementById("note-preview");if(preview!=null && preview.getAttribute("data-source")!=model.note.markdown){preview.setAttribute("data-source",model.note.markdown);clear(preview);append(preview,Markdown.render(model.note.markdown))}
    val pending=dom.document.getElementById("note-pending");if(pending!=null && pending.getAttribute("data-source")!=model.note.pending){pending.setAttribute("data-source",model.note.pending);clear(pending);append(pending,Markdown.render(model.note.pending))}
    val pendingPanel=dom.document.getElementById("note-pending-panel");if(pendingPanel!=null)pendingPanel.asInstanceOf[dom.html.Element].style.display=if(model.note.pending.isEmpty)"none"else""
    val link=dom.document.getElementById("note-notion");if(link!=null){val a=link.asInstanceOf[dom.html.Anchor];a.style.display=if(model.note.url.startsWith("https://"))""else"none";if(model.note.url.startsWith("https://"))a.href=model.note.url}
    val path=dom.document.getElementById("note-path");if(path!=null)path.textContent=model.note.path
  }
  def renderNotes(): Unit={
    val notes=el("section","coach-notes");append(notes,el("h2","",t("Automatic study notes","자동 학습 노트")))
    val status=el("p","coach-status");status.id="note-status";status.setAttribute("role","status");append(notes,status)
    val path=el("small");path.id="note-path";append(notes,path)
    val preview=resizable(el("div").asInstanceOf[dom.html.Element],"note-preview");append(notes,preview)
    val edit=el("details");edit.id="note-editor";if(noteEditorOpen)edit.setAttribute("open","");append(edit,el("summary","",t("Edit saved note (optional)","저장된 노트 수정 (선택)")))
    append(edit,textArea("note-draft",t("Note Markdown","노트 Markdown"),model.note.markdown)(s=>dispatch(EditNote(s))))
    val controls=el("div","coach-actions")
    append(controls,action(t("Save corrections","수정 저장"),"note-save",enabled(model,SaveNote())){dispatch(Start(SaveNote(),""))},
      action(t("Reload note","노트 다시 읽기"),"note-read",enabled(model,ReadNote())){dispatch(Start(ReadNote(),""))},
      action(t("Discard edits","수정 취소"),"note-discard",false){if(dom.window.confirm(t("Discard unsaved note edits?","저장하지 않은 노트 수정을 버릴까?"))){dispatch(DiscardNote());observeNotes()}})
    append(edit,controls);append(notes,edit)
    val pending=el("details");pending.id="note-pending-panel";append(pending,el("summary","",t("Additional material · unverified","추가 학습 자료 · 검증 대기")))
    val content=resizable(el("div").asInstanceOf[dom.html.Element],"note-pending");append(pending,content);append(notes,pending)
    val actions=el("div","coach-actions")
    append(actions,action(t("Finish study session","학습 세션 마치기"),"coach-finish",enabled(model,FinishStudy())){dispatch(Start(FinishStudy(),""))},
      action(t("Retry automatic processing","자동 처리 재시도"),"note-retry",enabled(model,RetryNotes())){dispatch(Start(RetryNotes(),""))})
    val link=el("a","",t("Open in Notion","Notion에서 열기")).asInstanceOf[dom.html.Anchor];link.id="note-notion";link.target="_blank";link.rel="noopener noreferrer";append(actions,link);append(notes,actions)
    append(notes,el("small","",t("Saved records are organized automatically. New explanations stay separate until verified. Only the canonical Markdown is mirrored to Notion.","저장된 기록을 자동 정리해. 새 설명·예문은 검증 전까지 별도로 보관하고, 정식 Markdown만 Notion에 보내.")))
    append(stage,notes)
  }
  def observeNotes(): Unit={
    if(token.isEmpty||observing)return
    observing=true;val ticket=model.serial;val controller=new dom.AbortController()
    val timeout=dom.window.setTimeout(()=>controller.abort(),10000)
    val options=new dom.RequestInit{};options.signal=controller.signal
    dom.fetch("/api/coach/notes-status",options).toFuture.flatMap{r=>if(!r.ok)throw new Exception("Note status unavailable")else r.json().toFuture}.onComplete{result=>
      observing=false;dom.window.clearTimeout(timeout)
      result match {case Success(raw)=>dispatch(ObservedNote(ticket,decodeNote(raw.asInstanceOf[js.Dynamic].note)));case Failure(_)=>()}
    }
  }
  def endOnLeave(): Unit={
    if(token.nonEmpty && sessionActive){
      val options=new dom.RequestInit{};options.method=dom.HttpMethod.POST;options.headers=js.Dictionary("content-type"->"application/json","x-study-coach"->token);options.body="{}"
      options.asInstanceOf[js.Dynamic].keepalive=true
      dom.fetch("/api/coach/session-ended",options).toFuture.failed.foreach(_=>())
    }
  }
  def mount(): Unit={
    dom.document.title="study · Coach";render();WorkUI.mount()
    dom.window.addEventListener("pagehide",(_:dom.Event)=>{WorkUI.pause();endOnLeave()})
    dom.window.addEventListener("beforeunload",(e:dom.BeforeUnloadEvent)=>if(Coach.unsaved(model)|| !ready(model)){e.preventDefault();e.returnValue=""})
    dom.fetch("/api/coach/problems").toFuture.flatMap(r=>r.json().toFuture).onComplete{
      case Success(raw)=>try{val data=raw.asInstanceOf[js.Dynamic];token=str(data.token);notionReady=bool(data.notionConfigured);paths=array(data.problems).map(str)
        agents=try decodeAgents(data.agents) catch{case _:Throwable=>Vector.empty}
        val (p,m,e)=initialAgent();dispatch(Agent(p,m,e))
        try{val review=data.review;reviewCards=if(js.typeOf(review.cards)=="number")math.max(0,review.cards.asInstanceOf[Double].toInt)else 0;reviewNotes=array(review.notes).map(str).filter(_.matches("\\d{4}-\\d{2}-\\d{2}"))}catch{case _:Throwable=>reviewCards=0;reviewNotes=Vector.empty}
        render();observeNotes();pollTimer=dom.window.setInterval(()=>observeNotes(),2000)}catch{case _:Throwable=>stage.appendChild(el("p","",t("Could not read problem list","문제 목록을 읽지 못했어")))}
      case Failure(_)=>stage.appendChild(el("p","",t("Could not connect to local coach server","로컬 코치 서버에 연결하지 못했어")))
    }
  }
}
