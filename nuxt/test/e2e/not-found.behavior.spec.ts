import { expect, test, type Page } from "@playwright/test"

async function expectSiteErrorPage(page: Page, heading: string) {
  await page.locator("[data-site-navigation-ready=true]").waitFor()
  const logo = page.getByRole("link", { name: "Litteraturbanken", exact: true })
  await expect(logo).toBeVisible()
  // The shell's default logo is white, which vanished against the plain error
  // background; the error page must colour it like the author pages.
  await expect(page.locator(".lb-logo .l-fill")).toHaveCSS("fill", "rgb(122, 20, 0)")
  await expect(page.locator("html")).toHaveAttribute("style", /forf2_bkg/u)
  const navigation = page.getByRole("navigation", { name: "Huvudnavigation" })
  await expect(navigation.getByRole("link", { name: "Biblioteket", exact: true })).toBeVisible()
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible()
}

for (const width of [1440, 390]) {
  test(`an unknown address shows a branded 404 inside the site shell at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const response = await page.goto("/nenen")
    expect(response?.status()).toBe(404)
    await expect(page).toHaveTitle("Sidan kan inte hittas | Litteraturbanken")
    await expectSiteErrorPage(page, "Sidan kan inte hittas")
    await expect(page.locator("#mainview"))
      .toContainText("Du har angett en adress som inte finns på Litteraturbanken.")
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(1)

    await page.getByRole("link", { name: "Till startsidan" }).click()
    await expect(page).toHaveURL(/\/$/u)
    await expect(page.locator("body")).toHaveClass(/\bpage-start\b/u)
    await expect(page.locator("body")).not.toHaveClass(/\bpage-error\b/u)
  })
}

test("a server error keeps the site shell and its generic message", async ({ page }) => {
  const response = await page.goto("/författare/SöderbergH/titlar/MalformedReader/sida/-2/etext")
  expect(response?.status()).toBe(502)
  await expect(page).toHaveTitle("Ett fel inträffade | Litteraturbanken")
  await expectSiteErrorPage(page, "Ett fel inträffade")
  await expect(page.locator("#mainview")).toContainText("Vänligen försök igen senare.")
})
