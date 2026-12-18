import type { ManagedAssetHtml, SanitizedHtml } from "#shared/types/renderable-html"
import {
  issueEditorEtextHtml,
  issueManagedReaderHtml,
  issueReaderOcrHtml
} from "#shared/utils/renderable-html"
import { parseHtmlDocument } from "./html-document"

/**
 * The text pipeline joins a word hyphenated across a line break ("Skomaka-",
 * line break, "ren") into one search token that carries the first half's word
 * id, so a hit on the whole word ends on the first half. The reader page keeps
 * both halves and the hyphen as their own spans, with a <br> after the hyphen.
 * Returns the span index of the second half when the span at `end` is such a
 * first half, so the highlight covers the whole word; otherwise `end`.
 */
function extendOverLineBreakHyphen(spans: readonly Element[], end: number): number {
  const word = spans[end]
  const hyphen = spans[end + 1]
  const secondHalf = spans[end + 2]
  if (!word || !hyphen || !secondHalf) return end
  if (word.nextSibling !== hyphen) return end
  const hyphenText = hyphen.textContent?.trim()
  if (hyphenText !== "-" && hyphenText !== "\u00ad") return end

  let node = hyphen.nextSibling
  while (node && node.nodeType === 3 && !node.textContent?.trim()) node = node.nextSibling
  if (!node || node.nodeType !== 1 || (node as Element).tagName.toLowerCase() !== "br") return end
  return secondHalf.textContent?.trim() ? end + 2 : end
}

function markSimpleContiguousWords(
  html: string,
  fromWordId: string,
  toWordId: string
): string | null {
  const document = parseHtmlDocument(`<div data-editor-highlight-root>${html}</div>`)
  const root = document.querySelector("[data-editor-highlight-root]")
  if (!root) return null
  const spans = Array.from(root.querySelectorAll("span[id]"))
  const start = spans.findIndex(span => span.getAttribute("id") === fromWordId)
  const lastEnd = spans.findLastIndex(span => span.getAttribute("id") === toWordId)
  if (start < 0 || lastEnd < start) return null
  const end = extendOverLineBreakHyphen(spans, lastEnd)
  for (let position = start; position <= end; position += 1) {
    spans[position]!.classList.add("markee")
    if ((position - start) % 2 === 1) spans[position]!.classList.add("flip")
  }
  return root.innerHTML
}

export function markEditorEtextHtml(
  html: SanitizedHtml<"editor-etext">,
  fromWordId: string,
  toWordId: string
): SanitizedHtml<"editor-etext"> {
  const marked = markSimpleContiguousWords(html, fromWordId, toWordId)
  return marked === null ? html : issueEditorEtextHtml(marked)
}

export function markReaderOcrHtml(
  html: SanitizedHtml<"reader-ocr">,
  fromWordId: string,
  toWordId: string
): SanitizedHtml<"reader-ocr"> {
  const marked = markSimpleContiguousWords(html, fromWordId, toWordId)
  return marked === null ? html : issueReaderOcrHtml(marked)
}

type ReaderSearchMarker = Readonly<{
  fromWordId: string
  hitPageIndex: number
  hitPageName: string
  pageIndex: number
  pageName: string
  toWordId: string
}>

function markReaderSearchHtml(html: string, marker: ReaderSearchMarker): string | null {
  if (marker.hitPageName !== marker.pageName || marker.hitPageIndex !== marker.pageIndex) {
    return null
  }

  const document = parseHtmlDocument(`<div data-reader-highlight-root>${html}</div>`)
  const root = document.querySelector("[data-reader-highlight-root]")
  if (!root) return null

  const spans = Array.from(root.querySelectorAll("span[id]"))
  const startMatches = spans.filter(span => span.getAttribute("id") === marker.fromWordId)
  const endMatches = spans.filter(span => span.getAttribute("id") === marker.toWordId)
  if (startMatches.length === 0 || endMatches.length === 0) return null

  const isValidDuplicateGroup = (matches: typeof spans): boolean => {
    if (matches.length === 1) return true

    const indexes = matches.map(match => spans.indexOf(match))
    return matches.every((match, index) =>
      indexes[index] === indexes[0]! + index
      && !match.hasAttribute("hidden")
      && match.getAttribute("aria-hidden") !== "true"
      && Boolean(match.textContent?.trim())
    )
  }
  if (!isValidDuplicateGroup(startMatches) || !isValidDuplicateGroup(endMatches)) return null

  const start = spans.indexOf(startMatches[0]!)
  const lastEnd = spans.indexOf(endMatches.at(-1)!)
  if (start < 0 || lastEnd < start) return null
  const end = extendOverLineBreakHyphen(spans, lastEnd)

  for (let index = start; index <= end; index += 1) {
    spans[index]!.classList.add("markee")
    if ((index - start) % 2 === 1) spans[index]!.classList.add("flip")
  }
  return root.innerHTML
}

export function markReaderSearchEtextHtml(
  html: ManagedAssetHtml<"reader-etext">,
  marker: ReaderSearchMarker
): ManagedAssetHtml<"reader-etext"> {
  const marked = markReaderSearchHtml(html, marker)
  return marked === null ? html : issueManagedReaderHtml(marked)
}

export function markReaderSearchOcrHtml(
  html: SanitizedHtml<"reader-ocr">,
  marker: ReaderSearchMarker
): SanitizedHtml<"reader-ocr"> {
  const marked = markReaderSearchHtml(html, marker)
  return marked === null ? html : issueReaderOcrHtml(marked)
}
