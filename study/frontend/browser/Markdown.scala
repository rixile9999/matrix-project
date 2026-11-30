package study
import org.scalajs.dom
import scala.scalajs.js

/** Rendering boundary. Markdown HTML is disabled; KaTeX cannot trust embedded commands. */
object Markdown {
  def render(source: String): dom.html.Element = {
    val node=dom.document.createElement("div").asInstanceOf[dom.html.Element]
    node.className="markdown-body"
    val parser=js.Dynamic.global.markdownit(js.Dynamic.literal(html=false,linkify=false,typographer=false))
    // Images are rendered as their alt text: no automatic remote fetches from problem content.
    parser.disable("image")
    node.innerHTML=parser.render(source.linesIterator.filterNot(_.matches("<!-- study:auto-note [a-f0-9]{64} -->")).mkString("\n")).asInstanceOf[String]
    js.Dynamic.global.renderMathInElement(node,js.Dynamic.literal(
      delimiters=js.Array(js.Dynamic.literal(left="$$",right="$$",display=true),js.Dynamic.literal(left="$",right="$",display=false)),
      throwOnError=false,trust=false,maxExpand=1000,maxSize=20,
      ignoredTags=js.Array("script","noscript","style","textarea","pre","code","option")))
    node
  }
}
