import { expect, test } from "@playwright/test"

// Real (non-overlay) scrollbars, so the modal's own scrollbar takes space.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

const facsimile = "/författare/SöderbergH/titlar/DoktorGlas/sida/-2/faksimil"

// Between production's stacked phone layout (568px) and its sideways
// autoscroll (above 768px) the side-by-side reader scrolls its page to the
// window's top, so the 40px of body padding and #mainview margin above it do
// not show as a white strip above the Om boken dialog.
for (const width of [600, 616, 768]) {
  test(`Om boken at ${width}px has the reader's page, not a white strip, above its dialog`, async ({
    isMobile,
    page
  }) => {
    test.skip(isMobile, "phones use the stacked reader layout")
    await page.setViewportSize({ width, height: 532 })
    await page.goto(facsimile, { waitUntil: "networkidle" })
    await expect(page.locator(".reader_main img.faksimil")).toBeVisible()
    await expect.poll(() => page.locator(".reader_main").evaluate(
      element => Math.round(element.getBoundingClientRect().top)
    )).toBe(0)

    await page.locator(".reader-context .subnav")
      .getByRole("link", { name: "Mer om boken", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Om boken" })
    await expect(dialog).toBeVisible()
    await expect(page.locator(".modal.about .maincontent h2.title")).toBeVisible()

    const layout = await page.evaluate(() => {
      const modal = document.querySelector<HTMLElement>(".modal.about")!
      const box = modal.getBoundingClientRect()
      const dialogBox = modal.querySelector(".modal-dialog")!.getBoundingClientRect()
      const scan = document.querySelector(".reader_main img.faksimil")!.getBoundingClientRect()
      return {
        viewport: innerWidth,
        rootGutter: innerWidth - document.documentElement.clientWidth,
        modal: { top: box.top, left: box.left, right: innerWidth - box.right, bottom: innerHeight - box.bottom },
        modalScrolls: modal.scrollHeight > modal.clientHeight,
        modalGutter: modal.offsetWidth - modal.clientWidth,
        dialogTop: dialogBox.top,
        scan: { top: scan.top }
      }
    })
    // Production's geometry: the modal is inset 3% from each side and 20px
    // from the top and scrolls itself, so its scrollbar sits at its own right
    // edge, while the locked window shows none.
    expect(layout.rootGutter).toBe(0)
    expect(layout.modal.top).toBe(20)
    expect(layout.modal.bottom).toBe(0)
    expect(layout.modal.left).toBeCloseTo(layout.viewport * 0.03, 0)
    expect(layout.modal.right).toBeCloseTo(layout.viewport * 0.03, 0)
    expect(layout.modalScrolls).toBe(true)
    expect(layout.modalGutter).toBeGreaterThan(0)
    expect(layout.dialogTop).toBeGreaterThan(20)

    // The blurred scan starts at the window's top edge, leaving no blank
    // page above the dialog.
    expect(layout.scan.top).toBeLessThanOrEqual(0)
  })
}
