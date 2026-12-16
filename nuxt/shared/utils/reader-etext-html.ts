import { Parser } from "htmlparser2"

export const maximumReaderEtextBytes = 2 * 1024 * 1024

export function readerEtextPagePath(workId: string, pageIndex: number): string {
  const filename = String(pageIndex).padStart(5, "0")
  return `/txt/${encodeURIComponent(workId)}/res_${filename}.html`
}

const readerHtmlVoidElements = new Set([
  "area", "base", "basefont", "br", "col", "command", "embed", "frame", "hr", "img", "input", "isindex", "keygen", "link", "meta", "param", "source", "track", "wbr"
])

class ReaderHtmlParser extends Parser {
  selfClosingToken = false
  override onselfclosingtag(endIndex: number): void {
    this.selfClosingToken = true
    super.onselfclosingtag(endIndex)
    this.selfClosingToken = false
  }
}

export function normalizeReaderPageHtml(source: string): string {
  // Published etext is XHTML-like. In HTML, <div/> stays open and can swallow
  // the enclosing Reader's SSR fragment markers. Edit only token boundaries;
  // do not reserialize text, attributes, comments, or foreign SVG/MathML.
  let copied = 0
  let output = ""
  let rawTextUntil = 0
  const rawTextElements = new Set(["script", "style", "title", "textarea", "xmp", "iframe", "noembed", "noframes", "noscript"])
  const foreign: boolean[] = []
  const parser: ReaderHtmlParser = new ReaderHtmlParser({
    onopentag(name, _attributes, implied) {
      const isForeign = foreign.at(-1) === true || name === "svg" || name === "math"
      foreign.push(isForeign)
      if (implied || isForeign || parser.startIndex < rawTextUntil) return
      // Preserve browser raw text even where htmlparser2 emits element tokens.
      // Plaintext has no closing-tag escape: its remaining bytes stay literal.
      if (name === "plaintext") { rawTextUntil = source.length; return }
      if (!parser.selfClosingToken && rawTextElements.has(name)) {
        const closing = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, "iu")
          .exec(source.slice(parser.endIndex + 1))
        rawTextUntil = closing ? parser.endIndex + 1 + closing.index : source.length
      }
      if (!parser.selfClosingToken || readerHtmlVoidElements.has(name)) return
      const token = source.slice(parser.startIndex, parser.endIndex + 1)
      const originalName = /^<([^\s/>]+)/u.exec(token)?.[1]
      if (!originalName) return
      output += source.slice(copied, parser.endIndex - 1) + `></${originalName}>`
      copied = parser.endIndex + 1
    },
    onclosetag() { foreign.pop() }
  }, { decodeEntities: false, recognizeSelfClosing: true })
  parser.end(source)
  return copied ? output + source.slice(copied) : source
}

// Display form shared by the SSR Reader route and client-side page turns.
export function readerEtextDisplayHtml(source: string): string {
  return normalizeReaderPageHtml(source).replaceAll("\u00ad", "-")
}
