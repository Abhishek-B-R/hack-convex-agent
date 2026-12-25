import { expect, test } from "@playwright/test";
import { addWatch, detail, openApp } from "./helpers";

test.describe("comparing with an archived copy", () => {
  test("shows what changed since an older copy right after adding a page", async ({ page }) => {
    await openApp(page);
    await addWatch(page, "https://archive-demo.example.com/pricing", "Archive demo");
    const panel = detail(page);
    await expect(panel.getByText("No changes yet")).toBeVisible();

    await panel.getByLabel("Older copy from").selectOption({ label: "About 3 months ago" });
    await panel.getByRole("button", { name: "Compare", exact: true }).click();

    const change = panel.locator("article.change").first();
    await expect(change.getByRole("heading", { name: /Changes since the archived copy of/ })).toBeVisible();
    await expect(change.getByText("Internet Archive")).toBeVisible();
    await expect(change.getByText("Synthetic")).toBeVisible();
    await expect(change.locator(".figure").first()).toContainText("$15");
    await expect(change.locator(".figure").first()).toContainText("$20");
    await expect(panel.getByRole("status").filter({ hasText: "Compared with the copy archived on" })).toBeVisible();
    // A comparison is history, not a newly detected change.
    await expect(page.getByRole("button", { name: /Archive demo/ })).toContainText("0 changes detected");
  });

  test("is unavailable until the first copy is saved", async ({ page }) => {
    await openApp(page);
    // A .invalid host never yields a copy in demo mode.
    await addWatch(page, "https://down.invalid/pricing");
    const panel = detail(page);
    await expect(panel.getByText("The last check failed")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Compare", exact: true })).toBeDisabled();
    await expect(panel.getByText("Available once the first copy is saved.")).toBeVisible();
  });
});
