import { expect, test } from "@playwright/test";
import { addWatch, detail, openApp } from "./helpers";

test.describe("watching a page", () => {
  test("shows the empty state and demo-mode notice", async ({ page }) => {
    await openApp(page);
    await expect(page.getByText("You are not watching any pages yet.")).toBeVisible();
    await expect(page.getByRole("note")).toContainText("Demo mode");
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  });

  test("starts watching an example page in one click from the empty state", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Firecrawl pricing" }).click();
    const panel = detail(page);
    await expect(panel.getByRole("heading", { name: "Firecrawl pricing" })).toBeFocused();
    await expect(panel.getByRole("link", { name: "https://www.firecrawl.dev/pricing" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Firecrawl pricing/ })).toContainText("First snapshot taken");
    // The examples are only offered while nothing is watched.
    await expect(page.getByText("Or try a real page in one click:")).toHaveCount(0);
    await expect(page.getByLabel("Page address")).toHaveValue("");
  });

  test("adds a page, records a change with figures, then sees no change", async ({ page }) => {
    await openApp(page);
    await addWatch(page, "acme.com/pricing", "Acme pricing");

    const panel = detail(page);
    await expect(panel.getByRole("heading", { name: "Acme pricing" })).toBeVisible();
    await expect(panel.getByRole("heading", { name: "Acme pricing" })).toBeFocused();
    await expect(panel.getByText("No changes yet")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Now watching Acme pricing" })).toBeAttached();
    await expect(page.getByRole("button", { name: /Acme pricing/ })).toContainText("First snapshot taken");

    await panel.getByRole("button", { name: "Check now" }).click();
    const change = panel.locator("article.change").first();
    await expect(change).toBeVisible();
    await expect(change.getByText("Figures that changed")).toBeVisible();
    await expect(change.locator(".figure").first()).toContainText("$20");
    await expect(change.locator(".figure").first()).toContainText("$25");
    await expect(change.locator(".figure-move").first()).toHaveText("up 25%");
    await expect(change.locator(".diff-add").filter({ hasText: "$25 per month" })).toBeVisible();
    await expect(change.locator(".diff-remove").filter({ hasText: "$20 per month" })).toBeVisible();
    await expect(change.getByText("Synthetic")).toBeVisible();
    await expect(page.getByRole("button", { name: /Acme pricing/ })).toContainText("1 change");

    await panel.getByRole("button", { name: "Check now" }).click();
    await expect(page.getByRole("button", { name: /Acme pricing/ })).toContainText("No change");
    await expect(panel.locator("article.change")).toHaveCount(1);

    await panel.getByText("Show the saved page text").click();
    await expect(panel.locator(".snapshot-meta")).toContainText("Acme pricing (synthetic fixture), saved");
    await expect(panel.getByLabel("Saved page text")).toContainText("Synthetic fixture page");
  });

  test("survives a reload with the selection kept in the address", async ({ page }) => {
    await openApp(page);
    await addWatch(page, "https://example.org/terms");
    await expect(detail(page).getByText("No changes yet")).toBeVisible();
    await expect(page).toHaveURL(/#\/watch\//);
    await page.reload();
    await expect(detail(page).getByRole("heading", { name: "example.org" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  });

  test("validates input before and after sending", async ({ page }) => {
    await openApp(page);
    await addWatch(page, "http://localhost/admin");
    await expect(page.getByRole("alert")).toContainText("Local and private network addresses");
    await expect(page.getByLabel("Page address")).toHaveAttribute("aria-invalid", "true");

    await addWatch(page, "https://dup.example.com/pricing");
    await expect(detail(page).getByText("No changes yet")).toBeVisible();
    await addWatch(page, "https://dup.example.com/pricing");
    await expect(page.getByRole("alert")).toContainText("already watching this page");
  });

  test("shows a failed check and pauses or resumes", async ({ page }) => {
    await openApp(page);
    await addWatch(page, "https://down.invalid/status");
    const panel = detail(page);
    await expect(panel.getByText("The last check failed:")).toBeVisible();
    await expect(panel).toContainText("could not be reached");
    await expect(page.getByRole("button", { name: /down\.invalid/ })).toContainText("Check failed");

    await panel.getByRole("button", { name: "Pause checks" }).click();
    await expect(panel.getByRole("button", { name: "Resume checks" })).toBeVisible();
    await expect(panel.getByText(/· Paused/)).toBeVisible();
    await panel.getByRole("button", { name: "Resume checks" }).click();
    await expect(panel.getByRole("button", { name: "Pause checks" })).toBeVisible();
  });

  test("renames, changes frequency and deletes", async ({ page }) => {
    await openApp(page);
    await addWatch(page, "https://news.example.net/changelog");
    const panel = detail(page);
    await expect(panel.getByText("No changes yet")).toBeVisible();

    await panel.getByRole("button", { name: "Rename" }).click();
    await panel.getByLabel("New name").fill("Example changelog");
    await panel.getByRole("button", { name: "Save" }).click();
    await expect(panel.getByRole("heading", { name: "Example changelog" })).toBeVisible();

    await panel.getByLabel("Frequency").selectOption({ label: "Every week" });
    await expect(panel.locator(".schedule")).toContainText("Every week");

    await panel.getByRole("button", { name: "Stop watching" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Keep it" })).toBeFocused();
    await dialog.getByRole("button", { name: "Keep it" }).click();
    await expect(dialog).toBeHidden();

    await panel.getByRole("button", { name: "Stop watching" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("You are not watching any pages yet.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your pages" })).toBeFocused();
  });

  test("keeps pages private to a browser key and can switch keys", async ({ page, browser }) => {
    await openApp(page);
    await addWatch(page, "https://private.example.com/pricing", "Private page");
    await expect(detail(page).getByText("No changes yet")).toBeVisible();
    const url = page.url();

    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await otherPage.goto(url);
    await expect(otherPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(otherPage.getByText("You are not watching any pages yet.")).toBeVisible();

    await page.getByText("Use your pages in another browser").click();
    await page.getByRole("button", { name: "Show key" }).click();
    const key = (await page.locator("code.key").textContent()) ?? "";
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);

    await otherPage.getByText("Use your pages in another browser").click();
    await otherPage.getByLabel("Open the pages of another key").fill("not a key");
    await otherPage.getByRole("button", { name: "Switch key" }).click();
    await expect(otherPage.getByRole("alert")).toContainText("not a Fineprint key");
    await otherPage.getByLabel("Open the pages of another key").fill(key);
    await otherPage.getByRole("button", { name: "Switch key" }).click();
    await expect(otherPage.getByRole("button", { name: /Private page/ })).toBeVisible();
    await other.close();
  });

  test("works with the keyboard alone", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Page address")).toBeFocused();
    await page.keyboard.type("https://keyboard.example.com/pricing");
    await page.keyboard.press("Enter");
    await expect(detail(page).getByRole("heading", { name: "keyboard.example.com" })).toBeFocused();
    await expect(detail(page).getByText("No changes yet")).toBeVisible();
  });
});
