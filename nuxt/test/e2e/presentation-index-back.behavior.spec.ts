import { expect, test, type Page } from "@playwright/test"
import { fixtureOrigin } from "../helpers/test-origins"

const indexContentPath = "/red/presentationer/presentationerForfattare.html"
const repetitions = Number(process.env.LITTB_PRESENTATION_BACK_REPETITIONS || 6)
// The index links to Presentations, author pages and works in the reader.
// Whatever was opened, Back must find the index as a fresh load shows it.
const targets: Array<{ href?: string, push?: string, bodyClass: RegExp }> = [
  { href: "/presentationer/specialomraden/Censur.html", bodyClass: /\bsubpage\b/ },
  { push: "/f%C3%B6rfattare/S%C3%B6derbergH/titlar/DoktorGlas/sida/-2/etext", bodyClass: /\bpage-reading\b/ },
  { href: "SoderbergH/presentation", bodyClass: /\bpage-authorInfo\b/ },
  { href: "/presentationer/specialomraden/Rostratt.html", bodyClass: /\bsubpage\b/ },
  { href: "/presentationer/vandringar/VandringElam.html", bodyClass: /\bsubpage\b/ }
]

async function routeFixtureAssets(page: Page, delayIndex: () => number) {
  await page.route("**/*", async route => {
    const url = new URL(route.request().url())
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) return route.abort("blockedbyclient")
    if (["/app/style/litteraturbanken.css", "/app/style/date.css"].includes(url.pathname)) {
      const response = await route.fetch({ url: `${fixtureOrigin}${url.pathname}${url.search}` })
      return route.fulfill({ response })
    }
    if (url.pathname === indexContentPath) {
      const delay = delayIndex()
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    }
    return route.continue()
  })
}

async function navigateClient(page: Page, path: string) {
  await page.evaluate(async value => {
    type Router = { push: (path: string) => Promise<unknown> }
    type VueRoot = HTMLElement & {
      __vue_app__?: { config: { globalProperties: { $router?: Router } } }
    }
    const router = (document.querySelector("#__nuxt") as VueRoot | null)
      ?.__vue_app__?.config.globalProperties.$router
    if (!router) throw new Error("Nuxt router is unavailable")
    await router.push(value)
  }, path)
}

async function indexBox(page: Page) {
  return page.locator("#mainview .doc.main .content").first().evaluate(element => ({
    pageClass: /\bpage-presentation\b/.test(document.body.className),
    internalScroll: Math.max(0, element.scrollHeight - element.clientHeight - 1),
    tallerThanWindow: element.getBoundingClientRect().height > window.innerHeight
  }))
}

// The list box grows with its content (production), so the document, not the
// box, scrolls.
async function expectIndexBoxGrows(page: Page, round: number | "load") {
  await expect.poll(() => indexBox(page), { message: `index box after ${round}` })
    .toEqual({ pageClass: true, internalScroll: 0, tallerThanWindow: true })
}

for (const delay of [0, 400]) {
  test(`Presentation index keeps its page height and scroll through repeated Back (${delay}ms content)`, async ({ page }) => {
    test.setTimeout(60_000 + repetitions * 10_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    let delayIndex = 0
    await routeFixtureAssets(page, () => delayIndex)
    await page.goto("/presentationer", { waitUntil: "networkidle" })
    await expectIndexBoxGrows(page, "load")
    const freshHeight = await page.evaluate(() => document.documentElement.scrollHeight)

    for (let round = 0; round < repetitions; round += 1) {
      const target = targets[round % targets.length]!
      const link = page.locator(`#mainview a[href*="${target.href}"]`).first()
      if (target.href) await link.scrollIntoViewIfNeeded()
      else await page.evaluate(top => window.scrollTo({ top }), 700 + round * 41)
      await page.evaluate(() => window.scrollBy(0, 37))
      const before = await page.evaluate(() => window.scrollY)
      expect(before, `scroll before round ${round}`).toBeGreaterThan(300)
      if (target.push) await navigateClient(page, target.push)
      else await link.click()
      await expect(page, `round ${round}`).not.toHaveURL(/\/presentationer$/)
      await expect(page.locator("body")).toHaveClass(target.bodyClass)
      await page.waitForLoadState("networkidle")

      delayIndex = delay
      await page.goBack()
      await expect(page).toHaveURL("/presentationer")
      await expect(page.locator("#mainview .doc.main .content").first()).toBeVisible()
      await expectIndexBoxGrows(page, round)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight), {
        message: `page height after round ${round}`
      }).toBe(freshHeight)
      await expect.poll(() => page.evaluate(() => window.scrollY), {
        message: `restored scroll after round ${round} (${target.href ?? target.push})`
      }).toBeCloseTo(before, 0)
      delayIndex = 0
    }
  })
}
