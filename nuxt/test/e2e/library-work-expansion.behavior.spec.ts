import { expect, test } from "@playwright/test"

for (const width of [390, 1440]) {
  test(`Nytt expands to the same work links, preserves history, and navigates at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto("/bibliotek?visa=works&filter=latest-actions", { waitUntil: "networkidle" })
    const work = page.locator("[data-library-work-row]").filter({ hasText: "Doktor Glas" })
    await work.locator("[data-library-work-toggle]").click()
    const expectedLinks = await work.locator("[data-library-work-actions] a").evaluateAll(elements => elements.map(element => ({
      label: element.textContent?.trim(), href: element.getAttribute("href"), download: element.getAttribute("download")
    })))
    expect(expectedLinks).toHaveLength(6)

    const path = "/bibliotek?visa=latest&sort=nytillkommet&filter=latest-actions&keep=first&keep=second"
    await page.goto(path, { waitUntil: "networkidle" })
    const row = page.locator("[data-library-latest-row]").first()
    const toggle = row.getByRole("button", { name: "Doktor Glas", exact: true })
    const actions = row.locator("[data-library-work-actions]")
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await toggle.focus()
    await page.keyboard.press("Enter")
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    await expect(actions).toBeVisible()
    await expect.poll(() => actions.evaluate(element => element.getAnimations().length)).toBe(0)
    expect(await actions.locator("a").evaluateAll(elements => elements.map(element => ({
      label: element.textContent?.trim(), href: element.getAttribute("href"), download: element.getAttribute("download")
    })))).toEqual(expectedLinks)
    expect(new URL(page.url()).pathname).toBe("/bibliotek")
    expect(new URL(page.url()).searchParams.get("visa")).toBe("latest")
    expect(new URL(page.url()).searchParams.get("title")).toBe("DoktorGlas")
    expect(new URL(page.url()).searchParams.getAll("keep")).toEqual(["first", "second"])
    await row.screenshot({ path: testInfo.outputPath("latest-expanded-links.png") })
    await page.reload({ waitUntil: "networkidle" })
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    await expect(actions).toBeVisible()
    await toggle.press("Space")
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(actions).toBeHidden()
    await page.goBack()
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    await expect(actions).toBeVisible()
    await actions.getByRole("link", { name: "Läs som etext", exact: true }).click()
    await expect(page).toHaveURL(/\/titlar\/DoktorGlas\/sida\/-2\/etext$/)
  })
}

for (const mode of ["works", "latest"]) {
  test(`${mode} links wipe quickly, reverse cleanly, and respect reduced motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.goto(`/bibliotek?visa=${mode}&filter=latest-actions`, { waitUntil: "networkidle" })
    await page.locator('[data-library-mounted="true"]').waitFor({ state: "attached" })
    const row = page.locator(mode === "latest" ? "[data-library-latest-row]" : "[data-library-work-row]").first()
    const toggle = row.locator("[data-library-work-toggle]")
    const actions = row.locator("[data-library-work-actions]")
    const frames = await toggle.evaluate(element => {
      (element as HTMLElement).click()
      return new Promise<{ animations: number, opacity: number }>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
        const panel = document.getElementById(element.getAttribute("aria-controls")!)!
        resolve({ animations: panel.getAnimations().length, opacity: Number(getComputedStyle(panel).opacity) })
      })))
    })
    expect(frames.animations).toBeGreaterThan(0)
    expect(frames.opacity).toBeLessThan(1)
    await expect.poll(() => actions.evaluate(element => element.getAnimations().length)).toBe(0)
    const restingHeight = await actions.evaluate(element => element.getBoundingClientRect().height)
    await toggle.evaluate(element => { (element as HTMLElement).click(); requestAnimationFrame(() => (element as HTMLElement).click()) })
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    await expect.poll(() => actions.evaluate(element => element.getAnimations().length)).toBe(0)
    await expect(actions).not.toHaveAttribute("inert")
    expect(await actions.evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(restingHeight, 1)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await toggle.click()
    await expect(actions).toBeHidden()
    await toggle.click()
    await expect(actions).toBeVisible()
    expect(await actions.evaluate(element => element.getAnimations().length)).toBe(0)
  })
}

test("work links open without clipping their markers or moving the next row at the end", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.goto("/bibliotek?visa=works&filter=latest-actions", { waitUntil: "networkidle" })
  await page.locator('[data-library-mounted="true"]').waitFor({ state: "attached" })
  const row = page.locator("[data-library-work-row]").first()
  const toggle = row.locator("[data-library-work-toggle]")
  const frames = await toggle.evaluate(element => new Promise<Array<{
    animating: boolean, nextTop: number, overflowX: string, clipPath: string
  }>>(resolve => {
    const panel = document.getElementById(element.getAttribute("aria-controls")!)!
    const next = element.closest("[data-library-work-row]")!.nextElementSibling ?? document.body
    const samples: Array<{ animating: boolean, nextTop: number, overflowX: string, clipPath: string }> = []
    let settled = 0
    const sample = () => {
      const style = getComputedStyle(panel)
      const animating = panel.getAnimations().length > 0
      samples.push({ animating, nextTop: next.getBoundingClientRect().top, overflowX: style.overflowX, clipPath: style.clipPath })
      if (!animating && samples.some(frame => frame.animating) && ++settled > 3) resolve(samples)
      else requestAnimationFrame(sample)
    }
    ;(element as HTMLElement).click()
    requestAnimationFrame(sample)
  }))
  const animated = frames.filter(frame => frame.animating)
  expect(animated.length).toBeGreaterThan(1)
  // The wipe clips only vertically, so the hanging "*" markers stay whole.
  for (const frame of animated) {
    expect(frame.overflowX).toBe("visible")
    expect(frame.clipPath).toMatch(/^inset\(0px -/u)
  }
  // The rows below glide to their resting place instead of jumping once the
  // list's top margin stops being contained by the animating panel.
  const firstResting = frames.findIndex((frame, index) => index > 0 && !frame.animating && frames[index - 1]!.animating)
  expect(frames[firstResting]!.nextTop - frames[firstResting - 1]!.nextTop).toBeLessThan(2)
  expect(frames.at(-1)!.nextTop).toBeCloseTo(frames[firstResting]!.nextTop, 1)
})

test("older latest responses retain their existing safe navigation", async ({ page }) => {
  await page.goto("/bibliotek?visa=latest", { waitUntil: "networkidle" })
  const row = page.locator("[data-library-latest-row]").first()
  await expect(row.locator("[data-library-work-toggle]")).toHaveCount(0)
  await expect(row.locator("[data-library-latest-title]")).toHaveAttribute("href", "/f%C3%B6rfattare/S%C3%B6derbergH/titlar/DoktorGlas/etext?om-boken")
})

for (const mode of ["works", "latest"]) {
  test(`${mode} duplicate titlepaths restore only the chosen main author's disclosure`, async ({ page }) => {
    const base = `/bibliotek?visa=${mode}&filter=duplicate-titles&keep=first&keep=second&fras=kyrka%20%26%20slott`
    const rows = page.locator(mode === "latest" ? "[data-library-latest-row]" : "[data-library-work-row]")
    const toggles = rows.locator("[data-library-work-toggle]")
    await page.goto(`${base}&title=SamladeSkrifter`, { waitUntil: "networkidle" })
    await expect(toggles).toHaveCount(2)
    await expect(toggles.nth(0)).toHaveAttribute("aria-expanded", "false")
    await expect(toggles.nth(1)).toHaveAttribute("aria-expanded", "false")
    await toggles.nth(1).click()
    await expect(toggles.nth(1)).toHaveAttribute("aria-expanded", "true")
    await expect.poll(() => new URL(page.url()).searchParams.get("title_author")).toBe("StrindbergA")
    expect(new URL(page.url()).searchParams.getAll("keep")).toEqual(["first", "second"])
    expect(new URL(page.url()).searchParams.get("fras")).toBe("kyrka & slott")
    const ssr = await page.request.get(page.url())
    const html = await ssr.text()
    expect(await page.evaluate(markup => Array.from(new DOMParser().parseFromString(markup, "text/html").querySelectorAll("[data-library-work-toggle]")).map(element => element.getAttribute("aria-expanded")), html)).toEqual(["false", "true"])
    await page.reload({ waitUntil: "networkidle" })
    await expect(toggles.nth(0)).toHaveAttribute("aria-expanded", "false")
    await expect(toggles.nth(1)).toHaveAttribute("aria-expanded", "true")
    await toggles.nth(0).press("Enter")
    await expect(toggles.nth(1)).toHaveAttribute("aria-expanded", "false")
    await expect.poll(() => new URL(page.url()).searchParams.get("title_author")).toBe("SöderbergH")
    await page.goBack()
    await expect(toggles.nth(1)).toHaveAttribute("aria-expanded", "true")
    await expect(toggles.nth(0)).toHaveAttribute("aria-expanded", "false")
    await toggles.nth(1).press("Space")
    await expect(toggles.nth(1)).toHaveAttribute("aria-expanded", "false")
    await expect.poll(() => new URL(page.url()).searchParams.has("title")).toBe(false)
    await expect.poll(() => new URL(page.url()).searchParams.has("title_author")).toBe(false)
    await page.goto(`${base}&title=SamladeSkrifter&title_author=UnknownAuthor`, { waitUntil: "networkidle" })
    await expect(toggles.nth(0)).toHaveAttribute("aria-expanded", "false")
    await expect(toggles.nth(1)).toHaveAttribute("aria-expanded", "false")
  })
}
