import { chromium } from '../frontend/node_modules/@playwright/test/index.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

// Read-only browser verification: never creates customers, tickets or test accounts.
const accounts = JSON.parse(readFileSync('.local-data/accounts.json', 'utf8'));
const state = JSON.parse(readFileSync('.local-data/operational-data.json', 'utf8'));
const browser = await chromium.launch({ headless: true });
mkdirSync('frontend/test-results', { recursive: true });
try {
  for (const username of ['admin', 'kt.nguyenminh', 'kh.lethuha']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('http://127.0.0.1:5173');
    await page.getByLabel('Tên đăng nhập', { exact: true }).fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(username === 'admin' ? process.env.ADMIN_PASSWORD : accounts[username].password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByRole('heading', { name: username === 'admin' ? 'Phiếu sửa chữa' : username.startsWith('kt.') ? 'Phiếu được giao' : 'Phiếu của tôi', exact: true }).waitFor();
    if (username === 'admin') {
      await page.getByRole('link', { name: 'Mở phiếu 48', exact: true }).waitFor();
      assert.equal(await page.locator('.ticket-table tbody tr').count(), 9);
      await page.screenshot({ path: 'frontend/test-results/operational-dashboard.png', fullPage: true });
      await page.getByRole('link', { name: 'Quản lý hệ thống', exact: true }).click();
      await page.getByRole('cell', { name: 'kt.nguyenminh', exact: true }).waitFor();
      assert.equal(await page.getByRole('cell').filter({ hasText: /^(ui_tech_|tech_[a-f0-9-]{36})/ }).count(), 0);
    } else {
      const ticketId = username.startsWith('kt.') ? 48 : state.tickets.asus.id;
      await page.getByRole('link', { name: 'Mở phiếu ' + ticketId, exact: true }).click();
      await page.getByRole('heading', { name: 'Phiếu #' + ticketId, exact: true }).waitFor();
      if (username.startsWith('kt.')) await page.getByRole('button', { name: 'Bắt đầu chẩn đoán', exact: true }).waitFor();
      else await page.getByRole('button', { name: 'Đồng ý báo giá', exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS operational browser access:', username);
  }
} finally {
  await browser.close();
}
