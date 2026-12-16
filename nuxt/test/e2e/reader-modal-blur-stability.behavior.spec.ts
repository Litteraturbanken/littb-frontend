import { expect, test } from "@playwright/test"

const rallarliv = "/författare/AarnsethF/titlar/Rallarliv/sida/58/faksimil"
const blurred = ["#mainview", "#leftCorridor", "#rightCorridor"]

// A modal blurs the page shell with a CSS filter. Anything still animating
// underneath forces that filter to be re-rendered on every step, which shows
// as a pulsating background (worst in Safari). After a work search the hit
// toolkit keeps an invisible spinner mounted in the left corridor.
test("the blurred facsimile background stays still under Om boken after a work search", async ({
  page
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.goto(rallarliv, { waitUntil: "networkidle" })
  await page.locator(".reader-context .subnav")
    .getByRole("button", { name: "Sök i verket", exact: true }).click()
  const searchbox = page.locator(".reader-context .searchbox")
  await searchbox.getByRole("searchbox").fill("kyrka")
  await searchbox.getByRole("searchbox").press("Enter")
  await expect(page.locator("#search_nav")).toContainText("Träff 1")
  await expect(page.locator(".reader_main img.faksimil")).toBeVisible()

  await page.locator(".reader-context .subnav")
    .getByRole("link", { name: "Mer om boken", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Om boken" })).toBeVisible()
  const main = page.locator("#mainview")
  await expect(main).toHaveCSS("filter", "blur(4px)")
  // Let the opening blur transition and dialog entrance finish.
  await expect.poll(() => page.evaluate(() => document.getAnimations()
    .filter(animation => animation.playState === "running"
      && animation.effect instanceof KeyframeEffect
      && animation.effect.getTiming().iterations !== Infinity).length)).toBe(0)

  const runningUnderBlur = await page.evaluate(selectors => {
    const roots = selectors.flatMap(selector => [...document.querySelectorAll(selector)])
    return document.getAnimations().filter(animation => {
      const target = (animation.effect as KeyframeEffect | null)?.target
      return animation.playState === "running" && target
        && roots.some(root => root.contains(target))
    }).map(animation => {
      const target = (animation.effect as KeyframeEffect).target as Element
      return `${target.tagName.toLowerCase()}.${[...target.classList].join(".")}`
    })
  }, blurred)
  expect(runningUnderBlur).toEqual([])

  const box = (await page.locator("#leftCorridor").boundingBox())!
  const clip = { x: 0, y: 0, width: Math.ceil(box.x + box.width) + 40, height: 900 }
  const first = await page.screenshot({ clip, animations: "allow" })
  for (let frame = 0; frame < 6; frame += 1) {
    await page.waitForTimeout(70)
    const next = await page.screenshot({ clip, animations: "allow" })
    expect(next.equals(first), `blurred backdrop changed on sample ${frame + 1}`).toBe(true)
  }
})
