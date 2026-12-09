import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("technician draft, staff review, customer decision and version history", async ({
  browser,
}) => {
  test.skip(
    process.env.ALLOW_TEST_DATA !== "1" ||
      process.env.E2E_BASE_URL !== "http://127.0.0.1:15173",
    "Requires isolated quote fixtures",
  );
  const fixture = JSON.parse(
    readFileSync("../.local-data/quote-test-fixtures.json", "utf8"),
  );
  async function login(username, password) {
    const context = await browser.newContext({
      baseURL: process.env.E2E_BASE_URL,
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    await page.goto("/#/login");
    await page.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await page
      .getByRole("button", { name: "Đăng xuất", exact: true })
      .waitFor();
    await page.goto("/#/tickets/" + fixture.ticket.id);
    return { page, context };
  }
  const tech = await login(fixture.tech.username, fixture.tech.password);
  await tech.page
    .getByLabel("Linh kiện 1", { exact: true })
    .selectOption(String(fixture.part.id));
  await tech.page
    .getByRole("button", { name: "Thêm tiền công", exact: true })
    .click();
  await tech.page
    .getByLabel("Nội dung 2", { exact: true })
    .fill("Kiểm tra và thay thế");
  await tech.page.getByLabel("Đơn giá 2 (đ)", { exact: true }).fill("150000");
  await tech.page
    .getByRole("button", { name: "Lưu bản nháp", exact: true })
    .click();
  await expect(
    tech.page.getByText("Bản nháp nội bộ", { exact: true }),
  ).toBeVisible();
  await expect(
    tech.page.getByRole("button", { name: "Phát hành báo giá", exact: true }),
  ).toHaveCount(0);
  await tech.page.screenshot({
    path: "test-results/quote-technician.png",
    fullPage: true,
  });
  await tech.page.setViewportSize({ width: 390, height: 844 });
  expect(
    await tech.page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await tech.page.screenshot({
    path: "test-results/quote-editor-mobile.png",
    fullPage: true,
  });
  const staff = await login("reception", process.env.RECEPTION_PASSWORD);
  await staff.page
    .getByRole("button", { name: "Phát hành báo giá", exact: true })
    .click();
  await expect(
    staff.page.getByText("Chờ khách duyệt", { exact: true }),
  ).toBeVisible();
  const customer = await login(
    fixture.customerUser.username,
    fixture.customerUser.password,
  );
  await expect(
    customer.page.getByText("270.000 ₫", { exact: true }).first(),
  ).toBeVisible();
  await customer.page
    .getByRole("button", { name: "Đồng ý báo giá", exact: true })
    .click();
  await expect(
    customer.page.getByText("Đã duyệt", { exact: true }),
  ).toBeVisible();
  await staff.page.reload();
  await staff.page
    .getByRole("button", { name: "Lập báo giá bổ sung", exact: true })
    .click();
  await staff.page
    .getByLabel("Linh kiện 1", { exact: true })
    .selectOption(String(fixture.part.id));
  await staff.page
    .getByRole("button", { name: "Phát hành báo giá", exact: true })
    .click();
  await expect(
    staff.page.getByLabel("Phiên bản báo giá", { exact: true }),
  ).toBeVisible();
  await customer.page.reload();
  await customer.page
    .getByRole("button", { name: "Từ chối báo giá", exact: true })
    .click();
  await expect(
    customer.page.getByText("Đã từ chối", { exact: true }),
  ).toBeVisible();
  await customer.page
    .getByLabel("Phiên bản báo giá", { exact: true })
    .selectOption({ index: 1 });
  await expect(
    customer.page.getByRole("cell", {
      name: "Kiểm tra và thay thế Tiền công",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    customer.page.getByRole("button", { name: "Đồng ý báo giá", exact: true }),
  ).toHaveCount(0);
  await staff.page.reload();
  await staff.page
    .getByRole("heading", { name: "Báo giá", exact: true })
    .waitFor();
  await staff.page.screenshot({
    path: "test-results/quote-history-desktop.png",
    fullPage: true,
  });
  for (const width of [768, 390, 320]) {
    await staff.page.setViewportSize({ width, height: 900 });
    expect(
      await staff.page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  }
  await staff.page.screenshot({
    path: "test-results/quote-history-mobile.png",
    fullPage: true,
  });
  for (const session of [tech, staff, customer]) await session.context.close();
});
