import { expect, test, type Page } from "@playwright/test"

const readerPath = "/författare/SöderbergH/titlar/DoktorGlas/sida/-2/etext"

type Frame = { text: string, height: number, options: string[] }

// Records the open "Sök i verket" panel on every animation frame until stopped.
async function recordPanelFrames(page: Page) {
  return page.evaluateHandle(() => {
    const frames: Frame[] = []
    const panel = document.querySelector<HTMLElement>(".reader-context .searchbox .ctrls")!
    let running = true
    const sample = () => {
      if (!running) return
      const options = [...panel.querySelectorAll<HTMLElement>(".search_opts_widget li")]
      frames.push({
        text: panel.textContent!.replace(/\s+/g, " ").trim(),
        height: panel.getBoundingClientRect().height,
        options: options.map(option => option.textContent!.replace(/\s+/g, " ").trim())
      })
      requestAnimationFrame(sample)
    }
    sample()
    return { frames, stop: () => { running = false } }
  })
}

const readers = [
  ["public", readerPath],
  ["editor", "/editor/lb8345227/ix/4/f"]
] as const

for (const [kind, path] of readers) {
  test(`${kind} work-search panel keeps its text and height while a submit is pending`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" })
    const trigger = page.locator(".reader-context .subnav").getByRole("button", { name: "Sök i verket", exact: true })
    const panel = page.locator(".reader-context .searchbox")
    await trigger.click()
    await expect.poll(() => panel.evaluate(element => element.getAnimations().length)).toBe(0)
    const input = panel.getByRole("searchbox", { name: "Sök i verket" })
    // A message from an earlier submit stays until the next search has an outcome.
    await input.fill("")
    await input.press("Enter")
    const message = panel.locator(".work-search-message")
    await expect(message).toHaveText("Ange ett sökord eller en fras.")
    await input.fill("doktor glas")

    let releaseRequest!: () => void
    const released = new Promise<void>(resolve => { releaseRequest = resolve })
    let requested!: () => void
    const requestSeen = new Promise<void>(resolve => { requested = resolve })
    await page.route("**/works/*/search-hits?**", async route => {
      requested()
      await released
      await route.continue()
    })

    const recorder = await recordPanelFrames(page)
    const before = await recorder.evaluate(value => value.frames[0]!)
    expect(before.options).toEqual(expect.arrayContaining([expect.stringMatching(/\S{3,}/)]))
    let frames: Frame[]
    try {
      await input.press("Enter")
      await requestSeen
      await page.evaluate(() => new Promise(resolve => {
        let count = 0
        const tick = () => (++count >= 10 ? resolve(null) : requestAnimationFrame(tick))
        requestAnimationFrame(tick)
      }))
      if (kind === "public") await expect(panel.locator(".ctrls")).toHaveClass(/searching/)
      // Stop before the response is released: afterwards the outcome may
      // legitimately replace the message.
      frames = await recorder.evaluate(value => {
        value.stop()
        return value.frames
      })
    } finally {
      releaseRequest()
    }
    // Every frame from before the submit until the response, which is held.
    expect(frames.length).toBeGreaterThan(10)
    for (const frame of frames) {
      expect(frame.options).toEqual(before.options)
      expect(frame.text).toContain("Ange ett sökord eller en fras.")
      expect(frame.height).toBeCloseTo(before.height, 0)
    }
  })
}

test("work-search hit counts use a space as thousands separator", async ({ page }) => {
  await page.route("**/api/v2/works/*/search-hits?**", async route => {
    const response = await route.fetch()
    await route.fulfill({ json: { ...await response.json(), total_hits: 1234 } })
  })
  await page.goto(readerPath, { waitUntil: "networkidle" })
  await page.locator(".reader-context .subnav").getByRole("button", { name: "Sök i verket", exact: true }).click()
  const input = page.locator(".reader-context .searchbox").getByRole("searchbox", { name: "Sök i verket" })
  await input.fill("doktor glas")
  await input.press("Enter")
  const navigation = page.locator("#search_nav")
  await expect(navigation.locator(".num")).toHaveText("1 234")
  await expect(navigation).toContainText("1 234 sökträffar")
  await expect(page.locator(".reader-search-position")).toHaveText("Sökträff 1 av 1 234")
})

test("editor work-search hit count uses a space as thousands separator", async ({ page }) => {
  await page.route("**/works/*/search-hits?**", async route => {
    const response = await route.fetch()
    await route.fulfill({ json: { ...await response.json(), total_hits: 1234 } })
  })
  await page.goto("/editor/lb8345227/ix/4/f", { waitUntil: "networkidle" })
  await page.locator(".reader-context .subnav").getByRole("button", { name: "Sök i verket", exact: true }).click()
  const input = page.locator(".reader-context .searchbox").getByRole("searchbox", { name: "Sök i verket" })
  await input.fill("brev")
  await input.press("Enter")
  const navigation = page.getByRole("navigation", { name: "Sökträffsnavigering" })
  await expect(navigation.locator(".num")).toHaveText("1 234")
  await expect(navigation).toContainText("1 234 sökträffar")
})
