import { test, expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

test("staff reassigns a repairing ticket and cancels it with a once-only stock return", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.E2E_BASE_URL !== "http://127.0.0.1:15173" ||
      !existsSync("../.local-data/p0-test-fixtures.json"),
    "Run the isolated P0 integration setup first.",
  );
  const { uiTicket, other, part } = JSON.parse(
    readFileSync("../.local-data/p0-test-fixtures.json", "utf8"),
  );
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const compose = (...args) =>
    execFileSync(
      "C:/Users/Admin/AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe",
      [
        "compose",
        "--project-directory",
        root,
        "--env-file",
        join(root, ".local-data/p0-test.env"),
        "-p",
        "repair-system-p0-test",
        "-f",
        join(root, "docker-compose.yml"),
        ...args,
      ],
      { stdio: "pipe" },
    );
  const login = await request.post("/api/auth/login", {
    data: { username: "admin", password: process.env.ADMIN_PASSWORD },
  });
  const { token } = await login.json(),
    headers = { authorization: "Bearer " + token };
  const before = (
    await (await request.get("/api/parts", { headers })).json()
  ).find((row) => row.id === part.id).stock;
  await page.goto("/");
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill("admin");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(process.env.ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page
    .getByRole("heading", { name: "Phiếu sửa chữa", exact: true })
    .waitFor();
  await page.goto("/#/tickets/" + uiTicket.id);
  await page
    .getByLabel("Kỹ thuật viên", { exact: true })
    .selectOption(String(other.id));
  await page
    .getByLabel("Lý do phân công lại", { exact: true })
    .fill("Chuyển ca, tiếp tục xử lý theo chẩn đoán đã lưu.");
  compose("pause", "technician-service");
  try {
    await page
      .getByRole("button", { name: "Lưu phân công", exact: true })
      .click();
    await expect(
      page.getByText(
        "Yêu cầu phân công đã được ghi nhận. Vui lòng chờ hoàn tất bàn giao trước khi tiếp tục xử lý phiếu.",
        { exact: true },
      ),
    ).toBeVisible({ timeout: 30000 });
    await capture("p0-assignment-pending-desktop");
  } finally {
    compose("unpause", "technician-service");
  }
  await expect(
    page.getByText("Chuyển ca, tiếp tục xử lý theo chẩn đoán đã lưu.", {
      exact: true,
    }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel("Kỹ thuật viên", { exact: true })).toHaveValue(
    String(other.id),
  );
  async function capture(name) {
    await page.evaluate(() => {
      document.activeElement?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.screenshot({
      path: "test-results/" + name + ".png",
      fullPage: true,
    });
  }
  await capture("p0-reassign-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await capture("p0-reassign-mobile");
  await page
    .locator("summary")
    .filter({ hasText: "Hủy phiếu sửa chữa" })
    .click();
  await page
    .getByLabel("Lý do hủy", { exact: true })
    .fill("Khách thay đổi nhu cầu, đồng ý nhận lại máy.");
  compose("stop", "parts-service");
  try {
    await page
      .getByRole("button", { name: "Xác nhận hủy phiếu", exact: true })
      .click();
    await expect(page.locator(".heading-actions .status")).toHaveText(
      "Đang hủy phiếu",
      { timeout: 30000 },
    );
    await expect(
      page.getByText("Đang chờ kết nối lại dịch vụ kho để cập nhật báo giá.", {
        exact: true,
      }),
    ).toBeVisible();
    await capture("p0-cancellation-pending-mobile");
  } finally {
    compose("start", "parts-service");
  }
  await expect(page.locator(".heading-actions .status")).toHaveText("Đã hủy", {
    timeout: 30000,
  });
  await expect(page.getByText("Đã hủy báo giá", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Xác nhận hủy phiếu", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await capture("p0-cancelled-mobile");
  const after = (
    await (await request.get("/api/parts", { headers })).json()
  ).find((row) => row.id === part.id).stock;
  expect(after).toBe(before + 2);
});
