package study

import Coach.*

/** Plain pure decisions the screen applies; the DOM code in CoachUI only reads facts, calls these and applies the result. Their boundaries are exercised by the browser checks (notes.test, agent.test, work.test, grading.test). */
object CoachRules {
  def bookFor(b: Books, field: String): String = b match {
    case MoreBooks(f,u,tail)=>if(f==field)u else bookFor(tail,field)
    case NoBooks()=>""
  }
  /** Where the Notes link goes: the book of the open problem's field, else today's page; "" hides the link. */
  def noteLink(n: Note, field: String): String = {
    val book=if(field=="")"" else bookFor(n.books,field)
    if(book!="")book else n.url
  }
  /** Which word the status line shows: "" for idle and for anything the server never sends. */
  def noteWord(status: String): String =
    if(status=="working")"writing" else if(status=="uploading" || status=="retrying" || status=="unconfigured" || status=="error")status else ""
  def noteBusy(status: String): Boolean = status=="working" || status=="uploading"
  /** The server's error text goes to the tooltip, only for the two states that carry one. */
  def noteHint(status: String, error: String): String = if(status=="retrying" || status=="error")error else ""
  /** The effort after a change of model: kept when the new model supports it (or none is set), else the recommended one on the recommended model, else the default (""). */
  def effortAfterModelChange(current: String, supported: Boolean, recommendedModel: Boolean, recommended: String): String =
    if(supported)current else if(recommendedModel)recommended else ""
  def stuck(text: String): Boolean=text=="모르겠다" || text=="모르겠어" || text=="모르겠어요" || text=="잘 모르겠어" || text=="잘 모르겠어요" || text=="i don't know" || text=="i'm stuck" || text=="i am stuck"
  def questionKind(text: String): Kind=if(stuck(text))Child()else Chat()
  /** The problem a `?problem=` link opens: only a path the server listed, else none. */
  def linkedProblem(query: Option[String], paths: Vector[String]): Option[String] = query.filter(paths.contains)
}
