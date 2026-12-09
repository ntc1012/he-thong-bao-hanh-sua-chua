import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
test("administrator receives, counts, edits and archives inventory with supplier records", async ({
  page,
}) => {
  test.skip(
    process.env.ALLOW_TEST_DATA !== "1" ||
      process.env.E2E_BASE_URL !== "http://127.0.0.1:15173",
    "Requires isolated stock fixtures",
  );
  const { part, suffix } = JSON.parse(
    readFileSync("../.local-data/inventory-test-fixtures.json", "utf8"),
  );
  async function capture(path) {
    await page.evaluate(async () => {
      document.activeElement?.blur();
      scrollTo(0, 0);
      await document.fonts.ready;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
    await page.screenshot({ path, fullPage: true });
  }
  await page.goto("/");
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill("admin");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(process.env.ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page
    .getByRole("link", { name: "Quản lý hệ thống", exact: true })
    .click();
  await page.getByRole("button", { name: "Linh kiện", exact: true }).click();
  await page.getByLabel("Tìm linh kiện", { exact: true }).fill(part.sku);
  await page
    .getByRole("button", {
      name: "Chi tiết linh kiện " + part.name,
      exact: true,
    })
    .click();
  const detail = page.locator(".inventory-detail");
  await expect(
    detail.getByText("Tồn hiện tại: 4", { exact: true }),
  ).toBeVisible();
  await detail.getByLabel("Số lượng nhập", { exact: true }).fill("3");
  await detail.getByLabel("Đơn giá nhập (đ)", { exact: true }).fill("45000");
  await detail
    .getByLabel("Lý do biến động", { exact: true })
    .fill("Nhập theo phiếu giao hàng");
  await detail
    .getByRole("button", { name: "Ghi nhận nhập kho", exact: true })
    .click();
  await expect(
    detail.getByText("Tồn hiện tại: 7", { exact: true }),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Kiểm kê", exact: true }).click();
  await detail.getByLabel("Số lượng kiểm đếm", { exact: true }).fill("6");
  await detail
    .getByLabel("Lý do biến động", { exact: true })
    .fill("Kiểm kê cuối ca");
  await detail
    .getByRole("button", { name: "Ghi nhận kiểm kê", exact: true })
    .click();
  await expect(
    detail.getByText("Tồn hiện tại: 6", { exact: true }),
  ).toBeVisible();
  await detail.getByLabel("Giá bán (đ)", { exact: true }).fill("130000");
  await detail
    .getByRole("button", { name: "Lưu thay đổi linh kiện", exact: true })
    .click();
  await expect(detail.getByLabel("Giá bán (đ)", { exact: true })).toHaveValue(
    "130000",
  );
  await expect(
    detail.getByRole("cell").filter({ hasText: "Nhập theo phiếu giao hàng" }),
  ).toBeVisible();
  await capture("test-results/inventory-desktop.png");
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  }
  await capture("test-results/inventory-mobile.png");
  await detail
    .getByLabel("Trạng thái linh kiện", { exact: true })
    .selectOption("archived");
  await detail
    .getByRole("button", { name: "Lưu thay đổi linh kiện", exact: true })
    .click();
  await expect(
    detail.getByLabel("Trạng thái linh kiện", { exact: true }),
  ).toHaveValue("archived");
  await page
    .getByLabel("Lọc linh kiện", { exact: true })
    .selectOption("archived");
  await expect(
    page.getByRole("button", {
      name: "Chi tiết linh kiện " + part.name,
      exact: true,
    }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Nhà cung cấp", exact: true }).click();
  const name = "Nhà cung cấp UI " + suffix;
  await page.getByLabel("Tên nhà cung cấp", { exact: true }).fill(name);
  await page
    .getByLabel("Điện thoại nhà cung cấp", { exact: true })
    .fill("0901234567");
  await page
    .getByRole("button", { name: "Lưu nhà cung cấp", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Sửa nhà cung cấp " + name, exact: true })
    .click();
  await page
    .getByLabel("Điện thoại nhà cung cấp", { exact: true })
    .fill("0907654321");
  await page
    .getByRole("button", { name: "Cập nhật nhà cung cấp", exact: true })
    .click();
  await expect(
    page.getByLabel("Điện thoại nhà cung cấp", { exact: true }),
  ).toHaveValue("0907654321");
  await capture("test-results/suppliers-desktop.png");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await capture("test-results/suppliers-mobile.png");
});
