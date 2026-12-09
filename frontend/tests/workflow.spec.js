import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("forms handle invalid login, account creation, policies and session expiry", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill("admin");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("wrong_password");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Tên đăng nhập hoặc mật khẩu chưa đúng",
  );
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(process.env.ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page
    .getByRole("link", { name: "Quản lý hệ thống", exact: true })
    .click();
  const username = "form_" + randomUUID().slice(0, 8);
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
  const password = randomUUID();
  await page.getByLabel("Mật khẩu ban đầu", { exact: true }).fill(password);
  await page.getByLabel("Vai trò", { exact: true }).selectOption("CUSTOMER");
  await page
    .getByRole("button", { name: "Tạo tài khoản", exact: true })
    .click();
  await expect(
    page.getByRole("row").filter({hasText:username}),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Chính sách bảo hành", exact: true })
    .click();
  const brand = "Policy " + randomUUID().slice(0, 8);
  await page.getByLabel("Hãng thiết bị", { exact: true }).fill(brand);
  await page.getByLabel("Thời hạn (tháng)", { exact: true }).fill("18");
  await page
    .getByRole("button", { name: "Lưu chính sách", exact: true })
    .click();
  await expect(page.getByRole("row").filter({ hasText: brand })).toContainText(
    "18 tháng",
  );
  await page.getByRole("button", { name: "Đăng xuất", exact: true }).click();
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Đổi mật khẩu bắt buộc", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Mật khẩu hiện tại", { exact: true }).fill(password);
  await page
    .getByLabel("Mật khẩu mới", { exact: true })
    .fill(password + "!Changed");
  await page
    .getByLabel("Nhập lại mật khẩu mới", { exact: true })
    .fill(password + "!Changed");
  await page
    .getByRole("button", { name: "Lưu mật khẩu mới", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Tài khoản chưa liên kết",
  );
  await page.evaluate(() =>
    sessionStorage.setItem("repair.token", "expired-token"),
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Đăng nhập", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => sessionStorage.getItem("repair.token")),
  ).toBeNull();
});

test("four roles complete a repair through the React interface", async ({
  browser,
  request,
}) => {
  const unique = randomUUID().slice(0, 8);
  const errors = [];
  const api = async (method, path, body, token) => {
    const result = await request.fetch("/api" + path, {
      method,
      data: body,
      headers: token ? { authorization: "Bearer " + token } : {},
    });
    expect(
      result.ok(),
      method + " " + path + " " + (await result.text()),
    ).toBeTruthy();
    return result.json();
  };
  const login = async (username, password) => {
    const context = await browser.newContext({
      baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:5173",
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    const next = page.getByRole("link", {
      name: "Tra cứu bằng mã",
      exact: true,
    });
    const forced = page.getByRole("heading", {
      name: "Đổi mật khẩu bắt buộc",
      exact: true,
    });
    await expect(next.or(forced)).toBeVisible();
    if (await forced.isVisible()) {
      await page
        .getByLabel("Mật khẩu hiện tại", { exact: true })
        .fill(password);
      await page
        .getByLabel("Mật khẩu mới", { exact: true })
        .fill(password + "!Changed");
      await page
        .getByLabel("Nhập lại mật khẩu mới", { exact: true })
        .fill(password + "!Changed");
      await page
        .getByRole("button", { name: "Lưu mật khẩu mới", exact: true })
        .click();
    }
    await expect(
      page.getByRole("link", { name: "Tra cứu bằng mã" }),
    ).toBeVisible();
    return { page, context };
  };
  const adminToken = (
    await api("POST", "/auth/login", {
      username: "admin",
      password: process.env.ADMIN_PASSWORD,
    })
  ).token;
  const worker = {
    username: "ui_tech_" + unique,
    password: randomUUID(),
    role: "TECHNICIAN",
  };
  await api("POST", "/auth/users", worker, adminToken);
  const owner = {
    username: "ui_owner_" + unique,
    password: randomUUID(),
    role: "CUSTOMER",
  };
  const ownerUser = await api("POST", "/auth/users", owner, adminToken);
  const admin = await login("admin", process.env.ADMIN_PASSWORD);
  await admin.page.getByRole("link", { name: "Quản lý hệ thống" }).click();
  await admin.page
    .getByRole("button", { name: "Linh kiện", exact: true })
    .click();
  await admin.page
    .getByLabel("Tên linh kiện", { exact: true })
    .fill("Linh kiện UI " + unique);
  await admin.page.getByLabel("Đơn giá (đồng)", { exact: true }).fill("250000");
  await admin.page.getByLabel("Số lượng tồn", { exact: true }).fill("3");
  await admin.page
    .getByRole("button", { name: "Lưu linh kiện", exact: true })
    .click();
  await expect(
    admin.page.getByRole("cell", {
      name: "Linh kiện UI " + unique,
      exact: false,
    }),
  ).toBeVisible();
  const reception = await login("reception", process.env.RECEPTION_PASSWORD);
  await reception.page
    .getByRole("main")
    .getByRole("link", { name: "Tiếp nhận thiết bị", exact: true })
    .click();
  await reception.page
    .getByText("Thêm khách hàng mới", { exact: true })
    .click();
  await reception.page
    .getByLabel("Họ và tên", { exact: true })
    .fill("Khách UI " + unique);
  await reception.page
    .getByLabel("Số điện thoại", { exact: true })
    .fill("0900000000");
  await reception.page
    .getByRole("button", { name: "Lưu khách hàng", exact: true })
    .click();
  await expect(
    reception.page.getByLabel("Hồ sơ khách hàng", { exact: true }),
  ).not.toHaveValue("");
  const customerId = Number(
    await reception.page
      .getByLabel("Hồ sơ khách hàng", { exact: true })
      .inputValue(),
  );
  await reception.page
    .getByText("Đăng ký thiết bị mới", { exact: true })
    .click();
  await reception.page
    .getByLabel("Tên thiết bị", { exact: true })
    .fill("Laptop UI " + unique);
  await reception.page
    .getByLabel("Hãng", { exact: true })
    .fill("UI Brand " + unique);
  await reception.page
    .getByLabel("Serial", { exact: true })
    .fill("UI-" + unique);
  await reception.page
    .getByLabel("Ngày mua", { exact: true })
    .fill("2020-01-01");
  await reception.page
    .getByRole("button", { name: "Lưu thiết bị", exact: true })
    .click();
  await expect(
    reception.page.getByLabel("Thiết bị của khách", { exact: true }),
  ).not.toHaveValue("");
  await reception.page.screenshot({
    path: "test-results/intake-desktop.png",
    fullPage: true,
  });
  await reception.page.setViewportSize({ width: 390, height: 844 });
  expect(
    await reception.page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await reception.page.screenshot({
    path: "test-results/intake-mobile.png",
    fullPage: true,
  });
  await reception.page.setViewportSize({ width: 1440, height: 1000 });
  await reception.page
    .getByLabel("Mô tả lỗi", { exact: true })
    .fill("Máy không lên nguồn · kiểm thử giao diện");
  await reception.page
    .getByRole("button", { name: "Tạo phiếu tiếp nhận", exact: true })
    .click();
  await expect(
    reception.page.getByRole("heading", { name: /Phiếu #/ }),
  ).toBeVisible();
  const ticketId = Number(
    (
      await reception.page.getByRole("heading", { name: /Phiếu #/ }).innerText()
    ).split("#")[1],
  );
  const code = await reception.page.locator(".full-code").innerText();
  await reception.page
    .getByLabel("Kỹ thuật viên", { exact: true })
    .selectOption({ label: worker.username });
  await reception.page
    .getByRole("button", { name: "Lưu phân công", exact: true })
    .click();
  await expect(
    reception.page
      .getByLabel("Kỹ thuật viên", { exact: true })
      .locator("option:checked"),
  ).toHaveText(worker.username);
  await admin.page
    .getByRole("button", { name: "Tài khoản & khách hàng", exact: true })
    .click();
  await admin.page
    .getByRole("button", { name: "Làm mới", exact: true })
    .click();
  await expect(
    admin.page
      .getByLabel("Hồ sơ khách hàng", { exact: true })
      .locator('option[value="' + customerId + '"]'),
  ).toHaveCount(1);
  await admin.page
    .getByLabel("Tài khoản khách hàng", { exact: true })
    .selectOption(String(ownerUser.id));
  await admin.page
    .getByLabel("Hồ sơ khách hàng", { exact: true })
    .selectOption(String(customerId));
  await admin.page
    .getByRole("button", { name: "Liên kết hồ sơ", exact: true })
    .click();
  await expect(
    admin.page.getByText("Đã lưu thành công.", { exact: true }),
  ).toBeVisible();
  await admin.page.evaluate(() => scrollTo(0, 0));
  await admin.page.screenshot({
    path: "test-results/management-desktop.png",
    fullPage: true,
  });
  await admin.page.setViewportSize({ width: 390, height: 844 });
  expect(
    await admin.page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await admin.page.screenshot({
    path: "test-results/management-mobile.png",
    fullPage: true,
  });
  await admin.page.setViewportSize({ width: 1440, height: 1000 });
  const tech = await login(worker.username, worker.password);
  await tech.page
    .getByRole("link", { name: "Mở phiếu " + ticketId, exact: true })
    .click();
  await tech.page
    .getByRole("button", { name: "Bắt đầu chẩn đoán", exact: true })
    .click();
  await tech.page
    .getByLabel("Nội dung chẩn đoán", { exact: true })
    .fill("Thay đầu nối nguồn");
  await tech.page
    .getByRole("button", { name: "Lưu chẩn đoán", exact: true })
    .click();
  await expect(
    tech.page.getByText("Thay đầu nối nguồn", { exact: true }),
  ).toBeVisible();
  await reception.page
    .getByRole("button", { name: "Tải lại phiếu", exact: true })
    .click();
  await expect(
    reception.page.getByText("Thay đầu nối nguồn", { exact: true }),
  ).toBeVisible();
  await reception.page
    .getByLabel("Linh kiện 1", { exact: true })
    .selectOption({ label: "Linh kiện UI " + unique + " · 250.000 ₫ · Còn 3" });
  await reception.page
    .getByRole("button", { name: "Phát hành báo giá", exact: true })
    .click();
  await expect(
    reception.page.getByText("Chờ khách duyệt", { exact: true }),
  ).toBeVisible();
  const customer = await login(owner.username, owner.password);
  await customer.page
    .getByRole("link", { name: "Mở phiếu " + ticketId, exact: true })
    .click();
  await expect(
    customer.page.getByText("Thay đầu nối nguồn", { exact: true }),
  ).toBeVisible();
  await customer.page
    .getByRole("button", { name: "Đồng ý báo giá", exact: true })
    .click();
  await expect(
    customer.page.getByText("Đã duyệt", { exact: true }),
  ).toBeVisible();
  await tech.page
    .getByRole("button", { name: "Tải lại phiếu", exact: true })
    .click();
  await tech.page
    .getByRole("button", { name: "Bắt đầu sửa chữa", exact: true })
    .click();
  await tech.page
    .getByLabel("Tiến độ thực hiện", { exact: true })
    .fill("Đã thay linh kiện và kiểm tra nguồn");
  await tech.page
    .getByRole("button", { name: "Ghi tiến độ", exact: true })
    .click();
  await expect(
    tech.page.getByText("Đã thay linh kiện và kiểm tra nguồn", { exact: true }),
  ).toBeVisible();
  await tech.page
    .getByRole("button", { name: "Hoàn tất sửa chữa", exact: true })
    .click();
  await reception.page
    .getByRole("button", { name: "Tải lại phiếu", exact: true })
    .click();
  await reception.page
    .getByRole("button", { name: "Xác nhận trả máy", exact: true })
    .click();
  await expect(
    reception.page
      .locator(".heading-actions")
      .getByText("Đã trả máy", { exact: true }),
  ).toBeVisible();
  await expect(reception.page.locator(".notification").first()).toContainText(
    "Đã tiếp nhận",
  );
  await reception.page.evaluate(() => scrollTo(0, 0));
  await reception.page.screenshot({
    path: "test-results/detail-desktop.png",
    fullPage: true,
  });
  await reception.page.setViewportSize({ width: 390, height: 844 });
  expect(
    await reception.page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await reception.page.screenshot({
    path: "test-results/detail-mobile.png",
    fullPage: true,
  });
  await reception.page.setViewportSize({ width: 1440, height: 1000 });
  await reception.page
    .getByRole("link", { name: "Về danh sách phiếu", exact: true })
    .click();
  await reception.page
    .getByLabel("Tìm phiếu", { exact: true })
    .fill("Laptop UI " + unique);
  await expect(
    reception.page.getByRole("link", {
      name: "Mở phiếu " + ticketId,
      exact: true,
    }),
  ).toBeVisible();
  await reception.page.screenshot({
    path: "test-results/dashboard-desktop.png",
    fullPage: true,
  });
  for (const width of [1024, 768, 390]) {
    await reception.page.setViewportSize({ width, height: 900 });
    expect(
      await reception.page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  }
  await reception.page.screenshot({
    path: "test-results/dashboard-mobile.png",
    fullPage: true,
  });
  const publicContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const track = await publicContext.newPage();
  await track.goto(
    (process.env.E2E_BASE_URL || "http://127.0.0.1:5173") + "/#/track",
  );
  await track.getByLabel("Mã phiếu", { exact: true }).fill(code);
  await track
    .getByRole("button", { name: "Tra cứu phiếu", exact: true })
    .click();
  await expect(track.getByText("Đã trả máy", { exact: true })).toBeVisible();
  await expect(
    track.getByText("Khách UI " + unique, { exact: true }),
  ).toHaveCount(0);
  await customer.page.reload();
  await expect(
    customer.page.getByRole("link", { name: "Phiếu của tôi" }),
  ).toBeVisible();
  await customer.page
    .getByRole("button", { name: "Đăng xuất", exact: true })
    .click();
  await expect(
    customer.page.getByRole("button", { name: "Đăng nhập", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  for (const context of [
    admin.context,
    reception.context,
    tech.context,
    customer.context,
    publicContext,
  ])
    await context.close();
});
