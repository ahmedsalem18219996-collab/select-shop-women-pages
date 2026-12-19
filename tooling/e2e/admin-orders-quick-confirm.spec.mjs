import { test, expect } from '@playwright/test';

test.use({ bypassCSP: true });

// Mock data only: in-memory orders. No real order is touched.
const items = [{ product_title: 'جاكيت تجريبي', product_public_code: 'SS-FIXTURE', quantity: 2,
  line_total_minor: 160000, option_selections: [{ name: 'اللون', value: 'أسود' }, { name: 'المقاس', value: 'M' }] }];
const order = (i, extra = {}) => ({ public_order_code: `ORD-A23456${70 + i}`, short_no: 1040 + i, buyer_name: `عميلة ${i}`,
  buyer_phone: '01000000000', delivery_address: 'شارع تجريبي', delivery_region_label: i === 1 ? 'بورسعيد' : 'القاهرة',
  created_at: `2026-12-15T${String(20 - i).padStart(2, '0')}:00:00.000Z`, status: 'confirmed', stage: 'preparing', status_version: 1,
  payment_method: 'cod', merchandise_subtotal_minor: 160000, shipping_total_minor: 6575, grand_total_minor: 166575,
  item_quantity: 2, items, card_items: items, ...extra });

// Order 1 (newest) and order 9 (last, far down the page) wait for confirmation; the rest are confirmed or cancelled.
async function mock(page, { permissions = ['orders.view', 'orders.manage'], conflict = false } = {}) {
  const orders = Array.from({ length: 9 }, (_, k) => order(k + 1, k === 0 || k === 8 ? { status: 'pending', stage: null } : k === 4 ? { status: 'cancelled', stage: null } : {}));
  const calls = [];
  let conflicts = conflict ? 1 : 0;
  await page.addInitScript(() => sessionStorage.setItem('wa.session', JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600000, email: 'fixture@example.test' })));
  await page.route('**/*', async route => {
    const req = route.request(); const u = new URL(req.url());
    if (!u.pathname.endsWith('/women-admin/call')) return u.hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type' } });
    const { op, args } = req.postDataJSON(); calls.push({ op, args });
    const ok = data => ({ outcome: 'ok', data }); let reply = { outcome: 'unknown_operation' };
    const o = orders.find(x => x.public_order_code === args.code);
    if (op === 'session.get') reply = ok({ role: 'staff', permissions });
    if (op === 'orders.calls_today') reply = ok({ rows: [], hasMore: false });
    if (op === 'orders.list') reply = ok(orders.filter(x => !args.status || x.status === args.status).map(x => ({ ...x })));
    if (op === 'falcon.followup') reply = ok([]);
    if (op === 'orders.transition') {
      // conflict: someone else changed the order first, so the server's version moved on.
      if (conflicts) { conflicts--; o.status_version++; reply = { outcome: 'conflict' }; }
      else if (o.status !== 'pending' || args.version !== o.status_version || args.target !== 'confirmed') reply = { outcome: 'conflict' };
      else { o.status = 'confirmed'; o.status_version++; reply = { outcome: 'changed' }; }
    }
    return route.fulfill({ status: reply.outcome === 'ok' || reply.outcome === 'changed' ? 200 : 409, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
  });
  return { calls, orders };
}
const buttons = (page) => page.locator('[data-quick-confirm]:visible');
const transitions = (calls) => calls.filter(c => c.op === 'orders.transition').map(c => c.args);

test('«تأكيد» shows only on pending orders, and only for staff who may manage orders', async ({ page }) => {
  await mock(page);
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  await expect(buttons(page)).toHaveCount(2);
  expect(await buttons(page).evaluateAll(b => b.map(x => x.dataset.quickConfirm))).toEqual(['ORD-A2345671', 'ORD-A2345679']);
  await page.locator('[data-status="cancelled"]').click();
  await expect(page.locator('#results')).toContainText('عميلة 5');
  await expect(buttons(page)).toHaveCount(0);
});

test('no «تأكيد» without orders.manage', async ({ page }) => {
  await mock(page, { permissions: ['orders.view'] });
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#results')).toContainText('عميلة 1');
  await expect(page.locator('[data-quick-confirm]')).toHaveCount(0);
});

test('the button does not open the order; it confirms only after the message, and the card updates in place', async ({ page }) => {
  const { calls } = await mock(page);
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  const last = page.locator('[data-quick-confirm="ORD-A2345679"]:visible');
  await last.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await last.click();
  const dialog = page.getByRole('dialog', { name: 'تأكيد الطلب #1049' });
  await expect(dialog).toContainText('#1049');
  await expect(dialog).toContainText('جاكيت تجريبي × 2');
  await expect(dialog).toContainText('اللون: أسود');
  await expect(dialog).toContainText('المقاس: M');
  await expect(dialog).toContainText('القاهرة');
  await expect(dialog).toContainText('1,665.75');
  await expect(page).toHaveURL(/#\/orders$/);
  // «إلغاء» closes the message and sends nothing.
  await dialog.getByRole('button', { name: 'إلغاء' }).click();
  await expect(dialog).toHaveCount(0);
  expect(transitions(calls)).toEqual([]);
  await last.click();
  await page.getByRole('dialog', { name: 'تأكيد الطلب #1049' }).getByRole('button', { name: 'تأكيد' }).click();
  await expect(page.locator('[data-quick-confirm="ORD-A2345679"]')).toHaveCount(0);
  expect(transitions(calls)).toEqual([{ code: 'ORD-A2345679', version: 1, target: 'confirmed' }]);
  await expect(page).toHaveURL(/#\/orders$/);
  expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThan(80);
  expect(before).toBeGreaterThan(200);
  await expect(buttons(page)).toHaveCount(1);
});

test('a conflict reloads the list and says so; the next try uses the new version', async ({ page }) => {
  const { calls } = await mock(page, { conflict: true });
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  await page.locator('[data-quick-confirm="ORD-A2345671"]:visible').click();
  await page.getByRole('dialog', { name: 'تأكيد الطلب #1041' }).getByRole('button', { name: 'تأكيد' }).click();
  await expect(page.getByText('الطلب ده اتغيّر من مكان تاني. القايمة اتحدثت، راجعه وأكّد تاني.')).toBeVisible();
  // The page loaded pending + confirmed once; the conflict loads them again.
  await expect.poll(() => calls.filter(c => c.op === 'orders.list' && c.args.status === 'pending').length).toBe(2);
  await page.locator('[data-quick-confirm="ORD-A2345671"]:visible').click();
  await page.getByRole('dialog', { name: 'تأكيد الطلب #1041' }).getByRole('button', { name: 'تأكيد' }).click();
  await expect(page.locator('[data-quick-confirm="ORD-A2345671"]')).toHaveCount(0);
  expect(transitions(calls)).toEqual([{ code: 'ORD-A2345671', version: 1, target: 'confirmed' }, { code: 'ORD-A2345671', version: 2, target: 'confirmed' }]);
});
