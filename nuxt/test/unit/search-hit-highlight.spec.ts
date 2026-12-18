import { describe, expect, test } from "vitest"

import {
  markEditorEtextHtml,
  markReaderOcrHtml,
  markReaderSearchEtextHtml,
  markReaderSearchOcrHtml
} from "../../app/lib/search-hit-highlight"
import {
  issueEditorEtextHtml,
  issueManagedReaderHtml,
  issueReaderOcrHtml
} from "../../shared/utils/renderable-html"

describe("markEditorEtextHtml", () => {
  const source = issueEditorEtextHtml(
    '<p><span id="w1" class="w keep">One</span> <span id="w2" class="w">Two</span> '
    + '<span id="w3" class="w last">Three</span><em data-probe="kept">tail</em></p>'
  )

  test.each([
    ["missing start", "missing", "w3"],
    ["missing end", "w1", "missing"],
    ["reversed bounds", "w3", "w1"]
  ])("keeps every byte unchanged for %s", (_label, fromWordId, toWordId) => {
    expect(markEditorEtextHtml(source, fromWordId, toWordId)).toBe(source)
  })

  test("marks the exact contiguous span range with alternating flip classes", () => {
    expect(markEditorEtextHtml(source, "w1", "w3")).toBe(
      '<p><span id="w1" class="w keep markee">One</span> '
      + '<span id="w2" class="w markee flip">Two</span> '
      + '<span id="w3" class="w last markee">Three</span>'
      + '<em data-probe="kept">tail</em></p>'
    )
  })

  test("uses the last matching end span and preserves markup outside the range", () => {
    const repeated = issueEditorEtextHtml(
      '<section><span id="from" class="w">A</span><span id="to" class="w old">B</span>'
      + '<strong>middle</strong><span id="to" class="w">C</span><i>tail</i></section>'
    )

    expect(markEditorEtextHtml(repeated, "from", "to")).toBe(
      '<section><span id="from" class="w markee">A</span>'
      + '<span id="to" class="w old markee flip">B</span>'
      + '<strong>middle</strong><span id="to" class="w markee">C</span>'
      + '<i>tail</i></section>'
    )
  })

  test("marks OCR HTML with the same exact contiguous class semantics", () => {
    const overlay = issueReaderOcrHtml(
      '<div data-size="625x900"><span id="w1" class="w keep">One</span>'
      + '<span id="w2" class="w">Two</span></div>'
    )

    expect(markReaderOcrHtml(overlay, "w1", "w2")).toBe(
      '<div data-size="625x900"><span id="w1" class="w keep markee">One</span>'
      + '<span id="w2" class="w markee flip">Two</span></div>'
    )
  })

  test("keeps Reader OCR bytes unchanged when the search hit belongs to another page", () => {
    const overlay = issueReaderOcrHtml('<div><span id="w1" class="w">One</span></div>')

    expect(markReaderSearchOcrHtml(overlay, {
      fromWordId: "w1",
      hitPageIndex: 4,
      hitPageName: "5",
      pageIndex: 5,
      pageName: "6",
      toWordId: "w1"
    })).toBe(overlay)
  })

  test("marks complete contiguous visible duplicate groups in Reader OCR", () => {
    const overlay = issueReaderOcrHtml(
      '<div><span id="from" class="w">A</span><span id="from" class="w keep">B</span>'
      + '<i>middle</i><span id="to" class="w">C</span><span id="to" class="w">D</span>'
      + "<strong>tail</strong></div>"
    )

    expect(markReaderSearchOcrHtml(overlay, {
      fromWordId: "from",
      hitPageIndex: 4,
      hitPageName: "5",
      pageIndex: 4,
      pageName: "5",
      toWordId: "to"
    })).toBe(
      '<div><span id="from" class="w markee">A</span>'
      + '<span id="from" class="w keep markee flip">B</span><i>middle</i>'
      + '<span id="to" class="w markee">C</span>'
      + '<span id="to" class="w markee flip">D</span><strong>tail</strong></div>'
    )
  })

  test("uses the same duplicate-group policy for Reader etext", () => {
    const etext = issueManagedReaderHtml(
      '<p><span id="from" class="w">A</span><span id="from" class="w keep">B</span>'
      + '<i>middle</i><span id="to" class="w">C</span></p>'
    )

    expect(markReaderSearchEtextHtml(etext, {
      fromWordId: "from",
      hitPageIndex: 4,
      hitPageName: "5",
      pageIndex: 4,
      pageName: "5",
      toWordId: "to"
    })).toBe(
      '<p><span id="from" class="w markee">A</span>'
      + '<span id="from" class="w keep markee flip">B</span><i>middle</i>'
      + '<span id="to" class="w markee">C</span></p>'
    )
  })

  test.each([
    ["hidden", ' hidden=""', "visible"],
    ["aria-hidden", ' aria-hidden="true"', "visible"],
    ["empty text", "", "   "]
  ])("rejects a Reader OCR duplicate group with a %s member", (_label, attribute, text) => {
    const overlay = issueReaderOcrHtml(
      `<div><span id="from" class="w">A</span><span id="from" class="w"${attribute}>`
      + `${text}</span><span id="to" class="w">C</span></div>`
    )

    expect(markReaderSearchOcrHtml(overlay, {
      fromWordId: "from",
      hitPageIndex: 4,
      hitPageName: "5",
      pageIndex: 4,
      pageName: "5",
      toWordId: "to"
    })).toBe(overlay)
  })
})

describe("words hyphenated across a line break", () => {
  // Shape of res_00016.html in lb8203278 (Strindberg, Abu Casems tofflor, page 17):
  // the search index joins "Skomaka" + "ren" into one token with id w16_13.
  const page = (hyphen: string, gap = "\n<br/>") =>
    '<p><span class="w" id="w16_12">:</span> <span class="w" id="w16_13">Skomaka</span>'
    + `<span class="w" id="w16_14">${hyphen}</span>${gap}<span class="w" id="w16_15">ren</span>`
    + '<span class="w" id="w16_16">;</span> <span class="w" id="w16_17">i</span></p>'
  const marker = (fromWordId: string, toWordId: string) => ({
    fromWordId,
    hitPageIndex: 16,
    hitPageName: "17",
    pageIndex: 16,
    pageName: "17",
    toWordId
  })
  const marked = (html: string) => Array.from(
    new DOMParser().parseFromString(html, "text/html").querySelectorAll(".markee"),
    span => span.id
  )

  test.each(["-", "\u00ad"])("extends a one-word Reader etext hit over the hyphen (%j)", hyphen => {
    expect(marked(markReaderSearchEtextHtml(
      issueManagedReaderHtml(page(hyphen)), marker("w16_13", "w16_13")
    ))).toEqual(["w16_13", "w16_14", "w16_15"])
  })

  test("extends a phrase hit that ends on the hyphenated word", () => {
    expect(marked(markReaderSearchEtextHtml(
      issueManagedReaderHtml(page("-")), marker("w16_12", "w16_13")
    ))).toEqual(["w16_12", "w16_13", "w16_14", "w16_15"])
  })

  test("extends the editor etext highlight the same way", () => {
    expect(marked(markEditorEtextHtml(issueEditorEtextHtml(page("-")), "w16_13", "w16_13")))
      .toEqual(["w16_13", "w16_14", "w16_15"])
  })

  test.each([
    ["a dash inside a line (compound word)", "-", ""],
    ["a spaced dash", "-", " "],
    ["a word that is not a hyphen", "och", "\n<br/>"]
  ])("does not extend over %s", (_label, hyphen, gap) => {
    expect(marked(markReaderSearchEtextHtml(
      issueManagedReaderHtml(page(hyphen, gap)), marker("w16_13", "w16_13")
    ))).toEqual(["w16_13"])
  })

  test("does not extend when the hyphen is not attached to the word", () => {
    const html = page("-").replace('Skomaka</span><span', 'Skomaka</span> <span')
    expect(marked(markReaderSearchEtextHtml(
      issueManagedReaderHtml(html), marker("w16_13", "w16_13")
    ))).toEqual(["w16_13"])
  })
})
