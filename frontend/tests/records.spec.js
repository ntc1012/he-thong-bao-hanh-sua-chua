import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("reception maintains customer profiles and receives a returning device", async ({
  page,
  request,
}) => {
  const unique = randomUUID().slice(0, 8);
  const login = await request.post("/api/auth/login", {
    data: { username: "reception", password: process.env.RECEPTION_PASSWORD },
  });
  const { token } = await login.json();
  const headers = { authorization: "Bearer " + token };
  async function capture(path) {
    await page.evaluate(() => {
      document.activeElement?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.screenshot({ path, fullPage: true });
  }
  async function create(path, data) {
    const response = await request.post("/api" + path, { headers, data });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  }
  const customer = await create("/customers", {
    name: "Hồ sơ " + unique,
    phone: "0901234567",
  });
  const other = await create("/customers", {
    name: "Khác " + unique,
    phone: "0907654321",
  });
  const device = await create("/devices", {
    customer_id: customer.id,
    name: "Laptop " + unique,
    brand: "Profile",
    serial: "PROFILE-" + unique,
    purchase_date: "2026-01-01",
  });
  await create("/devices", {
    customer_id: other.id,
    name: "Máy khác " + unique,
    brand: "Profile",
    serial: "OTHER-" + unique,
    purchase_date: "2026-01-01",
  });
  const ticket = await create("/tickets", {
    customer_id: customer.id,
    device_id: device.id,
    issue: "Không lên nguồn " + unique,
  });
  await page.goto("/");
  await page.evaluate(
    (value) => sessionStorage.setItem("repair.token", value),
    token,
  );
  await page.reload();
  await page
    .getByRole("link", { name: "Khách hàng & thiết bị", exact: true })
    .click();
  const customersResponse = await request.get("/api/customers", { headers });
  const customerCount = (await customersResponse.json()).length;
  await expect(
    page.getByRole("table", { name: "Danh bạ khách hàng" }).getByRole("row"),
  ).toHaveCount(Math.min(15, customerCount) + 1);
  if (customerCount > 15) {
    await page.getByRole("button", { name: "Trang sau", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Phân trang khách hàng" })).toContainText("Trang 2 /");
  } else {
    await expect(page.getByRole("button", { name: "Trang sau", exact: true })).toBeDisabled();
  }
  await capture("test-results/customers-desktop.png");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await capture("test-results/customers-mobile.png");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByLabel("Tìm khách hàng hoặc thiết bị").fill("khong-khop-" + unique);
  await page.getByRole("button", { name: "Thêm khách hàng", exact: true }).click();
  await page.getByLabel("Họ và tên", { exact: true }).fill("Tạo từ danh bạ " + unique);
  await page.getByLabel("Số điện thoại", { exact: true }).fill("0901122334");
  await page.getByRole("button", { name: "Tạo hồ sơ khách hàng", exact: true }).click();
  await expect(page.getByRole("link", { name: "Tạo từ danh bạ " + unique, exact: true })).toBeVisible();
  await expect(page.getByLabel("Tìm khách hàng hoặc thiết bị")).toHaveValue("");
  await page.getByLabel("Tìm khách hàng hoặc thiết bị").fill(device.serial);
  await page.getByRole("link", { name: customer.name, exact: true }).click();
  await expect(
    page.getByRole("heading", { name: customer.name, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Máy khác " + unique, { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Sửa thông tin khách hàng" }).click();
  await page.getByLabel("Họ và tên", { exact: true }).fill("Đã sửa " + unique);
  await page.getByLabel("Email", { exact: true }).fill("profile@example.com");
  await page.getByRole("button", { name: "Lưu hồ sơ khách hàng" }).click();
  await expect(
    page.getByRole("heading", { name: "Đã sửa " + unique }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Sửa thiết bị " + device.serial })
    .click();
  await page
    .getByLabel("Tên thiết bị", { exact: true })
    .fill("Laptop đã sửa " + unique);
  await page.getByLabel("Serial", { exact: true }).fill("OTHER-" + unique);
  await page.getByRole("button", { name: "Lưu thay đổi thiết bị" }).click();
  await expect(page.getByRole("alert")).toContainText("đã tồn tại");
  await page.getByLabel("Serial", { exact: true }).fill(device.serial);
  await page.getByRole("button", { name: "Lưu thay đổi thiết bị" }).click();
  await expect(
    page.getByRole("heading", { name: "Laptop đã sửa " + unique }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Kiểm tra bảo hành", exact: true })
    .click();
  await expect(
    page.getByText("Hãng chưa có chính sách bảo hành", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Đăng ký thiết bị", exact: true })
    .click();
  await page
    .getByLabel("Tên thiết bị", { exact: true })
    .fill("Máy thứ hai " + unique);
  await page.getByLabel("Hãng", { exact: true }).fill("Profile");
  await page.getByLabel("Serial", { exact: true }).fill("SECOND-" + unique);
  await page.getByLabel("Ngày mua", { exact: true }).fill("2026-01-01");
  await page
    .getByRole("button", { name: "Đăng ký thiết bị", exact: true })
    .last()
    .click();
  await expect(
    page.getByRole("heading", { name: "Máy thứ hai " + unique }),
  ).toBeVisible();
  const devicesResponse = await request.get("/api/devices", { headers });
  const second = (await devicesResponse.json()).find(
    (row) => row.serial === "SECOND-" + unique,
  );
  await page
    .getByLabel("Lọc lịch sử theo thiết bị")
    .selectOption(String(second.id));
  await expect(
    page.getByText("Chưa có lần tiếp nhận phù hợp.", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Lọc lịch sử theo thiết bị")
    .selectOption(String(device.id));
  await expect(
    page.getByRole("link", { name: "Mở phiếu " + ticket.id, exact: true }),
  ).toBeVisible();
  await capture("test-results/profile-desktop.png");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await capture("test-results/profile-mobile.png");
  await page
    .getByRole("link", { name: "Tiếp nhận lại " + device.serial })
    .click();
  await expect(page.getByLabel("Hồ sơ khách hàng")).toHaveValue(
    String(customer.id),
  );
  await expect(page.getByLabel("Thiết bị của khách")).toHaveValue(
    String(device.id),
  );
  await page.getByLabel("Mô tả lỗi").fill("Tái kiểm tra " + unique);
  await page.getByRole("button", { name: "Tạo phiếu tiếp nhận" }).click();
  await expect(page).toHaveURL(/#\/tickets\/\d+$/);
  const saved = await request.get("/api/customers/" + customer.id, { headers });
  expect((await saved.json()).name).toBe("Đã sửa " + unique);
});
