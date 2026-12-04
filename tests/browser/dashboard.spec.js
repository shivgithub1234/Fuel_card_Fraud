import { test, expect } from "@playwright/test";
test("Dashboard filters, evidence map and chart, reviews, reruns and activity", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Every litre accounted for." }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /View evidence for purchase/ }),
  ).toHaveCount(10);
  await page.screenshot({ path: "artifacts/dashboard.png", fullPage: true });
  await page
    .getByLabel("Rule", { exact: true })
    .selectOption("location_mismatch");
  await expect(
    page.getByRole("button", { name: /View evidence for purchase/ }),
  ).toHaveCount(2);
  await page
    .getByRole("button", { name: /View evidence for purchase/ })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Location evidence" }),
  ).toBeVisible();
  await expect(page.locator(".leaflet-container")).toBeVisible();
  await expect(page.locator(".recharts-surface")).toBeVisible();
  await page.screenshot({ path: "artifacts/evidence.png", fullPage: true });
  await page
    .getByRole("button", { name: "Confirm exception", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Confirmed", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Status", { exact: true }).selectOption("confirmed");
  await expect(
    page.getByRole("button", { name: /View evidence for purchase/ }),
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "Run detection", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Detection complete");
  await expect(
    page.getByRole("button", { name: /View evidence for purchase/ }),
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "Detection runs", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Recent detection runs" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("Mobile layout keeps controls usable without page overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Every litre accounted for." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /View evidence for purchase/ })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close evidence" }).click();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.screenshot({ path: "artifacts/mobile.png", fullPage: true });
});
