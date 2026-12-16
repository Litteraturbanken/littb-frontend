import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test"

const fixture = `http://127.0.0.1:${process.env.LBAPI_FIXTURE_PORT || "4100"}`

async function reset(request: APIRequestContext) {
  await Promise.all([
    request.delete(`${fixture}/_quick_search_requests`),
    request.delete(`${fixture}/_quick_search_failure`),
    request.delete(`${fixture}/_quick_search_delays`)
  ])
}

async function queries(request: APIRequestContext): Promise<string[]> {
  const response = await request.get(`${fixture}/_quick_search_requests`)
  return (await response.json()).queries
}

function captureBrowserProblems(page: Page) {
  const problems: string[] = []
  page.on("console", message => {
    if (message.type() === "error" || /hydration/i.test(message.text())) {
      problems.push(`console: ${message.text()}`)
    }
  })
  page.on("pageerror", error => problems.push(`pageerror: ${error.message}`))
  return problems
}

async function openShell(page: Page, path = "/om/ide") {
  const problems = captureBrowserProblems(page)
  const response = await page.goto(path, { waitUntil: "networkidle" })
  expect(response?.status()).toBe(200)
  return problems
}

async function openQuickSearch(page: Page) {
  await page.getByRole("button", { name: "Snabbsökning", exact: true }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(page.locator("#autocomplete")).toBeFocused()
}

async function search(page: Page, query: string) {
  await page.locator("#autocomplete").fill(query)
  await expect.poll(async () => page.locator(".quick-search-options").count()).toBe(1)
}

function selectableRows(page: Page): Locator {
  return page.locator('.quick-search-options [role="option"]:not([aria-disabled="true"])')
}

test.beforeEach(async ({ request }) => reset(request))

test("opens from the trigger with exact empty chrome, closes by backdrop, restores focus, and clears on reopen", async ({ page, request }) => {
  const problems = await openShell(page)
  const trigger = page.getByRole("button", { name: "Snabbsökning", exact: true })
  await expect(trigger).toHaveAttribute("title", "Snabbkommando: 's'")

  await openQuickSearch(page)
  await expect(page.getByRole("dialog", { name: "Snabbsökning", exact: true })).toBeVisible()
  await expect(page.locator("body")).toHaveClass(/\bmodal-open\b/)
  const input = page.locator("#autocomplete")
  await expect(input).toHaveAttribute(
    "placeholder",
    "Gå till ett verk, en dikt, en novell eller en författare"
  )
  await expect(input).toHaveAttribute("autocomplete", "off")
  await expect(input).toHaveAttribute("autocorrect", "off")
  await expect(input).toHaveAttribute("autocapitalize", "none")
  await expect(input).toHaveAttribute("spellcheck", "false")
  await expect(page.locator(".quick-search-options")).toHaveCount(0)
  expect(await queries(request)).toEqual([])

  await input.fill("strindberg")
  await expect(page.getByText("Strindberg, August (1849–1912)", { exact: true })).toBeVisible()
  await page.locator(".modal-backdrop").click({ position: { x: 2, y: 2 } })
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator("body")).not.toHaveClass(/\bmodal-open\b/)
  await expect(trigger).toBeFocused()

  await openQuickSearch(page)
  await expect(input).toHaveValue("")
  await expect(page.locator(".quick-search-options")).toHaveCount(0)
  expect(problems).toEqual([])
})

test("trigger opens with Enter and Space and regains focus after each close", async ({ page }) => {
  const problems = await openShell(page)
  const trigger = page.getByRole("button", { name: "Snabbsökning", exact: true })

  await trigger.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("dialog", { name: "Snabbsökning", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()

  await page.keyboard.press("Space")
  await expect(page.getByRole("dialog", { name: "Snabbsökning", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()
  expect(problems).toEqual([])
})

test("lowercase s opens globally while uppercase and focused controls are suppressed", async ({ page }) => {
  const problems = await openShell(page)
  await page.keyboard.press("S")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.keyboard.press("s")
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await page.goto("/om/kontakt", { waitUntil: "networkidle" })
  await page.locator("#emailInput").focus()
  await page.keyboard.press("s")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.locator(".contactform textarea").focus()
  await page.keyboard.press("s")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.locator("#newsletterEmail").selectText()
  await page.keyboard.press("s")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.evaluate(() => {
    const select = document.createElement("select")
    select.id = "quick-search-hotkey-select"
    select.append(new Option("Val", "value"))
    document.body.append(select)
    select.focus()
  })
  await page.keyboard.press("s")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(problems).toEqual([])
})

test("debounces for 200 ms, aborts prior work, and ignores a stale completion", async ({ page, request }) => {
  await request.put(`${fixture}/_quick_search_delays`, {
    data: { strindberg: 500, inga: 0 }
  })
  await openShell(page)
  await openQuickSearch(page)

  await page.locator("#autocomplete").fill("strindberg")
  await page.waitForTimeout(150)
  expect(await queries(request)).toEqual([])
  await expect.poll(async () => (await queries(request)).length).toBe(1)
  await page.locator("#autocomplete").fill("inga")
  await expect(page.getByText("Inga träffar.", { exact: true })).toBeVisible()
  expect(await queries(request)).toEqual(["strindberg", "inga"])

  await page.waitForTimeout(550)
  await expect(page.getByText("Inga träffar.", { exact: true })).toBeVisible()
  await expect(page.getByText("Strindberg, August (1849–1912)", { exact: true })).toHaveCount(0)
})

test("composes remote rows, exact local command order, correction, no-hit, slash, and failure states", async ({ page, request }) => {
  await openShell(page)
  await openQuickSearch(page)

  await search(page, "strindberg")
  await expect(page.locator(".quick-search-options .quick-search-label")).toHaveText([
    "Strindberg, August (1849–1912)",
    "Strindberg – Röda rummet",
    "Lagerlöf – Landskapet"
  ])
  await expect(page.locator(".quick-search-options .type_label")).toHaveText([
    "Författare",
    "Verk, etext",
    "Del, faksimil"
  ])

  await search(page, "s")
  await expect(page.locator(".quick-search-options .quick-search-label")).toHaveText([
    "Inga träffar.",
    "Start",
    "Sök",
    "Skolan",
    "Skolan/lyrik",
    "Statistik"
  ])
  await expect(page.locator('.quick-search-options [role="option"]', { hasText: "Inga träffar." })).toHaveAttribute("aria-disabled", "true")

  const beforeSlash = await queries(request)
  await page.locator("#autocomplete").fill("/id")
  await page.waitForTimeout(300)
  await expect(page.locator(".quick-search-options")).toHaveCount(0)
  expect(await queries(request)).toEqual(beforeSlash)

  await search(page, "strindbrg")
  await expect(page.locator(".quick-search-correction .type_label")).toHaveText("Menade du")
  await page.getByText("strindberg", { exact: true }).click()
  await expect(page.locator("#autocomplete")).toHaveValue("strindberg")
  await expect(page.getByText("Strindberg, August (1849–1912)", { exact: true })).toBeVisible()
  await expect(page.getByRole("dialog")).toBeVisible()

  await request.put(`${fixture}/_quick_search_failure`)
  await search(page, "sta")
  await expect(page.locator(".quick-search-options .quick-search-label")).toHaveText([
    "Start",
    "Statistik"
  ])
  await expect(page.getByText("Inga träffar.", { exact: true })).toHaveCount(0)
})

test("renders static commands together with the index hits for the same query", async ({ page, request }) => {
  await request.put(`${fixture}/_quick_search_delays`, {
    data: { ny: 700, sta: 700 }
  })
  await openShell(page)
  await openQuickSearch(page)

  // Before any request has settled, a static command must not appear alone.
  await page.locator("#autocomplete").fill("ny")
  await expect.poll(async () => (await queries(request)).length).toBe(1)
  await page.waitForTimeout(250)
  await expect(page.locator(".quick-search-options")).toHaveCount(0)
  await expect(page.locator(".quick-search-options .quick-search-label")).toHaveText([
    "Inga träffar.",
    "Nytillkommet"
  ])

  // While a newer request is pending, the previous query's full result set
  // stays as it was instead of mixing old hits with new static commands.
  await search(page, "strindberg")
  const strindbergRows = [
    "Strindberg, August (1849–1912)",
    "Strindberg – Röda rummet",
    "Lagerlöf – Landskapet"
  ]
  await expect(page.locator(".quick-search-options .quick-search-label")).toHaveText(strindbergRows)
  await page.locator("#autocomplete").fill("sta")
  await expect.poll(async () => (await queries(request)).at(-1)).toBe("sta")
  await page.waitForTimeout(250)
  await expect(page.locator(".quick-search-options .quick-search-label")).toHaveText(strindbergRows)
  await expect(page.locator(".quick-search-options .quick-search-label")).toHaveText([
    "Inga träffar.",
    "Start",
    "Statistik"
  ])
})

test("keeps every ordinary static command and alias in Angular order", async ({ page }) => {
  await openShell(page)
  await openQuickSearch(page)

  const cases = [
    ["star", ["Start"]],
    ["b", ["Bibliotek"]],
    ["e", ["Epub"]],
    ["l", ["Ljud och bild", "Läshistorik"]],
    ["sok", ["Sök"]],
    ["p", ["Presentationer"]],
    ["d", ["Dramawebben"]],
    ["n", ["Nytillkommet"]],
    ["sk", ["Skolan", "Skolan/lyrik"]],
    ["o", ["Om"]],
    ["hjalp", ["Hjälp"]],
    ["k", ["Kontakt"]],
    ["sta", ["Start", "Statistik"]]
  ] as const

  for (const [prefix, labels] of cases) {
    await search(page, prefix)
    await expect(page.locator(".quick-search-options .quick-search-label")).toHaveText([
      "Inga träffar.",
      ...labels
    ])
  }
})

test("Nytillkommet opens the canonical Latest collection directly", async ({ page }) => {
  await openShell(page)
  const historyLength = await page.evaluate(() => window.history.length)
  await openQuickSearch(page)
  await search(page, "nyt")

  await page.getByRole("option", { name: "Gå till sidan Nytillkommet", exact: true }).click()
  await expect(page).toHaveURL("/bibliotek?visa=latest&sort=nytillkommet")
  await expect(page.locator('[data-library-tab="latest"]')).toHaveAttribute(
    "aria-current",
    "page"
  )
  await expect(page.locator('[data-library-sort="nytillkommet"]')).toHaveAttribute(
    "aria-current",
    "true"
  )
  expect(await page.evaluate(() => window.history.length)).toBe(historyLength + 1)

  await page.goBack({ waitUntil: "networkidle" })
  await expect(page).toHaveURL("/om/ide")
})

test("mouse and wrapped keyboard selection navigate exact URLs and skip the disabled no-hit row", async ({ page }) => {
  await openShell(page)
  await openQuickSearch(page)
  await search(page, "strindberg")

  const rows = selectableRows(page)
  const input = page.locator("#autocomplete")
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toHaveClass(/\bactive\b/)
  await expect(input).toHaveAttribute("aria-activedescendant", await rows.nth(0).getAttribute("id") ?? "")
  await page.keyboard.press("ArrowUp")
  await expect(rows.nth(2)).toHaveClass(/\bactive\b/)
  await expect(input).toHaveAttribute("aria-activedescendant", await rows.nth(2).getAttribute("id") ?? "")
  await page.keyboard.press("ArrowDown")
  await expect(rows.nth(0)).toHaveClass(/\bactive\b/)
  await expect(input).toHaveAttribute("aria-activedescendant", await rows.nth(0).getAttribute("id") ?? "")
  await rows.nth(1).hover()
  await expect(rows.nth(1)).toHaveClass(/\bactive\b/)
  await expect(input).toHaveAttribute("aria-activedescendant", await rows.nth(1).getAttribute("id") ?? "")
  await rows.nth(1).click()
  await expect(page).toHaveURL(
    "/f%C3%B6rfattare/StrindbergA/titlar/RodaRummet/sida/1/etext"
  )
  await expect(page.locator(".reader_main .etext")).toContainText("frihet")

  await page.goto("/om/ide", { waitUntil: "networkidle" })
  await openQuickSearch(page)
  await search(page, "kon")
  await expect(selectableRows(page)).toHaveCount(1)
  await expect(selectableRows(page)).toHaveText("Gå till sidanKontakt")
  await page.keyboard.press("Tab")
  await expect(page).toHaveURL("/om/kontakt")
})

test("Enter selects the active row and Escape first dismisses options then closes", async ({ page }) => {
  await openShell(page)
  await openQuickSearch(page)
  await search(page, "strindberg")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(page.locator(".quick-search-options")).toHaveCount(0)
  const url = page.url()
  await page.locator("#autocomplete").press("Enter")
  await expect(page).toHaveURL(url)
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.locator("#autocomplete").press("Tab")
  await expect(page).toHaveURL(url)
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await openQuickSearch(page)
  await search(page, "hjä")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL("/om/hjalp")
})

test("footer closes and navigates to the library", async ({ page }) => {
  await openShell(page)
  await openQuickSearch(page)
  const footer = page.locator(".autocomplete .footer")
  await expect(footer).toHaveText(
    "Gå till biblioteket om du vill utföra mer avancerade sökningar"
  )
  await footer.getByRole("link", { name: "biblioteket", exact: true }).click()
  await expect(page).toHaveURL("/bibliotek")
  await expect(page.getByRole("dialog")).toHaveCount(0)
})


// The dialog is a lazily loaded chunk. Its first use after a slow network or a
// deploy that removed the old chunk must never leave a blurred page without a
// dialog: Escape, `s` and the trigger have to keep working.
const quickSearchChunk = (url: URL) => url.pathname.endsWith("/components/global/QuickSearch.vue")

async function expectNoQuickSearch(page: Page) {
  await expect(page.locator("body")).not.toHaveClass(/\bmodal-open\b/)
  await expect(page.locator(".site-shell > #mainview")).toHaveCSS("filter", "none")
  await expect(page.getByRole("dialog")).toHaveCount(0)
}

test("a failed dialog chunk leaves no blurred page and the shortcut recovers", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openShell(page)
  let failures = 0
  await page.route(quickSearchChunk, route => {
    failures += 1
    return route.abort()
  })
  await page.keyboard.press("s")
  await expect.poll(() => failures).toBe(1)
  await expectNoQuickSearch(page)
  await page.keyboard.press("Escape")
  await expectNoQuickSearch(page)

  // A failed dynamic import stays failed in this document, so asking again
  // reloads the page at the same URL, after which the shortcut works.
  await page.unroute(quickSearchChunk)
  const reloaded = page.waitForEvent("load")
  await page.keyboard.press("s")
  await reloaded
  await expect(page).toHaveURL("/om/ide")
  await page.waitForLoadState("networkidle")
  await expectNoQuickSearch(page)
  await page.keyboard.press("s")
  await expect(page.getByRole("dialog", { name: "Snabbsökning", exact: true })).toBeVisible()
  await expect(page.locator("#autocomplete")).toBeFocused()
  await expect(page.locator("body")).toHaveClass(/\bmodal-open\b/)
  await page.keyboard.press("Escape")
  await expectNoQuickSearch(page)
})

test("Escape cancels an open that is still waiting for the dialog chunk", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openShell(page)
  let releaseChunk = () => {}
  const chunkReleased = new Promise<void>(resolve => {
    releaseChunk = resolve
  })
  let requested = false
  await page.route(quickSearchChunk, async route => {
    requested = true
    await chunkReleased
    await route.continue()
  })
  await page.keyboard.press("s")
  await expect.poll(() => requested).toBe(true)
  // Nothing is shown, not even the blur, until the dialog itself exists.
  await expectNoQuickSearch(page)
  await page.keyboard.press("Escape")
  const chunkLoaded = page.waitForResponse(response => quickSearchChunk(new URL(response.url())))
  releaseChunk()
  await chunkLoaded
  // The cancelled open stays cancelled once the chunk arrives.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)))
  await expectNoQuickSearch(page)

  await page.keyboard.press("s")
  await expect(page.getByRole("dialog", { name: "Snabbsökning", exact: true })).toBeVisible()
  await expect(page.locator("#autocomplete")).toBeFocused()
  await page.keyboard.press("Escape")
  await expectNoQuickSearch(page)
})

test("menu and background blur animate together on opening and closing",async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await openShell(page)
  await openQuickSearch(page)
  const main = page.locator(".site-shell > #mainview")
  await expect(main).toHaveCSS("filter", "blur(4px)")
  await expect(page.locator(".quick-search-backdrop")).toHaveCSS("opacity", "0.8")
  await expect(page.locator(".quick-search-presentation")).not.toHaveClass(/quick-search-enter-active/)
  await page.screenshot({ path: testInfo.outputPath("quick-search-open.png") })
  const leaving = await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>("#autocomplete")!
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const main = document.querySelector(".site-shell > #mainview")!
      resolve({
        dialogPresent: document.querySelector('[role="dialog"]') !== null,
        blur: getComputedStyle(main).filter,
        animations: document.getAnimations().length
      })
    })))
  }) as { dialogPresent: boolean, blur: string, animations: number }
  expect(leaving.dialogPresent).toBe(true)
  expect(leaving.blur).not.toBe("none")
  expect(leaving.blur).not.toBe("blur(4px)")
  expect(leaving.animations).toBeGreaterThan(0)
  const trigger = page.getByRole("button", { name: "Snabbsökning", exact: true })
  // Reopen while the leave transition is still active, rather than waiting for
  // removal. The existing presentation must survive and regain input focus.
  await trigger.evaluate(element => (element as HTMLElement).click())
  await expect(page.getByRole("dialog")).toHaveCount(1)
  await expect(page.locator("#autocomplete")).toBeFocused()
  await expect(page.locator(".quick-search-presentation")).not.toHaveClass(/quick-search-enter-active/)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(main).toHaveCSS("filter", "none")
  await expect(trigger).toBeFocused()
})

test("quick search respects reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openShell(page)
  await openQuickSearch(page)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await expect(page.locator(".quick-search-backdrop")).toHaveCSS("opacity", "0.8")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator(".site-shell > #mainview")).toHaveCSS("filter", "none")
})

test("only truncated active results show their full label", async ({ page }) => {
  await page.setViewportSize({ width: 1275, height: 900 })
  await openShell(page)
  await openQuickSearch(page)
  await search(page, "samlade verk 8")

  const fullLabel = "Almqvist – Samlade Verk 8. Återkomsten; Araminta May; Urnan; Kapellet; Palatset; Godolphin; Svenska fattigdomens betydelse; Skaldens natt; Skällnora Qvarn; Friherrinnan"
  const longResult = page.getByRole("option", { name: `Verk, etext ${fullLabel}`, exact: true })
  const shortResult = page.getByRole("option", { name: /Lagerlöf – Landskapet/ })
  const tooltip = page.locator(".quick-search-result-tooltip:visible")

  await shortResult.hover()
  await expect(tooltip).toHaveCount(0)
  await longResult.hover()
  await expect(tooltip).toHaveText(fullLabel)
  const [rowBounds, tooltipBounds] = await Promise.all([longResult.boundingBox(), tooltip.boundingBox()])
  expect(tooltipBounds!.x).toBeGreaterThan(rowBounds!.x + rowBounds!.width)
  expect(tooltipBounds!.x + tooltipBounds!.width).toBeLessThan(1275)

  await page.locator("#autocomplete").press("ArrowDown")
  await expect(shortResult).toHaveClass(/\bactive\b/)
  await expect(tooltip).toHaveCount(0)
  await page.locator("#autocomplete").press("ArrowUp")
  await expect(longResult).toHaveClass(/\bactive\b/)
  await expect(tooltip).toHaveText(fullLabel)

  await page.setViewportSize({ width: 900, height: 600 })
  await expect(tooltip).toBeVisible()
  const narrowBounds = (await tooltip.boundingBox())!
  expect(narrowBounds.x).toBeGreaterThanOrEqual(0)
  expect(narrowBounds.x + narrowBounds.width).toBeLessThanOrEqual(900)
  expect(narrowBounds.y + narrowBounds.height).toBeLessThanOrEqual(600)

  await page.keyboard.press("Escape")
  await expect(tooltip).toHaveCount(0)
})
