import { expect, test } from "@playwright/test";
import { addWatch, detail, openApp } from "./helpers";

test("offers a private feed that lists detected changes", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page);
  // No pages, no feed: the panel only appears once there is something to follow.
  await expect(page.getByText("Get changes in a feed reader or Slack")).toHaveCount(0);

  await addWatch(page, "https://feed-demo.example.com/pricing", "Feed demo");
  const panel = detail(page);
  await expect(panel.getByText("No changes yet")).toBeVisible();
  await panel.getByRole("button", { name: "Check now" }).click();
  await expect(panel.locator("article.change")).toHaveCount(1);

  await page.getByText("Get changes in a feed reader or Slack").click();
  const field = page.getByLabel("Your feed address");
  await expect(field).toHaveValue(/^http:\/\/127\.0\.0\.1:\d+\/feed\?token=[0-9a-f]{64}$/);
  await page.getByRole("button", { name: "Copy feed address" }).click();
  await expect(page.getByText("Feed address copied.")).toBeVisible();

  const response = await page.request.get(await field.inputValue());
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/atom+xml; charset=utf-8");
  const xml = await response.text();
  expect(xml).toContain("[Synthetic] Feed demo: $20 → $25 (up 25%)");
  expect(xml.match(/<entry>/g)).toHaveLength(1);

  // A comparison with an archived copy is history, not news: it stays out of the feed.
  await panel.getByRole("button", { name: "Compare" }).click();
  await expect(panel.locator("article.change")).toHaveCount(2);
  const after = await (await page.request.get(await field.inputValue())).text();
  expect(after.match(/<entry>/g)).toHaveLength(1);
});
