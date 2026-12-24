import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addWatch, detail, openApp } from "./helpers";

async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(summary).toEqual([]);
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("has no WCAG A or AA violations in the main states @mobile", async ({ page }) => {
  await openApp(page);
  await expectNoAxeViolations(page);

  await addWatch(page, "https://axe.example.com/pricing", "Axe pricing");
  await expect(detail(page).getByText("No changes yet")).toBeVisible();
  await detail(page).getByRole("button", { name: "Check now" }).click();
  await expect(detail(page).locator("article.change")).toBeVisible();
  await detail(page).locator(".snapshot summary").click();
  await expectNoAxeViolations(page);
});

test("fits a 375px screen and switches between list and detail @mobile", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openApp(page);
  await expectNoHorizontalScroll(page);

  await addWatch(page, "https://a-very-long-subdomain-name-for-testing.example.com/legal/terms-of-service", "A page with a long name that should wrap");
  await expect(detail(page).getByText("No changes yet")).toBeVisible();
  await detail(page).getByRole("button", { name: "Check now" }).click();
  await expect(detail(page).locator("article.change")).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expect(page.getByRole("heading", { name: "Watch a page" })).toBeHidden();

  await detail(page).getByRole("button", { name: "← All pages" }).click();
  await expect(page.getByRole("heading", { name: "Watch a page" })).toBeVisible();
  await expect(page.getByRole("button", { name: /A page with a long name/ })).toBeFocused();
  await expect(page.getByRole("heading", { name: "How it works" })).toBeHidden();
  await expectNoHorizontalScroll(page);
});

test("shows a failure state without layout problems @mobile", async ({ page }) => {
  await openApp(page);
  await addWatch(page, "https://mobile-down.invalid/");
  await expect(detail(page).getByText("The last check failed:")).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
});
