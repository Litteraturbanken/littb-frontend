import { DOMParser } from "linkedom"
import { beforeAll, describe, expect, test } from "vitest"
import {
  READER_OG_TAG_PRIORITY,
  readerOpenGraphAuthor,
  readerOpenGraphDescription,
  readerOpenGraphExcerpt,
  readerOpenGraphMeta,
  readerOpenGraphOrigin,
  readerOpenGraphTitle
} from "../../app/lib/reader-open-graph"

beforeAll(() => {
  const globals = globalThis as Record<string, unknown>
  globals.DOMParser ??= DOMParser
})

describe("reader Open Graph metadata", () => {
  test("titles a page like the production snapshot service", () => {
    expect(readerOpenGraphTitle({
      partLabel: "Nattskärran",
      title: "Moln",
      author: "Karin Boye",
      imprintYear: "1922"
    })).toBe("Nattskärran — Moln av Karin Boye (1922)")
    expect(readerOpenGraphTitle({
      partLabel: "",
      title: "Samlade Verk 6. Röda rummet",
      author: "August Strindberg",
      imprintYear: "1981"
    })).toBe("Samlade Verk 6. Röda rummet av August Strindberg (1981)")
  })

  test("leaves out years that are not a single four-digit year", () => {
    expect(readerOpenGraphTitle({
      partLabel: null,
      title: "Brev",
      author: null,
      imprintYear: "1881–1883"
    })).toBe("Brev")
  })

  test("names the first contributor with its role", () => {
    expect(readerOpenGraphAuthor([
      { author_id: "BergF", full_name: "Fridtjuv Berg", surname: "Berg", author_type: "editor", role: null }
    ])).toBe("Fridtjuv Berg red.")
    expect(readerOpenGraphAuthor([])).toBeNull()
  })

  test("describes a page with its first four verse lines", () => {
    const html = `<div class="etext txt"><div class="_head">NATTSKÄRRAN.</div>
      <div class="_lg"><span class="_l">Halvvaken ruvar   sommarnatten</span>
      <span class="_l">stilla på drömmar, dem ingen vet.</span>
      <span class="_l"> </span>
      <span class="_l">Tjärnarnas blanka vatten</span>
      <span class="_l">spegla en skymningshimmels</span>
      <span class="_l">bleka oändlighet.</span></div></div>`
    expect(readerOpenGraphExcerpt(html)).toBe(
      "Halvvaken ruvar sommarnatten / stilla på drömmar, dem ingen vet. / Tjärnarnas blanka vatten"
    )
  })

  test("falls back to a reading invitation for prose and facsimiles", () => {
    expect(readerOpenGraphDescription("", "Röda rummet", "August Strindberg"))
      .toBe("Läs Röda rummet av August Strindberg på Litteraturbanken")
    expect(readerOpenGraphDescription("", null, null))
      .toBe("Läs texten av författaren på Litteraturbanken")
  })

  test("points previews at the forwarded public host", () => {
    expect(readerOpenGraphOrigin({ forwardedHost: "stage.litteraturbanken.se", host: "lb-frontend.pub.lb.se" }))
      .toBe("https://stage.litteraturbanken.se")
    expect(readerOpenGraphOrigin({ forwardedHost: "litteraturbanken.se, lb-frontend.pub.lb.se" }))
      .toBe("https://litteraturbanken.se")
    expect(readerOpenGraphOrigin({ forwardedHost: "evil.example", host: "lb-frontend.pub.lb.se" }))
      .toBe("https://litteraturbanken.se")
    expect(readerOpenGraphOrigin({ host: "127.0.0.1:3000" })).toBe("http://127.0.0.1:3000")
  })

  test("emits the production tag set at the top of <head>", () => {
    const meta = readerOpenGraphMeta({
      url: "https://stage.litteraturbanken.se/f%C3%B6rfattare/BoyeK/titlar/Moln/sida/7/etext",
      imageUrl: "https://stage.litteraturbanken.se/og-image/f%C3%B6rfattare/BoyeK/titlar/Moln/sida/7/etext",
      title: "Nattskärran — Moln av Karin Boye (1922)",
      description: "Halvvaken ruvar sommarnatten",
      author: "Karin Boye"
    })
    expect(meta.map(tag => tag.property ?? tag.name)).toEqual([
      "og:type", "og:url", "og:title", "og:description", "og:image", "og:image:type",
      "og:image:width", "og:image:height", "og:site_name", "og:locale",
      "twitter:card", "twitter:url", "twitter:title", "twitter:description", "twitter:image",
      "article:author"
    ])
    expect(meta.every(tag => tag.tagPriority === READER_OG_TAG_PRIORITY)).toBe(true)
  })
})
