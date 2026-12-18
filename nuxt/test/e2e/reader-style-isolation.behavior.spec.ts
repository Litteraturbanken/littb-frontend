import { expect, test, type Page } from "@playwright/test"
import { fixtureOrigin } from "../helpers/test-origins"

// Opening a work adds the reader layout's stylesheet, and client-side
// navigation keeps it in the document. Pages visited afterwards must look
// exactly as they do on a fresh load.
const readerPath = "/f%C3%B6rfattare/S%C3%B6derbergH/titlar/DoktorGlas/sida/-2/etext"
const pages = [
  "/",
  "/bibliotek",
  "/s%C3%B6k",
  "/presentationer",
  "/dramawebben",
  "/f%C3%B6rfattare/SoderbergH",
  "/f%C3%B6rfattare/SoderbergH/titlar"
]
const properties = [
  "display", "position", "width", "height", "max-height", "overflow-x", "overflow-y",
  "margin-top", "margin-right", "margin-bottom", "margin-left",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border-top-width", "border-top-color", "border-left-width", "border-left-color",
  "background-color", "background-image", "color", "font-family", "font-size",
  "font-weight", "line-height", "text-indent", "text-decoration-line"
]
const viewports = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "phone", width: 390, height: 800 }
]

async function routeFixtureAssets(page: Page) {
  await page.route("**/*", async route => {
    const url = new URL(route.request().url())
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) return route.abort("blockedbyclient")
    if (["/app/style/litteraturbanken.css", "/app/style/date.css"].includes(url.pathname)) {
      const response = await route.fetch({ url: `${fixtureOrigin}${url.pathname}${url.search}` })
      return route.fulfill({ response })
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

// Computed styles of the page's elements, keyed by their position in the
// document. Body classes are left out of the keys: pages add theirs in
// varying order.
async function computedStyles(page: Page) {
  return page.evaluate(names => {
    const keyOf = (element: Element) => {
      const parts: string[] = []
      for (let node: Element | null = element; node && node !== document.documentElement; node = node.parentElement) {
        const index = node.parentElement ? [...node.parentElement.children].indexOf(node) : 0
        const classes = node === document.body
          ? ""
          : [...node.classList].slice(0, 3).map(name => `.${name}`).join("")
        parts.unshift(`${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}${classes}:${index}`)
      }
      return parts.join(">")
    }
    const styles: Record<string, string> = {}
    const elements = [document.body, ...document.body.querySelectorAll("*")]
      .filter(element => !element.closest("script, style, noscript, svg"))
      .slice(0, 2000)
    for (const element of elements) {
      const style = getComputedStyle(element)
      const key = keyOf(element)
      for (const name of names) styles[`${key} ${name}`] = style.getPropertyValue(name)
    }
    return styles
  }, properties)
}

function differences(fresh: Record<string, string>, current: Record<string, string>) {
  return Object.keys(fresh)
    .filter(key => key in current && fresh[key] !== current[key])
    .map(key => `${key}: ${fresh[key]} -> ${current[key]}`)
}

for (const viewport of viewports) {
  for (const path of pages) {
    test(`${decodeURIComponent(path)} looks the same after a visit to the reader (${viewport.name})`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await routeFixtureAssets(page)
      await page.goto(path, { waitUntil: "networkidle" })
      await page.waitForTimeout(1000)
      await page.waitForLoadState("networkidle")
      const fresh = await computedStyles(page)
      expect(Object.keys(fresh).length).toBeGreaterThan(properties.length * 20)

      await navigateClient(page, readerPath)
      await expect(page.locator("body")).toHaveClass(/\bpage-reading\b/)
      await expect(page.locator(".reader_main .etext")).toBeVisible()
      await page.goBack()
      await expect(page.locator("body")).not.toHaveClass(/\bpage-reading\b/)
      await page.waitForLoadState("networkidle")

      await expect.poll(
        async () => differences(fresh, await computedStyles(page)),
        { message: "computed styles differing from a fresh load", timeout: 10_000 }
      ).toEqual([])
    })
  }
}
