package study

import org.scalajs.dom
import scala.scalajs.js
import scala.scalajs.js.JSConverters.*
import scala.scalajs.concurrent.JSExecutionContext.Implicits.queue
import scala.concurrent.Future
import scala.util.{Failure, Success}
import Core.*

/** Effect interpreter and DOM renderer. Application state changes only through Tea.update. */
object Main {
  case class CardView(id: String, set: String, title: String, prompt: String, code: String,
                      kind: String, format: String, lines: Int)
  case class Summary(total: Int, fresh: Int, learning: Int, review: Int, carved: Int, due: Int, next: String)
  case class CardStatus(title: String, status: String, due: String, dueNow: Boolean)
  case class SetView(id: String, count: Int, due: Int, cards: Vector[CardStatus])
  case class Catalogue(today: String, schedule: String, summary: Summary, sets: Vector[SetView])

  val stage = dom.document.getElementById("stage")
  val hint = dom.document.getElementById("hint")
  val bar = dom.document.getElementById("bar").asInstanceOf[dom.html.Div]
  val fill = bar.querySelector("i").asInstanceOf[dom.html.Element]
  var model = Tea.initial(if(dom.window.localStorage.getItem("drill-language")=="ko")Tea.Korean()else Tea.English())
  // Decoded external data, DOM handles and cancellation handles are boundary resources.
  var catalogue: Option[Catalogue] = None
  var cards = Vector.empty[CardView]
  var sessionId = ""
  var progressSeq = 0
  var timer = 0
  var ticker = 0
  var gradeAbort: Option[dom.AbortController] = None
  var languageButton: Option[dom.html.Button] = None
  def lang: String = if(model.language==Tea.Korean())"ko"else "en"
  def t(en: String, ko: String): String = if(lang=="ko")ko else en
  def now: BigInt = BigInt(js.Date.now().toLong)
  def ui(action: Tea.Action): Tea.Ui = Tea.Ui(model.epoch,model.revision,action)
  def actionButton(action: Tea.Action, label: String): dom.html.Button = {
    val msg=ui(action);button(label){dispatch(msg)}
  }
  def control(c: Tea.Control, label: String): dom.html.Button = {
    val b=button(label){dispatch(c.message)};b.disabled = !c.enabled;b
  }
  def dispatch(msg: Tea.Msg, install: ()=>Unit = ()=>()): Unit = {
    val result=Tea.update(model,msg,now)
    if(result.model!=model){
      val before=ProgressRules.historyOf(model)
      val area=stage.querySelector("textarea")
      val selection=if(area!=null && dom.document.activeElement==area){
        val a=area.asInstanceOf[dom.html.TextArea];Some((a.getAttribute("aria-label"),a.selectionStart,a.selectionEnd))
      }else None
      install();model=result.model
      model.screen match {
        case Tea.Active(r) if ProgressRules.due(before,ProgressRules.historyOf(model))=>postProgress(r)
        case _=>()
      }
      msg match {
        case Tea.Ui(_,_,Tea.Edit(_)) =>
          // Keep the real input node alive for caret position, IME composition and undo.
          if(Tea.present(model).feedback==Tea.NoFeedback()) {
            val panel=dom.document.getElementById("decision");if(panel!=null)panel.remove()
          }
          val notice=hint.querySelector(".quit-notice");if(notice!=null)notice.remove()
        case _=>render()
      }
      selection.foreach{(label,start,end)=>
        val next=stage.querySelector("textarea")
        if(next!=null && next.getAttribute("aria-label")==label){
          val a=next.asInstanceOf[dom.html.TextArea];a.focus();a.setSelectionRange(start,end)
        }
      }
    }
    execute(result.effect)
  }
  def num(v: js.Dynamic): Double = {
    if (js.typeOf(v) != "number" || !js.Dynamic.global.Number.isFinite(v).asInstanceOf[Boolean]) throw new Exception("Invalid number")
    v.asInstanceOf[Double]
  }
  def integer(v: js.Dynamic, max: Int = 100000): Int = {
    val n = num(v)
    if (n < 0 || n > max || n != math.floor(n)) throw new Exception("Invalid integer")
    n.toInt
  }
  def str(v: js.Dynamic): String = {
    if (js.typeOf(v) != "string") throw new Exception("Invalid text")
    v.asInstanceOf[String]
  }
  def optionalText(v: js.Dynamic): String = if (v == null || js.isUndefined(v)) "" else str(v)
  def bool(v: js.Dynamic): Boolean = {
    if (js.typeOf(v) != "boolean") throw new Exception("Invalid boolean")
    v.asInstanceOf[Boolean]
  }
  def array(v: js.Dynamic): Vector[js.Dynamic] = {
    if (!js.Array.isArray(v)) throw new Exception("Invalid list")
    val a = v.asInstanceOf[js.Array[js.Dynamic]]
    if (a.length > 10000) throw new Exception("List too large")
    a.toVector
  }
  def parseSummary(v: js.Dynamic): Summary = Summary(integer(v.total),integer(v.selectDynamic("new")),
    integer(v.learning),integer(v.review),integer(v.carved),integer(v.due),optionalText(v.nextDue))
  def parseCatalogue(v: js.Dynamic): Catalogue = Catalogue(str(v.today),str(v.schedule),parseSummary(v.summary),
    array(v.sets).map(s => SetView(str(s.id),integer(s.count),integer(s.summary.due),array(s.cards).map(c =>
      CardStatus(str(c.title),str(c.status),optionalText(c.due),bool(c.dueNow))))))
  def parseCards(v: js.Dynamic): Vector[CardView] = {
    val result = array(v).map(c => {
      val kind = str(c.kind)
      if (kind != "new" && kind != "review") throw new Exception("Invalid card kind")
      val code = str(c.code)
      CardView(str(c.id),str(c.set),str(c.title),optionalText(c.prompt),code,kind,str(c.format),math.max(1,code.linesIterator.count(_.trim.nonEmpty)))
    })
    if (result.size > 500 || result.map(_.id).distinct.size != result.size) throw new Exception("Invalid card IDs")
    result
  }
  def request(path: String, body: Option[String] = None, signal: Option[dom.AbortSignal] = None): Future[js.Dynamic] = {
    val options = new dom.RequestInit {}
    options.method = if (body.isDefined) dom.HttpMethod.POST else dom.HttpMethod.GET
    body.foreach { b => options.body = b; options.headers = js.Dictionary("content-type" -> "application/json") }
    signal.foreach(s => options.signal = s)
    val controller = if (signal.isEmpty) Some(new dom.AbortController()) else None
    controller.foreach(c => options.signal = c.signal)
    val timeout = controller.map(c => dom.window.setTimeout(() => c.abort(), 25000))
    dom.fetch(path, options).toFuture.flatMap(r => if (!r.ok) Future.failed(new Exception(s"HTTP ${r.status}"))
      else r.json().toFuture.map(_.asInstanceOf[js.Dynamic])).andThen { case _ => timeout.foreach(dom.window.clearTimeout) }
  }
  def el(tag: String, cls: String = "", text: String = ""): dom.html.Element = {
    val e = dom.document.createElement(tag).asInstanceOf[dom.html.Element]
    e.className = cls; e.textContent = text; e
  }
  // Text between a pair of backticks becomes a <code> node; never markup.
  def withCode(e: dom.Element, text: String): dom.html.Element = {
    val parts=text.split("`",-1)
    parts.zipWithIndex.foreach{(p,i)=>
      val closed=i<parts.length-1
      if(i%2==1 && closed && p.nonEmpty)e.appendChild(el("code","",p))
      else if(i%2==1)e.appendChild(dom.document.createTextNode("`"+p+(if(closed)"`" else "")))
      else if(p.nonEmpty)e.appendChild(dom.document.createTextNode(p))
    }
    e.asInstanceOf[dom.html.Element]
  }
  def append(parent: dom.Element, children: dom.Node*): Unit = children.foreach(parent.appendChild)
  def clear(e: dom.Element): Unit = while (e.firstChild != null) e.removeChild(e.firstChild)
  def button(label: String)(action: => Unit): dom.html.Button = {
    val b = el("button", "", label).asInstanceOf[dom.html.Button]
    b.`type` = "button"; b.onclick = (_: dom.MouseEvent) => action; b
  }
  def stopTimers(): Unit = { dom.window.clearTimeout(timer); dom.window.clearInterval(ticker); bar.setAttribute("hidden", "") }
  def message(value: String): Unit = { stopTimers(); clear(stage); clear(hint); append(stage,el("p","quiet",value)) }
  def statusName(s: String): String = s match {
    case "new" => t("New","새 카드")
    case "learning" => t("Learning","학습 중")
    case "review" => t("Review","복습 단계")
    case "carved" => t("Carved","새김")
    case _ => s
  }
  def renderCatalogue(view: Tea.View): Unit = catalogue.foreach { c =>
    clear(stage); clear(hint); stopTimers(); stage.setAttribute("class","catalogue")
    append(stage,el("h1","",t("Choose cards","암기카드 선택")))
    val panel = el("section","schedule-status")
    append(panel,el("h2","",s"${c.schedule} · ${c.today}"))
    val stats = el("div","status-counts")
    Vector(t("Due","복습 차례")->c.summary.due,t("New","새 카드")->c.summary.fresh,
      t("Learning","학습 중")->c.summary.learning,t("Review","복습 단계")->c.summary.review,t("Carved","새김")->c.summary.carved).foreach { (label,n) =>
      val cell=el("div"); append(cell,el("b","",n.toString),el("span","",label)); append(stats,cell)
    }
    append(panel,stats,el("p","",if(c.summary.next.isEmpty) t("Review dates appear after initial learning.","첫 학습을 마치면 복습일이 생겨.")
      else t("Earliest review: ","가장 이른 복습일: ")+c.summary.next))
    append(stage,panel,el("p","prompt",t("Select sets. Prerequisites are included automatically.","청크를 선택해. 선행 청크도 함께 포함돼.")))
    val actions=el("div","catalogue-actions")
    append(actions,actionButton(Tea.SelectAll(true),t("Select all","전체 선택")),
      actionButton(Tea.SelectAll(false),t("Clear","선택 해제")),control(view.refresh,t("Refresh","새로고침")))
    append(stage,actions)
    c.sets.map(_.id.takeWhile(_ != '/')).distinct.foreach { group =>
      val field=el("fieldset");append(field,el("legend","",group))
      c.sets.filter(_.id.takeWhile(_ != '/')==group).foreach { set =>
        val check=el("input").asInstanceOf[dom.html.Input];check.`type`="checkbox";check.value=set.id;check.checked=Tea.selected(model.choices,set.id)
        val epoch=model.epoch;val revision=model.revision
        check.onchange=(_:dom.Event)=>dispatch(Tea.Ui(epoch,revision,Tea.Select(set.id,check.checked)))
        val label=el("label","set-option");append(label,check,el("span","",set.id.drop(group.length+1)),el("small","",t(s"${set.count} cards · ${set.due} due",s"${set.count}장 · 복습 ${set.due}장")))
        val details=el("details","card-status");append(details,el("summary","",t("Card status","카드별 상태")))
        set.cards.foreach { card => val row=el("div","status-row");append(row,withCode(el("span"),card.title),el("span","",statusName(card.status)),
          el("span","",if(card.due.isEmpty)t("Not scheduled","일정 없음") else (if(card.dueNow)t("Due · ","복습 차례 · ")else "")+card.due));append(details,row) }
        append(field,label,details)
      };append(stage,field)
    }
    val start=control(view.start,t("Start","시작"));start.className="primary";append(stage,start)
  }
  def choices(c: Vector[SetView]): Tea.Choices = c.reverse.foldLeft[Tea.Choices](Tea.NoChoices())((tail,s)=>Tea.Choice(s.id,true,tail))
  def selectedIds(c: Tea.Choices): Vector[String] = c match {
    case Tea.NoChoices()=>Vector.empty
    case Tea.Choice(id,yes,tail)=>(if(yes)Vector(id)else Vector.empty)++selectedIds(tail)
  }
  def attemptsJson(h: History): js.Array[js.Dynamic] = Wire.attempts(h,i=>{val c=cards(i.toInt);Wire.CardInfo(c.id,c.kind=="review",BigInt(c.lines))}).map {a=>
    js.Dynamic.literal(card=a.card,ok=a.ok,judge=a.judge,auto=a.auto,changed=a.changed,answer=a.answer,reason=a.reason,
      ms=a.ms.toDouble,shownMs=a.shownMs.toDouble,over=a.over)
  }.toJSArray
  def encode(data: Tea.SaveData): String = {
    val attempts=attemptsJson(data.history)
    js.JSON.stringify(js.Dynamic.literal(sessionId=sessionId,startedAt=new js.Date(data.started.toDouble).toISOString(),
      endedAt=new js.Date(data.ended.toDouble).toISOString(),secPerLine=data.speed.toDouble/1000,attempts=attempts))
  }
  // Fire and forget: the next snapshot and the final save carry everything, so a failure is ignored.
  def postProgress(r: Tea.Run): Unit = {
    progressSeq+=1
    val body=js.JSON.stringify(js.Dynamic.literal(sessionId=sessionId,seq=progressSeq,startedAt=new js.Date(r.started.toDouble).toISOString(),
      at=new js.Date().toISOString(),secPerLine=r.state.base.speed.toDouble/1000,attempts=attemptsJson(r.state.base.history)))
    request("/api/session/progress",Some(body)).onComplete(_=>())
  }
  def execute(effect: Tea.Effect): Unit = effect match {
    case Tea.NothingToDo()=>()
    case Tea.RememberLanguage(language)=>dom.window.localStorage.setItem("drill-language",if(language==Tea.Korean())"ko"else "en")
    case Tea.FetchCatalogue(epoch)=>
      gradeAbort.foreach(_.abort());gradeAbort=None
      request("/api/sets").map(parseCatalogue).onComplete {
        case Success(c)=>dispatch(Tea.CatalogueLoaded(epoch,choices(c.sets)),()=>{catalogue=Some(c)})
        case Failure(_)=>dispatch(Tea.CatalogueError(epoch))
      }
    case Tea.FetchSession(epoch,selected)=>
      val query=selectedIds(selected).sorted.map(id=>"set="+js.URIUtils.encodeURIComponent(id)).mkString("&")
      request("/api/session?"+query).onComplete {
        case Success(raw)=>
          try {
            val parsed=scala.util.Random.shuffle(parseCards(raw.cards))
            val speed=num(raw.secPerLine)
            if(speed<3 || speed>15)throw new Exception("Invalid speed")
            val groups=parsed.map(_.set).distinct
            val deck=parsed.zipWithIndex.reverse.foldLeft[Deck](Empty()){case(tail,(c,i))=>
              More(Card(BigInt(i),BigInt(groups.indexOf(c.set)),if(c.kind=="new")BigInt(3)else BigInt(1),0,
                if(c.kind=="new")Unseen()else Waiting(),1,0,0,BigInt(c.lines)),tail)
            }
            val id=js.Dynamic.global.crypto.randomUUID().asInstanceOf[String]
            dispatch(Tea.SessionLoaded(epoch,deck,BigInt((speed*1000).toLong)),()=>{cards=parsed;sessionId=id;progressSeq=0})
          }catch{case _:Throwable=>dispatch(Tea.SessionError(epoch,true))}
        case Failure(_)=>dispatch(Tea.SessionError(epoch,false))
      }
    case Tea.AskGrader(epoch,ticket,serial,card,answer)=>
      val controller=new dom.AbortController();gradeAbort=Some(controller)
      val timeout=dom.window.setTimeout(()=>controller.abort(),20000)
      request("/api/grade",Some(js.JSON.stringify(js.Dynamic.literal(card=cards(card.toInt).id,answer=answer))),Some(controller.signal)).map{r=>
        (if(bool(r.ok))1 else 0,if(!js.isUndefined(r.auto) && bool(r.auto))0 else 1,optionalText(r.reason))
      }.onComplete{result=>
        dom.window.clearTimeout(timeout)
        if(gradeAbort.contains(controller))gradeAbort=None
        result match{
          case Success((ok,judge,reason))=>dispatch(Tea.Graded(epoch,ticket,serial,ok,judge,reason))
          case Failure(_)=>dispatch(Tea.Graded(epoch,ticket,serial,2,1,""))
        }
      }
    case Tea.Persist(epoch,ticket,serial,data)=>
      request("/api/session",Some(encode(data))).map(r=>bool(r.ok)).onComplete{
        case Success(ok)=>dispatch(Tea.Stored(epoch,ticket,serial,ok))
        case Failure(_)=>dispatch(Tea.Stored(epoch,ticket,serial,false))
      }
  }
  def clock(since: Double, until: Double, action: Option[Tea.Ui]): Unit = {
    bar.removeAttribute("hidden");bar.classList.remove("over")
    action.foreach(msg=>timer=dom.window.setTimeout(()=>dispatch(msg),math.max(0,until-js.Date.now())))
    def update():Unit={val left=math.max(0,math.min(1,(until-js.Date.now())/math.max(1,until-since)));fill.style.transform=s"scaleX($left)";if(left==0)bar.classList.add("over")}
    update();ticker=dom.window.setInterval(()=>update(),100)
  }
  def showSummary(stats: Tea.Metrics): Unit = {
    val row=el("div","nums")
    Vector(t("Accuracy","정답률")->(if(stats.attempts==0)"—"else s"${stats.percent}%"),
      t("Time per card","카드당 시간")->(if(stats.attempts==0)"—"else f"${stats.meanMs.toDouble/1000}%.1fs"),
      t("Attempts","시도")->stats.attempts.toString).foreach{(label,value)=>val n=el("div","num");append(n,el("b","",value),el("span","",label));append(row,n)}
    append(stage,row)
  }
  // The learner's answer beside the reference; `verdict` tints the answer when it is known.
  def comparison(answer: String, code: String, verdict: Option[Boolean]): dom.html.Element = {
    val cmp=el("div","cmp")
    Vector((t("Your answer","내 답"),answer,verdict.map(ok=>if(ok)"good"else"bad").getOrElse("")),(t("Reference","카드"),code,"")).foreach{(label,text,cls)=>
      val part=el("div",cls);append(part,el("small","",label),el("pre","",text));append(cmp,part)}
    cmp
  }
  def renderSession(r: Tea.Run, view: Tea.View): Unit = {
    val b=r.state.base
    b.phase match {
      case Showing() | Reviewing(_) | Answering() | Grading() | SelfJudging()=>
        val c=cards(b.active.toInt);val article=el("article","card")
        append(article,withCode(el("h1"),c.title));if(c.prompt.nonEmpty)append(article,withCode(el("p","prompt"),c.prompt))
        b.phase match{
          case Showing() | Reviewing(_)=>
            view.feedback match {
              case Tea.Verdict(_,_,answer,_,ok,_,true,_,_)=>append(article,comparison(answer,c.code,Some(ok)))
              case _=>val pre=el("pre");append(pre,el("code","",c.code));append(article,pre)
            }
            append(hint,control(view.continue,t("Continue","계속")))
          case Answering()=>
            val area=el("textarea").asInstanceOf[dom.html.TextArea];area.rows=8;area.spellcheck=false;area.value=r.draft
            area.setAttribute("aria-label",c.title);area.setAttribute("autocapitalize","off")
            val epoch=model.epoch;val revision=model.revision
            area.oninput=(_:dom.Event)=>dispatch(Tea.Ui(epoch,revision,Tea.Edit(area.value)))
            append(article,area);append(hint,control(view.submit,t("Submit","확인")))
          case Grading()=>append(article,el("p","quiet",t("Grading…","채점 중…")))
          case SelfJudging()=>
            append(article,el("p","prompt",t("Grader unavailable. Compare and judge your answer.","채점기를 사용할 수 없어. 답을 비교해서 판단해줘.")))
            append(article,comparison(b.answer,c.code,None));append(hint,control(view.no,t("Incorrect","틀림")),control(view.yes,t("Correct","맞음")))
          case _=>()
        }
        append(stage,article)
        if(view.progress.until>view.progress.from)clock(view.progress.from.toDouble,view.progress.until.toDouble,if(view.deadline>=0)Some(view.expiry)else None)
        if(view.submit.enabled)stage.querySelector("textarea").asInstanceOf[dom.html.TextArea].focus()
        if(view.end.enabled)append(hint,control(view.end,t("End session","세션 종료")))
      case Complete()=>showSummary(view.metrics);append(hint,control(view.save,t("Save now","지금 저장")),el("span","",t("Saves automatically in 8 seconds","8초 후 자동 저장")));clock(b.since.toDouble,view.deadline.toDouble,Some(view.expiry))
      case Saving()=>append(stage,el("p","quiet",t("Saving…","저장 중…")))
      case SaveFailed()=>append(stage,el("p","quiet err",t("Could not save","저장하지 못했어")));append(hint,control(view.save,t("Retry save","저장 재시도")))
      case Done()=>showSummary(view.metrics);append(hint,control(view.refresh,t("Choose cards","카드 선택")))
      case Ready()=>()
    }
    view.feedback match{
      case Tea.Verdict(card,serial,answer,original,ok,reason,review,yes,no)=>
        val feedback=el("aside","decision");feedback.id="decision";feedback.setAttribute("aria-live","polite")
        if(!review)append(feedback,el("small","",t(s"Previous answer · #$serial",s"직전 답 · ${serial}번째 시도")))
        val verdict=el("div",if(ok)"verdict yes"else"verdict no")
        append(verdict,el("b","",if(ok)t("Correct","맞음")else t("Incorrect","틀림")));if(!review)append(verdict,withCode(el("span"),cards(card.toInt).title));append(feedback,verdict)
        if(reason.nonEmpty)append(feedback,el("p","",(if(ok!=original)t("Original reason: ","원래 판정 이유: ")else "")+reason))
        if(!review){val detail=el("details");append(detail,el("summary","",t("Submitted answer","제출한 답")),el("pre","",answer));append(feedback,detail)}
        append(feedback,if(ok)control(no,t("Change to incorrect","틀림으로 수정"))else control(yes,t("Change to correct","맞음으로 수정")))
        append(stage,feedback)
      case Tea.NoFeedback()=>()
    }
    if(r.quitAsked)append(hint,el("span","quit-notice",t("Press End session or Escape again to finish.","세션 종료 또는 Esc를 한 번 더 누르면 마쳐.")))
  }
  def render(): Unit = {
    val view=Tea.present(model)
    stopTimers();clear(stage);clear(hint);stage.setAttribute("class","")
    dom.document.documentElement.setAttribute("lang",lang)
    languageButton.foreach(_.textContent=if(lang=="en")"한국어"else"English")
    Seq("nav-learn"->t("Problem study","문제 학습"),"nav-book"->t("Book","교본")).foreach((id,label)=>Option(dom.document.getElementById(id)).foreach(_.textContent=label))
    view.screen match{
      case Tea.Catalogue()=>renderCatalogue(view)
      case Tea.LoadingCatalogue() | Tea.LoadingSession()=>message(t("Loading…","불러오는 중…"))
      case Tea.CatalogueFailed()=>message(t("Could not load cards","카드를 불러오지 못했어"));append(hint,control(view.refresh,t("Retry","다시 시도")))
      case Tea.SessionFailed(bad)=>message(if(bad)t("Invalid session data","세션 데이터를 읽을 수 없어")else t("Could not start session","세션을 시작하지 못했어"));append(hint,control(view.refresh,t("Choose cards","카드 선택")))
      case Tea.EmptySession()=>message(t("No cards due or daily new-card limit reached.","복습할 카드가 없거나 오늘 새 카드 한도에 도달했어."));append(hint,control(view.refresh,t("Choose cards","카드 선택")))
      case Tea.Active(r)=>renderSession(r,view)
    }
  }
  def recallMain(): Unit = {
    val nav=el("nav","language-nav");val language=button(if(lang=="en")"한국어"else"English"){dispatch(ui(Tea.ChangeLanguage()))}
    val learn=el("a","",t("Problem study","문제 학습")).asInstanceOf[dom.html.Anchor];learn.href="/learn";learn.id="nav-learn"
    val book=el("a","",t("Book","교본")).asInstanceOf[dom.html.Anchor];book.href="/book";book.id="nav-book"
    languageButton=Some(language);append(nav,learn,book,language);dom.document.body.insertBefore(nav,dom.document.body.firstChild)
    dom.document.addEventListener("keydown",(e:dom.KeyboardEvent)=>{
      if(!e.isComposing){
        val view=Tea.present(model)
        if(e.key=="Enter" && (e.metaKey || e.ctrlKey) && view.submit.enabled){e.preventDefault();dispatch(view.submit.message)}
        else if(e.key=="Enter" && view.continue.enabled){e.preventDefault();dispatch(view.continue.message)}
        else if(e.key=="Escape" && view.end.enabled){e.preventDefault();dispatch(view.end.message)}
        else if(e.key=="Tab" && view.submit.enabled && dom.document.activeElement.tagName=="TEXTAREA"){
          e.preventDefault();val area=dom.document.activeElement.asInstanceOf[dom.html.TextArea];val pos=area.selectionStart
          area.value=area.value.take(pos)+"  "+area.value.drop(area.selectionEnd);area.selectionStart=pos+2;area.selectionEnd=pos+2
          dispatch(ui(Tea.Edit(area.value)))
        }
      }
    })
    dom.window.addEventListener("beforeunload",(e:dom.BeforeUnloadEvent)=>{
      if(Tea.present(model).warnOnLeave){e.preventDefault();e.returnValue=""}
    })
    dispatch(ui(Tea.Refresh()))
  }
  def main(args: Array[String]): Unit = if(dom.window.location.pathname=="/learn")CoachUI.mount()else recallMain()
}
