import { expect, test, type Page } from "@playwright/test"

// Production (app/styles/_mobile.scss) stacks the reader's navigation, page
// and sidebar only up to 568px. Wider windows keep the three columns side by
// side and scroll the page sideways when they do not fit.
const stackedMaxWidth = 568
const sweepWidths = [
  ...Array.from({ length: (1920 - 320) / 20 + 1 }, (_, index) => 320 + index * 20),
  567, 568, 569, 570, 639, 640, 767, 768, 769, 1023, 1024
].sort((a, b) => a - b)

const readers = [
  { media: "etext", path: "/författare/SöderbergH/titlar/DoktorGlas/sida/-2/etext" },
  { media: "faksimil", path: "/författare/LagerlöfS/titlar/GostaBerlingsSaga/sida/3/faksimil" }
] as const

type Layout = {
  clientWidth: number
  scrollWidth: number
  left: DOMRectJSON
  main: DOMRectJSON
  right: DOMRectJSON
  bodyPaddingRight: number
}
type DOMRectJSON = { left: number; right: number; top: number; bottom: number }

async function readLayout(page: Page, width: number): Promise<Layout> {
  await page.setViewportSize({ width, height: 900 })
  return page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const box = (selector: string): DOMRectJSON => {
      const element = document.querySelector(selector)
      if (!element) throw new Error(`${selector} is missing`)
      const rect = element.getBoundingClientRect()
      return {
        left: rect.left + scrollX,
        right: rect.right + scrollX,
        top: rect.top + scrollY,
        bottom: rect.bottom + scrollY
      }
    }
    const root = document.documentElement
    return {
      clientWidth: root.clientWidth,
      scrollWidth: root.scrollWidth,
      left: box("#leftCorridor"),
      main: box("#mainview"),
      right: box("#rightCorridor"),
      bodyPaddingRight: Number.parseFloat(getComputedStyle(document.body).paddingRight)
    }
  })
}

function describeLayout(layout: Layout): string {
  const { left, main, right } = layout
  if (main.top >= left.bottom - 1 && right.top >= main.bottom - 1) return "stacked"
  if (main.left >= left.right && right.left >= main.right
    && main.top < left.bottom && right.top < main.bottom) return "side-by-side"
  return `mixed ${JSON.stringify(layout)}`
}

for (const reader of readers) {
  for (const workSearch of ["closed", "open"] as const) {
    test(`${reader.media} reader stacks only at production's phone width, sidebar search ${workSearch}`, async ({
      page
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(reader.path, { waitUntil: "networkidle" })
      await expect(page.locator(".reader_main")).toBeVisible()
      if (workSearch === "open") {
        const trigger = page.locator("#rightCorridor .reader-work-search-trigger")
        await trigger.click()
        await expect(trigger).toHaveAttribute("aria-expanded", "true")
      }

      const problems: string[] = []
      for (const width of sweepWidths) {
        const layout = await readLayout(page, width)
        const expected = width <= stackedMaxWidth ? "stacked" : "side-by-side"
        const actual = describeLayout(layout)
        if (actual !== expected) problems.push(`${width}px: expected ${expected}, got ${actual}`)
        // Stacked, nothing may widen the page. Side by side, the page may
        // scroll sideways as on production, but only as far as the sidebar.
        const allowedWidth = expected === "stacked"
          ? layout.clientWidth
          : Math.max(layout.clientWidth, Math.ceil(layout.right.right + layout.bodyPaddingRight))
        if (layout.scrollWidth > allowedWidth) {
          problems.push(`${width}px: scrollWidth ${layout.scrollWidth} exceeds ${allowedWidth}`)
        }
      }
      expect(problems).toEqual([])
    })
  }
}
