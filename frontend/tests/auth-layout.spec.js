import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("reference layout adapts and customer registration still works", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.locator(".auth-illustration")).toBeVisible();
  expect(await page.locator(".auth-illustration").evaluate((image) => image.complete && image.naturalWidth > 0)).toBeTruthy();
  const shell = await page.locator(".auth-shell").boundingBox();
  expect(shell.x).toBeGreaterThan(0);
  expect(shell.width).toBeLessThan(1440);
  await page.screenshot({ path: "test-results/auth-login-desktop.png", fullPage: true });
  for (const register of [false, true]) {
    if (register) await page.getByRole("button", { name: "Tạo tài khoản khách hàng", exact: true }).click();
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width === 768 ? 600 : 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      await expect(page.getByLabel("Tên đăng nhập", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: register ? "Tạo tài khoản" : "Đăng nhập", exact: true })).toBeVisible();
      if (width === 1440 || width === 390) {
        await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo({ top: 0, behavior: "instant" }); });
        await page.screenshot({ path: `test-results/auth-${register ? "register" : "login"}-${width === 1440 ? "desktop" : "mobile"}.png`, fullPage: true });
      }
    }
  }
  const username = "signup_" + randomUUID().slice(0, 8), password = randomUUID();
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Hiện mật khẩu", exact: true }).click();
  await expect(page.getByLabel("Mật khẩu", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ẩn mật khẩu", exact: true }).click();
  await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã tạo tài khoản" })).toBeVisible();
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Tài khoản chưa liên kết");
  expect(errors).toEqual([]);
});
