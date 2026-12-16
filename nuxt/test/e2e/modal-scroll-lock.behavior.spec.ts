import { expect, test, type Locator, type Page } from "@playwright/test"

// Real (non-overlay) scrollbars, so hiding them changes the viewport size.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

const etext = "/författare/SöderbergH/titlar/DoktorGlas/sida/2/etext"

type Snapshot = {
  x: number
  y: number
  mainX: number
  mainY: number
  verticalGutter: number
  horizontalGutter: number
  overflow: string[]
}

function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const root = document.documentElement
    const main = document.querySelector("#mainview")!.getBoundingClientRect()
    return {
      x: scrollX,
      y: scrollY,
      mainX: main.x,
      mainY: main.y,
      verticalGutter: innerWidth - root.clientWidth,
      horizontalGutter: innerHeight - root.clientHeight,
      overflow: [getComputedStyle(root).overflowX, getComputedStyle(root).overflowY]
    }
  })
}

// Overflow both axes independently of the reader's breakpoints, then park the
// background at its far right/bottom edge: the worst case for scroll clamping.
// The overflow stays small so the trigger, which regains focus on close, stays
// in view and focus restoration cannot scroll the page by itself.
async function scrolledReader(page: Page, trigger: Locator): Promise<Snapshot> {
  await page.setViewportSize({ width: 1056, height: 800 })
  await page.goto(etext, { waitUntil: "networkidle" })
  await page.evaluate(() => {
    const overflow = document.createElement("div")
    overflow.dataset.testid = "scroll-lock-overflow"
    overflow.style.cssText = `position: absolute; left: 0; top: 0; width: ${innerWidth + 20}px; height: ${innerHeight + 280}px`
    document.documentElement.append(overflow)
    scrollTo(1e6, 1e6)
  })
  const before = await snapshot(page)
  expect(before.x).toBeGreaterThan(20)
  expect(before.y).toBeGreaterThan(280)
  expect(before.verticalGutter).toBeGreaterThan(0)
  expect(before.horizontalGutter).toBeGreaterThan(0)
  await expect(trigger).toBeInViewport({ ratio: 1 })
  return before
}

// Click without Playwright's scroll-into-view so only the lock can move the page.
async function activate(trigger: Locator) {
  await trigger.evaluate(element => (element as HTMLElement).click())
}

async function expectLocked(page: Page, before: Snapshot) {
  const open = await snapshot(page)
  expect(open.overflow).toEqual(["hidden", "hidden"])
  expect(open.verticalGutter).toBe(0)
  expect(open.horizontalGutter).toBe(0)
  expect({ x: open.x, y: open.y }).toEqual({ x: before.x, y: before.y })
  expect({ x: open.mainX, y: open.mainY }).toEqual({ x: before.mainX, y: before.mainY })

  await page.mouse.move(40, 400)
  await page.mouse.wheel(0, 600)
  await page.mouse.wheel(600, 0)
  await page.mouse.wheel(0, -600)
  await page.mouse.wheel(-600, 0)
  await page.keyboard.press("PageDown")
  await page.keyboard.press("PageUp")
  await page.waitForTimeout(250)
  const scrolled = await snapshot(page)
  expect({ x: scrolled.x, y: scrolled.y }).toEqual({ x: before.x, y: before.y })
  expect({ x: scrolled.mainX, y: scrolled.mainY }).toEqual({ x: before.mainX, y: before.mainY })
}

async function expectRestored(page: Page, before: Snapshot) {
  await expect(page.locator("body")).not.toHaveClass(/\bmodal-open\b/)
  await expect.poll(async () => (await snapshot(page)).verticalGutter).toBe(before.verticalGutter)
  expect(await snapshot(page)).toEqual(before)
}

for (const [label, name] of [["Mer om boken", "Om boken"], ["Innehållsförteckning", "Innehållsförteckning"]] as const) {
  test(`${name} locks both scroll axes in place and releases them unchanged`, async ({ page }) => {
    const trigger = page.locator(".reader-context .subnav").getByRole("link", { name: label, exact: true })
    const before = await scrolledReader(page, trigger)
    await activate(trigger)
    const dialog = page.getByRole("dialog", { name, exact: true })
    await expect(dialog).toBeVisible()
    await expect(page.locator("body")).toHaveClass(/\bmodal-open\b/)
    await expectLocked(page, before)

    await dialog.getByRole("button", { name: "Stäng", exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expectRestored(page, before)
    await expect(trigger).toBeFocused()
  })
}

test("quick search locks both scroll axes in place and releases them unchanged", async ({ page }) => {
  const trigger = page.getByRole("button", { name: "Snabbsökning", exact: true })
  const before = await scrolledReader(page, trigger)
  await activate(trigger)
  await expect(page.locator("#autocomplete")).toBeFocused()
  await expect(page.locator("body")).toHaveClass(/\bmodal-open\b/)
  await expectLocked(page, before)

  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expectRestored(page, before)
  await expect(trigger).toBeFocused()
})
