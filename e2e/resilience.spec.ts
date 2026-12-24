import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";

test("explains a lost connection and finishes the queued action once it is back", async ({ page }) => {
  let cut = false;
  const open: Array<{ close: () => Promise<void> }> = [];
  // The Convex client talks to the backend over one WebSocket; route it so the test can cut it.
  await page.routeWebSocket(/:3210\//, (ws) => {
    if (cut) {
      void ws.close();
      return;
    }
    ws.connectToServer();
    open.push(ws);
  });
  await openApp(page);

  cut = true;
  await Promise.all(open.map((ws) => ws.close()));
  await page.getByLabel("Page address").fill("https://offline.example.com/pricing");
  await page.getByRole("button", { name: "Start watching" }).click();
  await expect(page.getByText(/Connection lost\. Reconnecting/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Adding…" })).toBeDisabled();
  // Start typing the next page while the first add waits for the connection.
  await page.getByLabel("Page address").fill("https://next.example.com/terms");

  cut = false;
  await expect(page.getByText(/Connection lost/)).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /offline\.example\.com/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Start watching" })).toBeEnabled();
  // The queued add finished without wiping what was typed in the meantime.
  await expect(page.getByLabel("Page address")).toHaveValue("https://next.example.com/terms");
});

test("works when the browser blocks storage and clipboard access", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new Error("blocked");
    };
    Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
  });
  await openApp(page);
  await page.getByText("Use your pages in another browser").click();
  await expect(page.getByText(/blocking storage/)).toBeVisible();
  await page.getByRole("button", { name: "Copy my key" }).click();
  await expect(page.getByText("Copying failed. Select the key below and copy it.")).toBeVisible();
  await expect(page.locator("code.key")).toHaveText(/^[A-Za-z0-9_-]{43}$/);
});
