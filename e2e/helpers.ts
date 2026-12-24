import { expect, type Page } from "@playwright/test";

export async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Watch a page" })).toBeVisible();
  // Wait for the live connection: the list finishes loading.
  await expect(page.getByText("Loading your pages…")).toHaveCount(0);
}

export async function addWatch(page: Page, url: string, name?: string): Promise<void> {
  await page.getByLabel("Page address").fill(url);
  if (name !== undefined) {
    await page.getByLabel("Name (optional)").fill(name);
  }
  await page.getByRole("button", { name: "Start watching" }).click();
}

export function detail(page: Page) {
  return page.locator("section.detail");
}
