import { expect, test, type APIRequestContext, type Locator } from "@playwright/test"

import type { operations } from "../../app/lib/api/generated/lbapi"

async function selectGender(page: import("@playwright/test").Page, value: "" | "female" | "male") {
  await page.locator("[data-library-gender]").click()
  const label = value === "female" ? "Kvinnliga författare" : value === "male" ? "Manliga författare" : "Alla författare"
  await page.getByRole("option", { name: label, exact: true }).click()
}

const fixture = `http://127.0.0.1:${process.env.LBAPI_FIXTURE_PORT || 4100}`
type LibrarySearchRequest = operations["v2_post_library_search"]["requestBody"]["content"]["application/json"]
type LibraryFilters = LibrarySearchRequest["filters"]

function libraryFilters(overrides: Partial<LibraryFilters> = {}): LibraryFilters {
  return {
    query: "", gender: null, categories: [], narrowing_categories: [],
    about_author_ids: [], media: [], languages: [], year_from: null, year_to: null,
    ...overrides
  }
}

async function resetRequests(request: APIRequestContext) {
  await Promise.all([
    request.delete(`${fixture}/_library_relevance_requests`),
    request.delete(`${fixture}/_library_relevance_failure`),
    request.delete(`${fixture}/_library_relevance_delays`),
    request.delete(`${fixture}/_library_query_requests`),
    request.delete(`${fixture}/_library_query_failure`),
    request.delete(`${fixture}/_library_query_delays`),
    request.delete(`${fixture}/_library_imprint_range`),
    request.delete(`${fixture}/_library_imprint_failure`),
    request.delete(`${fixture}/_library_imprint_requests`),
    request.delete(`${fixture}/_library_v2/requests`),
    request.delete(`${fixture}/_library_v2/failures`),
    request.delete(`${fixture}/_library_v2/delays`)
  ])
}

async function relevanceQueries(request: APIRequestContext) {
  const response = await request.get(`${fixture}/_library_v2/requests`)
  const ledger = (await response.json()).search as Array<{
    method: string, path: string, scope: string, body: LibrarySearchRequest
  }>
  return ledger.filter(item => item.body.mode === "all")
}

async function waitForHydration(page: import("@playwright/test").Page) {
  await page.locator('[data-library-mounted="true"]').waitFor({ state: "attached" })
}

async function tabTo(
  page: import("@playwright/test").Page,
  target: import("@playwright/test").Locator,
  maximumTabs = 80
) {
  for (let index = 0; index < maximumTabs; index += 1) {
    await page.keyboard.press("Tab")
    if (await target.evaluate(element => element === document.activeElement)) return
  }
  throw new Error(`Target was not keyboard reachable after ${maximumTabs} Tab presses`)
}

async function chooseMultiOptions(
  page: import("@playwright/test").Page,
  control: import("@playwright/test").Locator,
  labels: readonly string[]
) {
  await control.click()
  for (const label of labels) await control.getByText(label, { exact: true }).click()
  await page.keyboard.press("Escape")
}

test.beforeEach(async ({ request }) => resetRequests(request))

test("inert Library tooltip hosts join keyboard order and reveal their full text", async ({
  page
}) => {
  await page.goto("/bibliotek?visa=epub&filter=unsafe-navigation-hrefs", {
    waitUntil: "networkidle"
  })
  await waitForHydration(page)
  const unsafe = page.locator("[data-library-epub-row]").filter({ hasText: "Osäker navigering" })
  const title = unsafe.locator("[data-library-epub-title]")
  const author = unsafe.locator("[data-library-epub-author]")
  const safe = page.locator("[data-library-epub-row]").filter({ hasText: "Gösta Berlings saga" })

  await expect(title).toHaveAttribute("tabindex", "0")
  await expect(author).toHaveAttribute("tabindex", "0")
  await expect(safe.locator("[data-library-epub-title]")).not.toHaveAttribute("tabindex", /./)
  await expect(safe.locator("[data-library-epub-author]")).not.toHaveAttribute("tabindex", /./)

  await tabTo(page, title)
  await expect(title).toBeFocused()
  await expect(page.getByRole("tooltip")).toHaveText("Doktor Glas. Roman")
  await expect(title).toHaveAttribute("aria-describedby", await page.getByRole("tooltip").getAttribute("id"))
  await expect(title).toHaveCSS("outline-style", "none")
  await expect(title).toHaveCSS("box-shadow", "none")

  await tabTo(page, author, 10)
  await expect(author).toBeFocused()
  await expect(page.getByRole("tooltip")).toHaveText("Hjalmar Söderberg (1869–1941)")
  await expect(author).toHaveAttribute("aria-describedby", await page.getByRole("tooltip").getAttribute("id"))
  await expect(author).toHaveCSS("outline-style", "none")
  await expect(author).toHaveCSS("box-shadow", "none")
  await page.keyboard.press("Tab")
  await expect(page.getByRole("tooltip")).toHaveCount(0)
  await expect(title).not.toHaveAttribute("aria-describedby", /library-tooltip-/)
  await expect(author).not.toHaveAttribute("aria-describedby", /library-tooltip-/)
})

test("Library advanced menus filter typed input", async ({ page }) => {
  await page.goto("/bibliotek?avancerat=1", { waitUntil: "networkidle" })
  await waitForHydration(page)
  for (const marker of ["keywords", "narrowing", "media", "languages"]) {
    const root = page.locator(`[data-library-${marker}]`)
    await root.getByRole("button").first().click()
    const options = root.getByRole("option")
    const label = (await options.filter({ hasNot: page.locator(".select2-results__group") })
      .first().textContent())!.trim()
    const input = root.locator("input.select2-search__field")
    await input.fill("no-such-option-xyz")
    await expect(options).toHaveCount(0)
    await input.fill(label)
    await expect(root.getByRole("option", { name: label, exact: true })).toBeVisible()
    await input.press("Escape")
  }
})

test("advanced Library controls retain the production baseline at each breakpoint", async ({
  page
}) => {
  await page.goto(
    "/bibliotek?avancerat=1&keywords_aux="
      + "texttype%3Anovellsamling%3Bnovell,texttype%3Areseskildring",
    { waitUntil: "networkidle" }
  )
  await waitForHydration(page)

  const isNarrow = page.viewportSize()!.width <= 767
  const aboutAuthors = page.locator("[data-library-about-authors] .multiselect")
  await expect(aboutAuthors).toHaveCSS("height", "32px")
  await expect(aboutAuthors.locator(".multiselect__placeholder")).toHaveCSS(
    "color",
    "rgb(153, 153, 153)"
  )
  await expect(page.locator(
    "[data-library-narrowing] .search-multiselect__input-row"
  )).toHaveCSS("padding-top", isNarrow ? "5px" : "4px")
  await expect(page.locator(
    "[data-library-narrowing] .search-multiselect__input-row"
  )).toHaveCSS("padding-bottom", isNarrow ? "5px" : "6px")
})

test("advanced disclosure and controls use push history and restore from the URL", async ({
  page,
  request
}, testInfo) => {
  await page.goto("/bibliotek?keep=ja&sida=4", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await resetRequests(request)

  const advanced = page.locator("[data-library-advanced]")
  await expect(advanced).toBeEnabled()
  await expect(advanced).toHaveAttribute("aria-expanded", "false")
  await advanced.click()
  await expect.poll(() => new URL(page.url()).searchParams.get("avancerat")).toBe("")
  await expect(advanced).toHaveAttribute("aria-expanded", "true")
  await expect(page.locator("[data-library-advanced-panel]")).toBeVisible()
  expect(await relevanceQueries(request)).toEqual([])

  const gender = page.locator("[data-library-gender]")
  await expect(gender).toHaveAccessibleName(/Författarkön/)
  await selectGender(page, "female")
  await expect.poll(() => new URL(page.url()).searchParams.get("kön")).toBe("female")
  expect(new URL(page.url()).searchParams.has("sida")).toBe(false)
  expect(new URL(page.url()).searchParams.get("keep")).toBe("ja")
  await expect.poll(async () => (await relevanceQueries(request)).length).toBe(1)
  expect((await relevanceQueries(request)).at(-1)?.body.filters)
    .toEqual(libraryFilters({ gender: "female" }))

  await page.goBack()
  await expect.poll(() => new URL(page.url()).searchParams.has("kön")).toBe(false)
  await expect(gender).toHaveAttribute("value", "")
  await expect(advanced).toHaveAttribute("aria-expanded", "true")

  await page.goBack()
  await expect.poll(() => new URL(page.url()).searchParams.has("avancerat")).toBe(false)
  await expect(advanced).toHaveAttribute("aria-expanded", "false")

  await page.goForward()
  await page.goForward()
  await expect.poll(() => new URL(page.url()).searchParams.get("kön")).toBe("female")
  await expect(gender).toHaveAttribute("value", "female")
  await page.reload({ waitUntil: "networkidle" })
  await expect(page.locator("[data-library-gender]")).toHaveAttribute("value", "female")

  if (testInfo.project.name === "mobile-chromium") {
    for (const control of [
      page.getByRole("combobox", { name: "Utgivningsformat", exact: true }),
      page.getByRole("combobox", { name: "Språk …", exact: true })
    ]) {
      await expect(control).toHaveCount(1)
      await control.focus()
      await expect(control).toBeFocused()
    }
    await expect(page.getByLabel("Från tryckår reglage")).toBeVisible()
    await expect(page.getByLabel("Till tryckår reglage")).toBeVisible()
  }
})

test("shared gender listbox keeps geometry and keyboard focus without a custom outline", async ({
  page
}) => {
  await page.goto("/bibliotek?avancerat=1", { waitUntil: "networkidle" })
  await waitForHydration(page)

  const gender = page.locator("[data-library-gender]")
  const visual = page.locator("[data-library-gender-visual]")
  const layoutBox = (locator: Locator) => locator.evaluate(element => {
    const box = element.getBoundingClientRect()
    return {
      height: box.height,
      left: box.left + window.scrollX,
      top: box.top + window.scrollY,
      width: box.width
    }
  })
  const initialGenderBox = await layoutBox(gender)
  const initialVisualBox = await layoutBox(visual)
  const focusTreatment = () => visual.evaluate(element => {
    const style = getComputedStyle(element)
    return {
      boxShadow: style.boxShadow,
      outlineColor: style.outlineColor,
      outlineOffset: style.outlineOffset,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth
    }
  })

  await page.locator("[data-library-advanced]").focus()
  await page.keyboard.press("Tab")
  await expect(gender).toBeFocused()
  expect(await focusTreatment()).toMatchObject({ boxShadow: "none", outlineStyle: "none" })
  expect(await layoutBox(gender)).toEqual(initialGenderBox)
  expect(await layoutBox(visual)).toEqual(initialVisualBox)

  await page.getByRole("heading", { name: "Botanisera i biblioteket" }).click()
  await gender.click()
  await expect(page.locator(".library-gender-options")).toBeFocused()
  expect(await focusTreatment()).toMatchObject({
    boxShadow: "none",
    outlineStyle: "none"
  })
  expect(await layoutBox(gender)).toEqual(initialGenderBox)
  expect(await layoutBox(visual)).toEqual(initialVisualBox)

  await page.keyboard.press("Escape")
  await expect(gender).toBeFocused()
  expect(await focusTreatment()).toMatchObject({ boxShadow: "none", outlineStyle: "none" })
  expect(await layoutBox(gender)).toEqual(initialGenderBox)
  expect(await layoutBox(visual)).toEqual(initialVisualBox)
})

test("multi facets and chronology compose exact safe predicates and commit once per change", async ({
  page,
  request
}) => {
  await page.goto("/bibliotek?avancerat=1&keep&keep=ja&sida=3", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await resetRequests(request)

  await chooseMultiOptions(page, page.locator("[data-library-media]"), ["Etext", "Epub"])
  await expect.poll(() => new URL(page.url()).searchParams.get("mediatypes"))
    .toBe("mediatype:etext,has_epub:true")

  await chooseMultiOptions(page, page.locator("[data-library-languages]"), ["Svenska", "Ej korrekturläst"])
  await expect.poll(() => new URL(page.url()).searchParams.get("languages"))
    .toBe("language:swe,proofread:false")

  const ranges = page.locator("[data-library-chronology-range] input[type=range]")
  await ranges.nth(0).evaluate((input: HTMLInputElement) => {
    input.value = "1900"
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1900,2026")
  await expect.poll(async () => (await relevanceQueries(request)).length).toBe(5)
  await ranges.nth(1).evaluate((input: HTMLInputElement) => {
    input.value = "1910"
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1900,1910")
  const params = new URL(page.url()).searchParams
  expect(params.getAll("keep")).toEqual(["", "ja"])
  expect(params.has("sida")).toBe(false)

  await expect.poll(async () => (await relevanceQueries(request)).length).toBe(6)
  expect((await relevanceQueries(request)).at(-1)?.body.filters).toEqual(libraryFilters({
    media: ["mediatype:etext", "has_epub:true"],
    languages: ["language:swe", "proofread:false"], year_from: 1900, year_to: 1910
  }))

  await ranges.nth(0).evaluate((input: HTMLInputElement) => {
    input.value = "1950"
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
  await expect(page.getByLabel("Från tryckår", { exact: true })).toHaveValue("1910")
  await expect(page.getByLabel("Till tryckår", { exact: true })).toHaveValue("1910")
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1910,1910")

  await page.getByLabel("Från tryckår", { exact: true }).fill("1920")
  await page.getByLabel("Från tryckår", { exact: true }).blur()
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1910,1910")

  await page.locator("[data-library-reset]").click()
  await expect.poll(() => new URL(page.url()).searchParams.has("intervall")).toBe(false)
  const resetParams = new URL(page.url()).searchParams
  expect(resetParams.has("mediatypes")).toBe(false)
  expect(resetParams.has("languages")).toBe(false)
  expect(resetParams.has("kön")).toBe(false)
  expect(resetParams.getAll("keep")).toEqual(["", "ja"])
  expect(resetParams.get("avancerat")).toBe("1")
  await expect(page.locator("[data-library-media] .select2-selection__choice")).toHaveCount(0)
  await expect(page.locator("[data-library-languages] .select2-selection__choice")).toHaveCount(0)
  await expect(page.getByLabel("Från tryckår", { exact: true })).toHaveValue("1800")
  await expect(page.getByLabel("Till tryckår", { exact: true })).toHaveValue("2026")
})

test("chronology track clicks move the nearest handle and collapsed ranges expand directionally", async ({
  page
}) => {
  await page.goto("/bibliotek?avancerat=1&intervall=1900,2000", { waitUntil: "networkidle" })
  await waitForHydration(page)
  const track = page.locator("[data-library-chronology-range] .rzslider")
  const from = page.getByLabel("Från tryckår", { exact: true })
  const to = page.getByLabel("Till tryckår", { exact: true })
  const installPushCounter = () => page.evaluate(() => {
    const state = window as typeof window & { __chronologyPushes?: number }
    const original = history.pushState.bind(history)
    state.__chronologyPushes = 0
    history.pushState = (...args) => {
      state.__chronologyPushes! += 1
      return original(...args)
    }
  })
  await installPushCounter()
  const clickYear = async (year: number) => {
    await track.scrollIntoViewIfNeeded()
    const box = await track.boundingBox()
    expect(box).not.toBeNull()
    const x = box!.x + 10 + (box!.width - 20) * (year - 1800) / (2026 - 1800)
    await page.mouse.click(x, box!.y + box!.height / 2)
    await expect.poll(() => page.evaluate(
      () => (window as typeof window & { __chronologyPushes?: number }).__chronologyPushes
    )).toBeGreaterThan(0)
  }

  await clickYear(1880)
  await expect(from).toHaveValue("1880")
  await expect(to).toHaveValue("2000")
  expect(await page.evaluate(
    () => (window as typeof window & { __chronologyPushes?: number }).__chronologyPushes
  )).toBe(1)

  await page.goto("/bibliotek?avancerat=1&intervall=1900,2000", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await installPushCounter()
  await clickYear(2010)
  await expect(from).toHaveValue("1900")
  await expect(to).toHaveValue("2010")
  expect(await page.evaluate(
    () => (window as typeof window & { __chronologyPushes?: number }).__chronologyPushes
  )).toBe(1)

  await page.goto("/bibliotek?avancerat=1&intervall=1900,2000", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await installPushCounter()
  await clickYear(1950)
  await expect(from).toHaveValue("1900")
  await expect(to).toHaveValue("1950")
  expect(await page.evaluate(
    () => (window as typeof window & { __chronologyPushes?: number }).__chronologyPushes
  )).toBe(1)

  await page.goto("/bibliotek?avancerat=1&intervall=1900,1900", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await installPushCounter()
  await clickYear(1880)
  await expect(from).toHaveValue("1880")
  await expect(to).toHaveValue("1900")
  expect(await page.evaluate(
    () => (window as typeof window & { __chronologyPushes?: number }).__chronologyPushes
  )).toBe(1)
})

test("chronology thumb clicks focus the chosen slider for native keyboard input", async ({
  page
}) => {
  await page.goto("/bibliotek?avancerat=1&intervall=1900,2000", { waitUntil: "networkidle" })
  await waitForHydration(page)
  const track = page.locator("[data-library-chronology-range] .rzslider")
  await track.scrollIntoViewIfNeeded()
  const box = await track.boundingBox()
  expect(box).not.toBeNull()
  const upperThumbX = box!.x + 10 + (box!.width - 20) * (2000 - 1800) / (2026 - 1800)
  await page.mouse.click(upperThumbX, box!.y + box!.height / 2)

  const upperSlider = page.getByRole("slider", { name: "Till tryckår reglage" })
  await expect(upperSlider).toBeFocused()
  await page.keyboard.press("ArrowLeft")
  await expect(page.getByLabel("Till tryckår", { exact: true })).toHaveValue("1999")
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1900,1999")
})

test("a delayed advanced request cannot replace a newer route-owned result", async ({
  page,
  request
}) => {
  await request.put(`${fixture}/_library_v2/delays`, { data: {
    operation: "search",
    body: { mode: "all", filters: libraryFilters({ gender: "female" }), sort: "relevance", reverse: false, page: 1 },
    delay: 900
  } })
  await page.goto("/bibliotek?avancerat=1", { waitUntil: "networkidle" })

  await selectGender(page, "female")
  await expect.poll(() => new URL(page.url()).searchParams.get("kön")).toBe("female")
  await page.locator("[data-library-filter]").fill("Senaste")
  await page.locator("[data-library-filter]").press("Enter")
  await expect(page.getByRole("link", { name: "Senaste träffen" })).toBeVisible()
  await page.waitForTimeout(800)
  await expect(page.getByRole("link", { name: "Senaste träffen" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Röda rummet" })).toHaveCount(0)
})

test("advanced facets retain a filter still waiting in the debounce window", async ({
  page,
  request
}) => {
  await page.goto("/bibliotek?avancerat=1&keep=ja", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await resetRequests(request)

  await page.locator("[data-library-filter]").fill("Senaste")
  await selectGender(page, "female")

  await expect.poll(() => {
    const params = new URL(page.url()).searchParams
    return {
      filter: params.get("filter"),
      gender: params.get("kön"),
      keep: params.get("keep")
    }
  }).toEqual({ filter: "Senaste", gender: "female", keep: "ja" })
  await expect.poll(async () => (await relevanceQueries(request)).length).toBe(1)
  expect((await relevanceQueries(request)).at(-1)?.body.filters).toEqual(libraryFilters({
    query: "Senaste",
    gender: "female"
  }))
})

test("overlapping advanced facet commits compose from the live controls", async ({
  page,
  request
}) => {
  await page.goto("/bibliotek?avancerat=1&keep=ja", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await resetRequests(request)

  await page.locator("[data-library-gender]").click()
  await page.evaluate(() => {
    const female = [...document.querySelectorAll<HTMLElement>('.library-gender-options [role="option"]')]
      .find(option => option.textContent === "Kvinnliga författare")!
    female.click()
    const from = document.querySelector<HTMLInputElement>(
      "[data-library-chronology-range] input[type=range]"
    )!
    from.value = "1900"
    from.dispatchEvent(new Event("input", { bubbles: true }))
    from.dispatchEvent(new Event("change", { bubbles: true }))
  })

  await expect.poll(() => {
    const params = new URL(page.url()).searchParams
    return {
      gender: params.get("kön"),
      interval: params.get("intervall"),
      keep: params.get("keep")
    }
  }).toEqual({ gender: "female", interval: "1900,2026", keep: "ja" })
  await expect.poll(async () => (await relevanceQueries(request)).at(-1)?.body.filters)
    .toEqual(libraryFilters({ gender: "female", year_from: 1900, year_to: 2026 }))
})

test("unavailable option sections retain their routed advanced values", async ({
  page,
  request
}) => {
  await request.put(`${fixture}/_library_v2/failures`, {
    data: { operation: "options", section: "chronology" }
  })
  await request.put(`${fixture}/_library_v2/failures`, {
    data: { operation: "options", section: "about_authors" }
  })
  await page.goto(
    "/bibliotek?avancerat=1&intervall=1900,1910&about_authors=LagerlofS&keep=ja",
    { waitUntil: "networkidle" }
  )
  await waitForHydration(page)

  await selectGender(page, "female")
  await expect.poll(() => {
    const params = new URL(page.url()).searchParams
    return {
      aboutAuthors: params.get("about_authors"),
      gender: params.get("kön"),
      interval: params.get("intervall"),
      keep: params.get("keep")
    }
  }).toEqual({
    aboutAuthors: "LagerlofS",
    gender: "female",
    interval: "1900,1910",
    keep: "ja"
  })
})

for (const { label, draft } of [
  { label: "a cleared", draft: "" },
  { label: "an invalid", draft: "inte ett år" }
]) {
  test(`${label} chronology draft removes the stale committed range through another facet`, async ({
    page,
    request
  }) => {
    await page.goto("/bibliotek?avancerat=1&intervall=1900,1910&keep=ja", {
      waitUntil: "networkidle"
    })
    await waitForHydration(page)
    await resetRequests(request)

    await page.locator("[data-library-gender]").click()
    await page.evaluate(value => {
      const from = document.querySelector<HTMLInputElement>("[aria-label='Från tryckår']")!
      from.value = value
      from.dispatchEvent(new Event("input", { bubbles: true }))
      const female = [...document.querySelectorAll<HTMLElement>('.library-gender-options [role="option"]')]
        .find(option => option.textContent === "Kvinnliga författare")!
      female.click()
    }, draft)

    await expect.poll(() => {
      const params = new URL(page.url()).searchParams
      return {
        gender: params.get("kön"),
        interval: params.get("intervall"),
        keep: params.get("keep")
      }
    }).toEqual({ gender: "female", interval: null, keep: "ja" })
    await expect.poll(async () => (await relevanceQueries(request)).at(-1)?.body.filters)
      .toEqual(libraryFilters({ gender: "female" }))
  })
}

test("chronology text inputs preserve empty and partial drafts until commit", async ({
  page
}) => {
  await page.goto("/bibliotek?avancerat=1&intervall=1900,1910", {
    waitUntil: "networkidle"
  })
  await waitForHydration(page)

  const from = page.getByLabel("Från tryckår", { exact: true })
  await from.fill("")
  await expect(from).toHaveValue("")
  await from.pressSequentially("19")
  await expect(from).toHaveValue("19")
  expect(new URL(page.url()).searchParams.get("intervall")).toBe("1900,1910")

  await from.blur()
  await expect(from).toHaveValue("1900")
  expect(new URL(page.url()).searchParams.get("intervall")).toBe("1900,1910")
})

test("chronology drafts reset to the route range through Back and Forward", async ({ page }) => {
  await page.goto("/bibliotek?avancerat=1&intervall=1800,1900", {
    waitUntil: "networkidle"
  })
  await waitForHydration(page)

  const from = page.getByLabel("Från tryckår", { exact: true })
  await from.fill("1850")
  await from.dispatchEvent("change")
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1850,1900")

  await from.fill("1860")
  await expect(from).toHaveValue("1860")
  await page.goBack()
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1800,1900")
  await expect(from).toHaveValue("1800")

  await page.goForward()
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1850,1900")
  await expect(from).toHaveValue("1850")
})

test("an unrelated same-destination route change resets a newer draft while a commit waits", async ({
  page
}) => {
  await page.goto("/bibliotek?avancerat=1&intervall=1800,1900", {
    waitUntil: "networkidle"
  })
  await waitForHydration(page)
  await page.evaluate(() => {
    const scope = window as typeof window & {
      __releaseLibraryChronologyPush?: () => void
      __libraryChronologyPushSettled?: boolean
      useNuxtApp?: () => {
        $router: { push: (target: unknown) => Promise<unknown> }
      }
    }
    const router = scope.useNuxtApp?.().$router
    if (!router) throw new Error("Nuxt router is unavailable")
    const push = router.push.bind(router)
    scope.__libraryChronologyPushSettled = false
    router.push = async target => {
      router.push = push
      await new Promise<void>(resolve => {
        scope.__releaseLibraryChronologyPush = resolve
      })
      const result = await push(target)
      scope.__libraryChronologyPushSettled = true
      return result
    }
  })

  const from = page.getByLabel("Från tryckår", { exact: true })
  await from.fill("1850")
  await from.dispatchEvent("change")
  await from.fill("1860")
  await expect(from).toHaveValue("1860")

  await page.evaluate(async () => {
    const scope = window as typeof window & {
      useNuxtApp?: () => {
        $router: { replace: (target: unknown) => Promise<unknown> }
      }
    }
    const router = scope.useNuxtApp?.().$router
    if (!router) throw new Error("Nuxt router is unavailable")
    await router.replace("/bibliotek?avancerat=1&intervall=1850,1900")
  })
  try {
    await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
      .toBe("1850,1900")
    await expect(from).toHaveValue("1850")
  } finally {
    await page.evaluate(() => (
      window as typeof window & { __releaseLibraryChronologyPush?: () => void }
    ).__releaseLibraryChronologyPush?.())
    await expect.poll(() => page.evaluate(() => Boolean((
      window as typeof window & { __libraryChronologyPushSettled?: boolean }
    ).__libraryChronologyPushSettled))).toBe(true)
  }
})

test("a completed chronology navigation does not overwrite a newer draft", async ({ page }) => {
  await page.goto("/bibliotek?avancerat=1&intervall=1800,1900", {
    waitUntil: "networkidle"
  })
  await waitForHydration(page)
  await page.evaluate(() => {
    const scope = window as typeof window & {
      __libraryChronologyPushPending?: boolean
      __releaseLibraryChronologyPush?: () => void
      useNuxtApp?: () => {
        $router: { push: (target: unknown) => Promise<unknown> }
      }
    }
    const router = scope.useNuxtApp?.().$router
    if (!router) throw new Error("Nuxt router is unavailable")
    const push = router.push.bind(router)
    router.push = async target => {
      router.push = push
      scope.__libraryChronologyPushPending = true
      await new Promise<void>(resolve => {
        scope.__releaseLibraryChronologyPush = resolve
      })
      return push(target)
    }
  })

  const from = page.getByLabel("Från tryckår", { exact: true })
  const to = page.getByLabel("Till tryckår", { exact: true })
  await from.fill("1850")
  await from.dispatchEvent("change")
  await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & {
    __libraryChronologyPushPending?: boolean
  }).__libraryChronologyPushPending))).toBe(true)

  await page.evaluate(() => {
    const fromInput = document.querySelector<HTMLInputElement>("[aria-label='Från tryckår']")!
    fromInput.value = "1860"
    fromInput.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await expect(from).toHaveValue("1860")
  await page.evaluate(() => {
    const toInput = document.querySelector<HTMLInputElement>("[aria-label='Till tryckår']")!
    toInput.value = "1890"
    toInput.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await expect(to).toHaveValue("1890")
  await page.evaluate(() => (
    window as typeof window & { __releaseLibraryChronologyPush?: () => void }
  ).__releaseLibraryChronologyPush?.())
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1850,1900")
  await expect(from).toHaveValue("1860")
  await expect(to).toHaveValue("1890")

  await to.dispatchEvent("change")
  await expect.poll(() => new URL(page.url()).searchParams.get("intervall"))
    .toBe("1860,1890")
})

test("category, publisher, about-author, and narrowing collections restore through history", async ({
  page,
  request
}) => {
  await page.goto("/bibliotek?avancerat=1&sida=4", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await resetRequests(request)

  await chooseMultiOptions(page, page.locator("[data-library-keywords]"), [
    "Romaner", "Svenska Akademien"
  ])
  await expect.poll(() => new URL(page.url()).searchParams.get("keywords"))
    .toBe("texttype:roman,provenance.library:SA")
  expect(new URL(page.url()).searchParams.has("sida")).toBe(false)

  await chooseMultiOptions(page, page.locator("[data-library-about-authors]"), ["Selma Lagerlöf"])
  await expect.poll(() => new URL(page.url()).searchParams.get("about_authors"))
    .toBe("LagerlofS")

  const narrowing = page.locator("[data-library-narrowing]")
  await narrowing.evaluate(element => {
    const trigger = element.querySelector(".multiselect")!
    window.scrollBy(0, trigger.getBoundingClientRect().top - window.innerHeight * 0.75)
  })
  await narrowing.click()
  const brev = narrowing.getByText("Brev", { exact: true })
  await expect.poll(() => brev.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const target = document.elementFromPoint(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2
    )
    return target === element || element.contains(target)
  })).toBe(true)
  await brev.click()
  await narrowing.getByText("Humoristiska verk", { exact: true }).click()
  await page.keyboard.press("Escape")
  await expect.poll(() => new URL(page.url()).searchParams.get("keywords_aux"))
    .toBe("texttype:brev;brevsamling,keyword:Humor")
  await expect.poll(async () => (await relevanceQueries(request)).length).toBe(5)
  expect((await relevanceQueries(request)).at(-1)?.body.filters).toEqual(libraryFilters({
    categories: ["texttype:roman", "provenance.library:SA"],
    narrowing_categories: ["texttype:brev;brevsamling", "keyword:Humor"],
    about_author_ids: ["LagerlofS"]
  }))

  await page.goBack()
  await page.goBack()
  await expect(page.locator("[data-library-narrowing] .select2-selection__choice")).toHaveCount(0)
  await page.goForward()
  await page.goForward()
  await expect(page.locator("[data-library-narrowing] .select2-selection__choice").nth(0))
    .toContainText("Brev")
  await expect(page.locator("[data-library-narrowing] .select2-selection__choice").nth(1))
    .toContainText("Humoristiska verk")
  await page.reload({ waitUntil: "networkidle" })
  await expect(page.locator("[data-library-about-authors] .select2-selection__choice"))
    .toContainText("Selma Lagerlöf")
})

test("repeated advanced filters hydrate in order and canonicalize on the next history entry", async ({
  page,
  request
}) => {
  await page.goto(
    "/bibliotek?avancerat=1" +
    "&keywords=texttype%3Aroman" +
    "&keywords=provenance.library%3ASA%2Ckeyword%3AHumor" +
    "&keywords=" +
    "&keywords_aux=keyword%3AHumor" +
    "&keywords_aux=texttype%3Abrev%3Bbrevsamling" +
    "&about_authors=LagerlofS&about_authors" +
    "&mediatypes=mediatype%3Aetext&mediatypes=has_epub%3Atrue" +
    "&languages=language%3Aswe%2Cproofread%3Afalse&languages",
    { waitUntil: "networkidle" }
  )
  await waitForHydration(page)

  const keywords = page.locator("[data-library-keywords] .select2-selection__choice")
  const narrowing = page.locator("[data-library-narrowing] .select2-selection__choice")
  await expect(keywords).toHaveCount(3)
  await expect(keywords.nth(0)).toContainText("Romaner")
  await expect(keywords.nth(1)).toContainText("Svenska Akademien")
  await expect(keywords.nth(2)).toContainText("Humoristiska verk")
  await expect(narrowing).toHaveCount(1)
  await expect(narrowing).toContainText("Brev")
  await expect.poll(async () => (await relevanceQueries(request)).at(-1)?.body.filters)
    .toEqual(libraryFilters({
      categories: ["texttype:roman", "provenance.library:SA", "keyword:Humor"],
      narrowing_categories: ["texttype:brev;brevsamling"],
      about_author_ids: ["LagerlofS"],
      media: ["mediatype:etext", "has_epub:true"],
      languages: ["language:swe", "proofread:false"]
    }))

  await resetRequests(request)
  await selectGender(page, "female")
  await expect.poll(() => {
    const query = new URL(page.url()).searchParams
    return {
      keywords: query.getAll("keywords"),
      narrowing: query.getAll("keywords_aux"),
      aboutAuthors: query.getAll("about_authors"),
      media: query.getAll("mediatypes"),
      languages: query.getAll("languages")
    }
  }).toEqual({
    keywords: ["texttype:roman,provenance.library:SA,keyword:Humor"],
    narrowing: ["texttype:brev;brevsamling"],
    aboutAuthors: ["LagerlofS"],
    media: ["mediatype:etext,has_epub:true"],
    languages: ["language:swe,proofread:false"]
  })
  await expect.poll(async () => (await relevanceQueries(request)).at(-1)?.body.filters.gender)
    .toBe("female")

  await page.goBack()
  await expect.poll(() => new URL(page.url()).searchParams.getAll("keywords")).toEqual([
    "texttype:roman", "provenance.library:SA,keyword:Humor", ""
  ])
  await expect(page.locator("[data-library-gender]")).toHaveAttribute("value", "")
  await expect(keywords).toHaveCount(3)
  await page.goForward()
  await expect.poll(() => new URL(page.url()).searchParams.getAll("keywords")).toEqual([
    "texttype:roman,provenance.library:SA,keyword:Humor"
  ])
  await expect(page.locator("[data-library-gender]")).toHaveAttribute("value", "female")
  await expect(narrowing).toContainText("Brev")
})

test("selecting a primary category atomically removes the same narrowing category", async ({
  page,
  request
}) => {
  await page.goto("/bibliotek?avancerat=1", { waitUntil: "networkidle" })
  await waitForHydration(page)

  const keywords = page.locator("[data-library-keywords]")
  const narrowing = page.locator("[data-library-narrowing]")
  await chooseMultiOptions(page, narrowing, ["Brev"])
  await expect.poll(() => new URL(page.url()).searchParams.get("keywords_aux"))
    .toBe("texttype:brev;brevsamling")
  await expect.poll(async () => (await relevanceQueries(request)).at(-1)?.body.filters)
    .toEqual(libraryFilters({ narrowing_categories: ["texttype:brev;brevsamling"] }))

  await resetRequests(request)
  await chooseMultiOptions(page, keywords, ["Brev"])
  await expect(keywords.locator(".select2-selection__choice")).toContainText("Brev")
  await expect(narrowing.locator(".select2-selection__choice")).toHaveCount(0)
  await expect.poll(() => {
    const query = new URL(page.url()).searchParams
    return { keywords: query.get("keywords"), narrowing: query.get("keywords_aux") }
  }).toEqual({ keywords: "texttype:brev;brevsamling", narrowing: null })
  await expect.poll(async () => (await relevanceQueries(request)).at(-1)?.body.filters)
    .toEqual(libraryFilters({ categories: ["texttype:brev;brevsamling"] }))
  expect((await relevanceQueries(request)).every(entry => (
    entry.body.filters.categories.includes("texttype:brev;brevsamling")
    && !entry.body.filters.narrowing_categories.includes("texttype:brev;brevsamling")
  ))).toBe(true)

  await page.goBack()
  await expect.poll(() => new URL(page.url()).searchParams.get("keywords_aux"))
    .toBe("texttype:brev;brevsamling")
  await expect(keywords.locator(".select2-selection__choice")).toHaveCount(0)
  await expect(narrowing.locator(".select2-selection__choice")).toContainText("Brev")

  await page.goForward()
  await expect.poll(() => new URL(page.url()).searchParams.has("keywords_aux")).toBe(false)
  await expect(keywords.locator(".select2-selection__choice")).toContainText("Brev")
  await expect(narrowing.locator(".select2-selection__choice")).toHaveCount(0)
  await page.reload({ waitUntil: "networkidle" })
  await expect(keywords.locator(".select2-selection__choice")).toContainText("Brev")
  await expect(narrowing.locator(".select2-selection__choice")).toHaveCount(0)

  await page.goto(
    "/bibliotek?avancerat=1" +
    "&keywords=texttype%3Abrev%3Bbrevsamling" +
    "&keywords_aux=texttype%3Abrev%3Bbrevsamling",
    { waitUntil: "networkidle" }
  )
  await waitForHydration(page)
  await expect(keywords.locator(".select2-selection__choice")).toContainText("Brev")
  await expect(narrowing.locator(".select2-selection__choice")).toHaveCount(0)
  await resetRequests(request)
  await page.locator("[data-library-reset]").click()
  await expect.poll(() => {
    const query = new URL(page.url()).searchParams
    return { keywords: query.has("keywords"), narrowing: query.has("keywords_aux") }
  }).toEqual({ keywords: false, narrowing: false })
  await expect(keywords.locator(".select2-selection__choice")).toHaveCount(0)
  await expect(narrowing.locator(".select2-selection__choice")).toHaveCount(0)
  await expect.poll(async () => (await relevanceQueries(request)).at(-1)?.body.filters)
    .toEqual(libraryFilters())
})

test("source-material selection remains operable at the project viewport", async ({ page }) => {
  await page.goto("/bibliotek?avancerat=1&nedladdning=1", { waitUntil: "networkidle" })
  await waitForHydration(page)

  const checkboxes = page.locator("[data-library-source-checkbox]")
  await expect(checkboxes).toHaveCount(3)
  await checkboxes.first().check()
  await expect(page.locator("[data-library-selected-work]")).toHaveCount(1)
  await page.locator("[data-library-format-button]").click()
  await expect(page.locator("[data-library-format-popover]")).toBeVisible()
  await expect(page.locator('[data-library-source-format="etext:txt"]')).toBeEnabled()
})

test("the nonmodal format chooser suppresses the shared history shortcut", async ({ page }) => {
  const path = "/bibliotek?avancerat=1&nedladdning=1&keep=first&keep=second"
  await page.goto(path, { waitUntil: "networkidle" })
  await waitForHydration(page)
  await page.locator("[data-library-source-checkbox]").first().check({ force: true })
  await page.locator("[data-library-format-button]").click({ force: true })

  const chooser = page.getByRole("dialog", { name: "Välj format" })
  await expect(chooser).toBeVisible()
  await expect(chooser).not.toHaveAttribute("aria-modal", "true")
  const historyLength = await page.evaluate(() => window.history.length)
  await page.keyboard.press("h")
  await page.waitForTimeout(100)
  await expect(page).toHaveURL(path)
  await expect(chooser).toBeVisible()
  expect(await page.evaluate(() => window.history.length)).toBe(historyLength)
})

test("download sidebar scrolling does not clip the body-level format popover", async ({ page }) => {
  await page.goto("/bibliotek?avancerat=1&nedladdning=1", { waitUntil: "networkidle" })
  await waitForHydration(page)

  const sidebar = page.locator(".dl")
  await expect(sidebar).toHaveCSS("overflow-y", "auto")
  await page.locator("[data-library-source-checkbox]").first().check({ force: true })

  const button = page.locator("[data-library-format-button]")
  await button.focus()
  await page.keyboard.press("Enter")
  const popover = page.locator("body > [data-library-format-popover]")
  await expect(popover).toBeVisible()

  const [buttonBox, popoverBox] = await Promise.all([
    button.boundingBox(),
    popover.boundingBox()
  ])
  expect(buttonBox).not.toBeNull()
  expect(popoverBox).not.toBeNull()
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  expect(popoverBox!.x).toBeGreaterThanOrEqual(8)
  expect(popoverBox!.x + popoverBox!.width).toBeLessThanOrEqual(viewport.width - 8)
  expect(popoverBox!.y + popoverBox!.height).toBeLessThanOrEqual(buttonBox!.y)
  await expect(popover).toHaveCSS("overflow-y", "visible")
  await expect(popover.locator(".arrow")).toHaveCount(1)
  await expect(button).toHaveAttribute("aria-haspopup", "dialog")
  await expect(button).toHaveAttribute("aria-controls", "library-format-popover")
  await expect(button).toHaveAttribute("aria-expanded", "true")
  await expect(popover).toHaveRole("dialog", { name: "Välj format" })
  await expect(page.locator("[data-library-source-format]:not(:disabled)").first()).toBeFocused()

  await page.keyboard.press("Escape")
  await expect(popover).toHaveCount(0)
  await expect(button).toHaveAttribute("aria-expanded", "false")
  await expect(button).toBeFocused()
})

test("leaving source mode removes the workspace's exact global listeners", async ({ page }) => {
  await page.addInitScript(() => {
    type ListenerRegistration = {
      target: "document" | "window"
      type: string
      capture: boolean
      listener: EventListenerOrEventListenerObject
      listenerId: number
      active: boolean
    }
    const registrations: ListenerRegistration[] = []
    const listenerIds = new WeakMap<object, number>()
    let nextListenerId = 1
    const capture = (
      options?: boolean | AddEventListenerOptions | EventListenerOptions
    ) => typeof options === "boolean" ? options : Boolean(options?.capture)
    const listenerId = (listener: EventListenerOrEventListenerObject) => {
      const current = listenerIds.get(listener)
      if (current) return current
      const id = nextListenerId++
      listenerIds.set(listener, id)
      return id
    }
    const targetName = (target: EventTarget) => target === window
      ? "window" as const
      : target === document
        ? "document" as const
        : null
    const originalAdd = EventTarget.prototype.addEventListener
    const originalRemove = EventTarget.prototype.removeEventListener

    EventTarget.prototype.addEventListener = function (type, listener, options) {
      const target = targetName(this)
      if (target && listener) {
        const useCapture = capture(options)
        const duplicate = registrations.some(item =>
          item.active
          && item.target === target
          && item.type === type
          && item.capture === useCapture
          && item.listener === listener
        )
        if (!duplicate) {
          registrations.push({
            target,
            type,
            capture: useCapture,
            listener,
            listenerId: listenerId(listener),
            active: true
          })
        }
      }
      originalAdd.call(this, type, listener, options)
    }
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      const target = targetName(this)
      if (target && listener) {
        const useCapture = capture(options)
        const registration = registrations.find(item =>
          item.active
          && item.target === target
          && item.type === type
          && item.capture === useCapture
          && item.listener === listener
        )
        if (registration) registration.active = false
      }
      originalRemove.call(this, type, listener, options)
    }

    Object.defineProperty(window, "__libraryListenerLedger", {
      value: {
        active: () => registrations
          .filter(item => item.active)
          .map(({ target, type, capture: useCapture, listenerId: id }) => ({
            target,
            type,
            capture: useCapture,
            listenerId: id
          }))
      }
    })
  })
  await page.goto("/bibliotek?avancerat=1&nedladdning=1", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await page.locator("[data-library-source-checkbox]").first().check({ force: true })
  await page.locator("[data-library-format-button]").click()

  const popover = page.locator("body > [data-library-format-popover]")
  await expect(popover).toBeVisible()
  type ListenerEntry = {
    target: "document" | "window"
    type: string
    capture: boolean
    listenerId: number
  }
  const activeListeners = () => page.evaluate(() => (
    window as typeof window & {
      __libraryListenerLedger: { active: () => ListenerEntry[] }
    }
  ).__libraryListenerLedger.active())
  const before = await activeListeners()
  const resize = before.filter(item => item.target === "window" && item.type === "resize")
  const captureScroll = before.filter(item =>
    item.target === "window" && item.type === "scroll" && item.capture
  )
  const positionListener = resize.find(item =>
    captureScroll.some(scroll => scroll.listenerId === item.listenerId)
  )
  expect(positionListener).toBeDefined()
  const workspaceScroll = captureScroll.find(item =>
    item.listenerId === positionListener?.listenerId
  )
  expect(workspaceScroll).toBeDefined()

  await page.locator("[data-library-download-mode]").click()
  await expect(page).not.toHaveURL(/(?:\?|&)nedladdning=1(?:&|$)/u)
  await expect(popover).toHaveCount(0)

  const after = await activeListeners()
  const afterIds = new Set(after.map(item =>
    `${item.target}:${item.type}:${item.capture}:${item.listenerId}`
  ))
  const removed = before.filter(item => !afterIds.has(
    `${item.target}:${item.type}:${item.capture}:${item.listenerId}`
  ))
  const removedWorkspaceListeners = removed.filter(item =>
    (item.target === "document" && item.type === "keydown" && !item.capture)
    || (item.target === "window" && item.type === "resize" && !item.capture)
    || (item.target === "window" && item.type === "scroll" && item.capture)
  )
  expect(removedWorkspaceListeners.map(item =>
    `${item.target}:${item.type}:${item.capture}`
  ).sort()).toEqual([
    "document:keydown:false",
    "window:resize:false",
    "window:scroll:true"
  ])
  const removedResize = removedWorkspaceListeners.find(item => item.type === "resize")
  const removedScroll = removedWorkspaceListeners.find(item => item.type === "scroll")
  expect(removedResize?.listenerId).toBe(positionListener?.listenerId)
  expect(removedScroll?.listenerId).toBe(positionListener?.listenerId)
})

test("sticky download format chooser keeps controls reachable without clipping its arrow", async ({
  page
}) => {
  const viewportSize = page.viewportSize()
  expect(viewportSize).not.toBeNull()
  await page.setViewportSize({ width: viewportSize!.width, height: 240 })
  await page.goto("/bibliotek?avancerat=1&nedladdning=1", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await page.locator("[data-library-source-checkbox]").first().check({ force: true })
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.locator(".dl").evaluate(element => { element.scrollTop = element.scrollHeight })

  const button = page.locator("[data-library-format-button]")
  await button.focus()
  await page.keyboard.press("Enter")

  const popover = page.locator("body > [data-library-format-popover]")
  const scrollport = popover.locator("[data-library-format-scrollport]")
  await expect(popover).toBeVisible()
  await expect(popover).toHaveCSS("overflow-y", "visible")
  await expect(scrollport).toHaveCSS("overflow-y", "auto")
  await expect.poll(() => scrollport.evaluate(element => element.scrollHeight > element.clientHeight))
    .toBe(true)

  const format = page.locator('[data-library-source-format="etext:txt"]')
  await expect(format).toBeFocused()
  await expect(format).toBeInViewport()
  await page.keyboard.press("Space")
  await expect(format).toBeChecked()
  await expect(format).toBeFocused()

  const submit = page.locator("[data-library-download-submit]")
  await expect(submit).toBeEnabled()
  const pdf = page.locator('[data-library-source-format="faksimil:pdf"]')
  await page.keyboard.press("Tab")
  await expect(pdf).toBeFocused()
  await expect.poll(() => scrollport.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await page.keyboard.press("Tab")
  expect(await submit.evaluate(element => document.activeElement === element)).toBe(true)
  await expect(submit).toBeInViewport()

  const [buttonBox, popoverBox, arrowBox] = await Promise.all([
    button.boundingBox(),
    popover.boundingBox(),
    popover.locator(".arrow").boundingBox()
  ])
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  expect(buttonBox).not.toBeNull()
  expect(popoverBox).not.toBeNull()
  expect(arrowBox).not.toBeNull()
  expect(popoverBox!.x).toBeGreaterThanOrEqual(8)
  expect(popoverBox!.y).toBeGreaterThanOrEqual(8)
  expect(popoverBox!.x + popoverBox!.width).toBeLessThanOrEqual(viewport.width - 8)
  expect(popoverBox!.y + popoverBox!.height).toBeLessThanOrEqual(viewport.height - 8)
  const opensBelow = popoverBox!.y >= buttonBox!.y + buttonBox!.height
  if (opensBelow) {
    await expect(popover).toHaveClass(/\bbottom\b/u)
    expect(arrowBox!.y).toBeLessThan(popoverBox!.y)
    expect(arrowBox!.y + arrowBox!.height).toBeGreaterThan(popoverBox!.y)
  } else {
    expect(popoverBox!.y + popoverBox!.height).toBeLessThanOrEqual(buttonBox!.y)
    await expect(popover).toHaveClass(/\btop\b/u)
    expect(arrowBox!.y).toBeLessThan(popoverBox!.y + popoverBox!.height)
    expect(arrowBox!.y + arrowBox!.height).toBeGreaterThan(popoverBox!.y + popoverBox!.height)
  }
  expect(arrowBox!.y).toBeGreaterThanOrEqual(0)
  expect(arrowBox!.y + arrowBox!.height).toBeLessThanOrEqual(viewport.height)
})

test("vue-multiselect Library facets keep groups, disabled narrowing choices, and ordered route state", async ({
  page
}) => {
  await page.goto("/bibliotek?avancerat=1", { waitUntil: "networkidle" })
  await waitForHydration(page)

  const keywords = page.locator("[data-library-keywords]")
  const aboutAuthors = page.locator("[data-library-about-authors]")
  const narrowing = page.locator("[data-library-narrowing]")
  const media = page.locator("[data-library-media]")
  const languages = page.locator("[data-library-languages]")
  for (const control of [keywords, aboutAuthors, narrowing, media, languages]) {
    await expect(control.locator(".multiselect")).toHaveCount(1)
    await expect(control.locator("select[multiple]")).toHaveCount(0)
  }

  await keywords.click()
  await expect(keywords).toContainText("Kategorier")
  await expect(keywords).toContainText("Utgivare")
  await keywords.getByText("Romaner", { exact: true }).press("Enter")
  await expect.poll(() => new URL(page.url()).searchParams.get("keywords"))
    .toBe("texttype:brev;brevsamling")
  await page.keyboard.press("Escape")

  await narrowing.click()
  await expect(narrowing.getByText("Brev", { exact: true })).toHaveAttribute("aria-disabled", "true")
  await narrowing.getByText("Humoristiska verk", { exact: true }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get("keywords_aux"))
    .toBe("keyword:Humor")
  await page.keyboard.press("Escape")

  await media.click()
  await media.getByText("Etext", { exact: true }).click()
  await page.keyboard.press("Escape")
  await languages.click()
  await languages.getByText("Svenska", { exact: true }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get("languages")).toBe("language:swe")
  expect([...new URL(page.url()).searchParams.entries()]).toEqual([
    ["avancerat", "1"],
    ["keywords", "texttype:brev;brevsamling"],
    ["keywords_aux", "keyword:Humor"],
    ["mediatypes", "mediatype:etext"],
    ["languages", "language:swe"]
  ])
  await page.locator("[data-library-reset]").click()
  await expect.poll(() => new URL(page.url()).searchParams.has("keywords")).toBe(false)
  await expect(keywords.locator(".select2-selection__choice")).toHaveCount(0)
})

for (const query of ["", "Selma"]) {
  test(`author badge preserves combined advanced filters with query '${query}'`, async ({ page, request }) => {
    const selected = libraryFilters({
      query,
      categories: ["texttype:roman", "provenance.library:SA"],
      narrowing_categories: ["texttype:brev;brevsamling", "keyword:Humor"],
      about_author_ids: ["LagerlofS"],
      media: ["mediatype:etext", "has_epub:true"],
      languages: ["language:swe", "proofread:false"],
      year_from: 1850, year_to: 1950
    })
    const params = new URLSearchParams({
      avancerat: "1", filter: query,
      keywords: selected.categories!.join(","),
      keywords_aux: selected.narrowing_categories!.join(","),
      about_authors: "LagerlofS", mediatypes: selected.media!.join(","),
      languages: selected.languages!.join(","), intervall: "1850,1950"
    })
    const ledger = async () => (await request.get(`${fixture}/_library_v2/requests`)).json()
    const authorCounts = async () => (await ledger()).counts.filter(
      (entry: { body: { mode: string } }) => entry.body.mode === "authors"
    )
    await page.goto(`/bibliotek?${params}`, { waitUntil: "networkidle" })
    expect((await authorCounts()).map((entry: { body: { filters: LibraryFilters } }) => entry.body.filters)).toEqual([selected])
    expect((await ledger()).search.filter((entry: { body: { mode: string } }) => entry.body.mode === "authors")).toHaveLength(0)

    await selectGender(page, "female")
    await expect.poll(async () => (await authorCounts()).at(-1)?.body.filters)
      .toEqual({ ...selected, gender: "female" })
    await page.goBack()
    await expect.poll(async () => (await authorCounts()).at(-1)?.body.filters).toEqual(selected)
    await page.reload({ waitUntil: "networkidle" })
    expect((await authorCounts()).at(-1)?.body.filters).toEqual(selected)
    await expect(page.locator('[data-library-tab="authors"]')).toContainText(query ? ": 1" : ": 156")

    await page.locator('[data-library-tab="authors"]').click()
    await expect.poll(async () => (await ledger()).search.filter(
      (entry: { body: { mode: string } }) => entry.body.mode === "authors"
    ).at(-1)?.body.filters).toEqual(selected)
    await expect(page.locator('[data-library-tab="authors"]')).toContainText(query ? ": 1" : ": 156")
  })
}

test("empty space beside multiselects dismisses without activating an invisible label", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto("/bibliotek?avancerat=1")
  await waitForHydration(page)
  for (const marker of ["keywords", "about-authors", "narrowing", "media", "languages"]) {
    const control = page.locator(`[data-library-${marker}]`)
    const input = control.getByRole("combobox")
    expect(await control.evaluate(element => element.closest("label"))).toBeNull()
    await input.click()
    await expect(input).toHaveAttribute("aria-expanded", "true")
    const bounds = (await control.boundingBox())!
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.mouse.click(bounds.x + bounds.width + 12, bounds.y + 15)
      await expect(input).toHaveAttribute("aria-expanded", "false")
    }
    await input.click()
    await expect(input).toHaveAttribute("aria-expanded", "true")
    await input.press("Escape")
  }
})


test("advanced controls wipe and fade, survive rapid reversal, and leave dropdowns unclipped", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.goto("/bibliotek", { waitUntil: "networkidle" })
  await waitForHydration(page)
  const toggle = page.locator("[data-library-advanced]")
  const panel = page.locator("[data-library-advanced-panel]")
  const openingAnimations = await toggle.evaluate(element => {
    ;(element as HTMLElement).click()
    return new Promise<number>(resolve => {
      const inspect = () => {
        const panel = document.querySelector("[data-library-advanced-panel]")
        if (panel) resolve(panel.getAnimations().length)
        else requestAnimationFrame(inspect)
      }
      requestAnimationFrame(inspect)
    })
  })
  expect(openingAnimations).toBeGreaterThan(0)
  // The wipe clips with clip-path, so overflow stays visible while it runs; wait
  // for the animation itself to end before taking the resting height.
  await expect.poll(() => panel.evaluate(element => element.getAnimations().length)).toBe(0)
  await expect(panel).toHaveCSS("overflow", "visible")
  const restingHeight = await panel.evaluate(element => element.getBoundingClientRect().height)
  await toggle.click()
  await expect.poll(() => panel.evaluate(element => element.inert)).toBe(true)
  await toggle.evaluate(element => (element as HTMLElement).click())
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
  await expect.poll(() => panel.evaluate(element => element.getAnimations().length)).toBe(0)
  await expect(panel).not.toHaveAttribute("inert")
  expect(await panel.evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(restingHeight, 1)
  await expect(panel).toHaveCSS("overflow", "visible")
  await page.getByRole("combobox", { name: "Språk …", exact: true }).click()
  await expect(page.locator("[data-library-languages] [role=option]").first()).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("advanced-open.png") })
  await page.keyboard.press("Escape")
  await toggle.click()
  await expect(panel).toHaveCount(0)
})

test("advanced controls respect reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/bibliotek", { waitUntil: "networkidle" })
  await waitForHydration(page)
  await page.locator("[data-library-advanced]").click()
  const panel = page.locator("[data-library-advanced-panel]")
  await expect(panel).toBeVisible()
  expect(await panel.evaluate(element => element.getAnimations().length)).toBe(0)
  await expect(panel).toHaveCSS("overflow", "visible")
  await page.locator("[data-library-advanced]").click()
  await expect(panel).toHaveCount(0)
})
