import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
test("forced password change and administrator account lifecycle", async ({
  browser,
}) => {
  test.skip(
    process.env.ALLOW_TEST_DATA !== "1" ||
      process.env.E2E_BASE_URL !== "http://127.0.0.1:15173",
    "Isolated account fixtures required",
  );
  const { user } = JSON.parse(
    readFileSync("../.local-data/auth-test-fixtures.json", "utf8"),
  );
  async function context() {
    const context = await browser.newContext({
      baseURL: process.env.E2E_BASE_URL,
      viewport: { width: 1440, height: 1000 },
    });
    return { context, page: await context.newPage() };
  }
  async function login(page, username, password) {
    await page.goto("/");
    await page.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  }
  const employee = await context();
  await login(employee.page, user.username, user.password);
  await expect(
    employee.page.getByRole("heading", {
      name: "Đổi mật khẩu bắt buộc",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    employee.page.getByRole("link", { name: "Phiếu được giao", exact: true }),
  ).toHaveCount(0);
  await employee.page.reload();
  await expect(
    employee.page.getByRole("heading", {
      name: "Đổi mật khẩu bắt buộc",
      exact: true,
    }),
  ).toBeVisible();
  await employee.page.setViewportSize({ width: 1440, height: 1000 });
  await employee.page.screenshot({path:'test-results/account-password-desktop.png',fullPage:true});
  await employee.page.setViewportSize({ width: 390, height: 844 });
  await employee.page.screenshot({
    path: "test-results/account-password-mobile.png",
    fullPage: true,
  });
  const password = randomUUID();
  await employee.page
    .getByLabel("Mật khẩu hiện tại", { exact: true })
    .fill(user.password);
  await employee.page
    .getByLabel("Mật khẩu mới", { exact: true })
    .fill(password);
  await employee.page
    .getByLabel("Nhập lại mật khẩu mới", { exact: true })
    .fill("not-matching");
  await employee.page
    .getByRole("button", { name: "Lưu mật khẩu mới", exact: true })
    .click();
  await expect(employee.page.getByRole("alert")).toContainText("không khớp");
  await employee.page
    .getByLabel("Nhập lại mật khẩu mới", { exact: true })
    .fill(password);
  await employee.page
    .getByRole("button", { name: "Lưu mật khẩu mới", exact: true })
    .click();
  await expect(
    employee.page.getByRole("link", { name: "Tài khoản của tôi", exact: true }),
  ).toBeVisible();
  await employee.page
    .getByRole("link", { name: "Tài khoản của tôi", exact: true })
    .click();
  await expect(
    employee.page.getByRole("heading", {
      name: "Tài khoản của tôi",
      exact: true,
    }),
  ).toBeVisible();
  const admin = await context();
  await login(admin.page, "admin", process.env.ADMIN_PASSWORD);
  await admin.page
    .getByRole("link", { name: "Quản lý hệ thống", exact: true })
    .click();
  await admin.page
    .getByLabel("Tìm tài khoản", { exact: true })
    .fill(user.username);
  async function manage() {
    await admin.page
      .getByRole("button", {
        name: "Quản lý tài khoản " + user.username,
        exact: true,
      })
      .click();
  }
  await manage();
  await admin.page
    .getByLabel("Vai trò tài khoản", { exact: true })
    .selectOption("RECEPTION");
  await admin.page
    .getByRole("button", { name: "Lưu quyền truy cập", exact: true })
    .click();
  await expect(
    admin.page.getByLabel("Vai trò tài khoản", { exact: true }),
  ).toHaveValue("RECEPTION");
  await employee.page.reload();
  await expect(
    employee.page.getByRole("button", { name: "Đăng nhập", exact: true }),
  ).toBeVisible();
  await login(employee.page, user.username, password);
  await expect(
    employee.page
      .getByRole("link", { name: "Tiếp nhận thiết bị", exact: true })
      .first(),
  ).toBeVisible();
  await admin.page
    .getByLabel("Trạng thái tài khoản", { exact: true })
    .selectOption("locked");
  await admin.page
    .getByRole("button", { name: "Lưu quyền truy cập", exact: true })
    .click();
  await expect(
    admin.page.getByLabel("Trạng thái tài khoản", { exact: true }),
  ).toHaveValue("locked");
  await employee.page.reload();
  await login(employee.page, user.username, password);
  await expect(employee.page.getByRole("alert")).toContainText("bị khóa");
  await admin.page
    .getByLabel("Trạng thái tài khoản", { exact: true })
    .selectOption("active");
  await admin.page
    .getByRole("button", { name: "Lưu quyền truy cập", exact: true })
    .click();
  await expect(
    admin.page.getByLabel("Trạng thái tài khoản", { exact: true }),
  ).toHaveValue("active");
  await login(employee.page, user.username, password);
  await expect(
    employee.page.getByRole("button", { name: "Đăng xuất", exact: true }),
  ).toBeVisible();
  await admin.page
    .getByText("Thu hồi phiên đăng nhập", { exact: true })
    .click();
  await admin.page
    .getByRole("button", { name: "Xác nhận thu hồi tất cả phiên", exact: true })
    .click();
  await employee.page.reload();
  await expect(
    employee.page.getByRole("button", { name: "Đăng nhập", exact: true }),
  ).toBeVisible();
  await admin.page.locator('summary').filter({hasText:/^Đặt lại mật khẩu$/}).click();
  const temporary = randomUUID();
  await admin.page
    .getByLabel("Mật khẩu tạm thời", { exact: true })
    .fill(temporary);
  await admin.page
    .getByRole("button", { name: "Đặt lại mật khẩu", exact: true })
    .click();
  await expect(
    admin.page.getByText("Phải đổi mật khẩu", { exact: true }).first(),
  ).toBeVisible();
  await admin.page.screenshot({
    path: "test-results/account-management-desktop.png",
    fullPage: true,
  });
  for (const width of [768, 390, 320]) {
    await admin.page.setViewportSize({ width, height: 900 });
    expect(
      await admin.page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  }
  await admin.page.screenshot({
    path: "test-results/account-management-mobile.png",
    fullPage: true,
  });
  await login(employee.page, user.username, temporary);
  await expect(
    employee.page.getByRole("heading", {
      name: "Đổi mật khẩu bắt buộc",
      exact: true,
    }),
  ).toBeVisible();
  await employee.context.close();
  await admin.context.close();
});
