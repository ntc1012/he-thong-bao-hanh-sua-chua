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
    const token = await page.evaluate(() => sessionStorage.getItem('repair.token'));
    const get = async (path) => {
      const response = await fetch('http://127.0.0.1:5173/api' + path, { headers: { authorization: 'Bearer ' + token } });
      assert(response.ok, 'Read-only API access failed: ' + path);
      return response.json();
    };
    if (username === 'admin') {
      await page.getByRole('link', { name: 'Mở phiếu 48', exact: true }).waitFor();
      assert.equal(await page.locator('.ticket-table tbody tr').count(), (await get('/tickets')).length);
      await page.screenshot({ path: 'frontend/test-results/operational-dashboard.png', fullPage: true });
      await page.getByRole('link', { name: 'Quản lý hệ thống', exact: true }).click();
      await page.getByRole('cell', { name: 'kt.nguyenminh', exact: true }).waitFor();
      assert.equal(await page.getByRole('cell').filter({ hasText: /^(ui_tech_|tech_[a-f0-9-]{36})/ }).count(), 0);
    } else {
      const ticketId = username.startsWith('kt.') ? 48 : state.tickets.asus.id;
      const ticket = await get('/tickets/' + ticketId);
      await page.getByRole('link', { name: 'Mở phiếu ' + ticketId, exact: true }).click();
      await page.getByRole('heading', { name: 'Phiếu #' + ticketId, exact: true }).waitFor();
      if (username.startsWith('kt.')) {
        const next = ticket.actions?.transitions.find((status) => status !== 'CANCELLED');
        const action = { DIAGNOSING: 'Bắt đầu chẩn đoán', REPAIRING: 'Bắt đầu sửa chữa', DONE: 'Hoàn tất sửa chữa' }[next];
        if (action) await page.getByRole('button', { name: action, exact: true }).waitFor();
        else if (ticket.status === 'DIAGNOSING' && !ticket.assignment_pending) await page.getByRole('button', { name: 'Lưu chẩn đoán', exact: true }).waitFor();
        else await page.locator('.heading-actions .status').waitFor();
      } else if (ticket.status === 'QUOTED' && !ticket.assignment_pending) {
        await page.getByRole('button', { name: 'Đồng ý báo giá', exact: true }).waitFor();
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS operational browser access:', username);
  }
} finally {
  await browser.close();
}
