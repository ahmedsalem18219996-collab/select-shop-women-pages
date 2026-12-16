import { test, expect } from '@playwright/test';

test.use({ bypassCSP: true });

// Mock data only: an in-memory trash and Falcon ledger. No real order is touched.
const items = [{ product_title: 'جاكيت تجريبي', product_public_code: 'SS-FIXTURE', quantity: 1,
  line_total_minor: 80000, option_selections: [{ name: 'اللون', value: 'أسود' }, { name: 'المقاس', value: 'M' }] }];
const order = (i, extra = {}) => ({ public_order_code: `ORD-A23456${70 + i}`, short_no: 1040 + i, buyer_name: `عميلة ${i}`,
  buyer_phone: '01000000000', delivery_address: 'شارع تجريبي', delivery_region_label: 'القاهرة', created_at: `2026-12-15T09:1${i}:00.000Z`,
  status: 'confirmed', stage: 'preparing', status_version: 1, payment_method: 'cod', allowed_transitions: [],
  merchandise_subtotal_minor: 80000, shipping_total_minor: 6575, grand_total_minor: 86575, item_quantity: 1, items, card_items: items, ...extra });
const sent = (n) => ({ state: 'sent', tracking: `FN7010${n}`, trackingUrl: `https://falcon.lg.accuratess.com/track/FN7010${n}`, statusName: 'خارج للتوصيل' });

async function mock(page, { role = 'owner', staleGet = false } = {}) {
  const orders = [order(1), order(2), order(3, { stage: 'returned' }), order(4, { falcon: sent(4) }), order(5, { falcon: sent(5), stage: 'delivered' }),
    order(6, { status: 'pending', stage: null }), order(7, { status: 'cancelled', stage: null })];
  const trash = new Map(); const calls = [];
  const live = () => orders.filter(o => !trash.has(o.public_order_code));
  await page.addInitScript(() => sessionStorage.setItem('wa.session', JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600000, email: 'fixture@example.test' })));
  await page.route('**/*', async route => {
    const req = route.request(); const u = new URL(req.url());
    if (!u.pathname.endsWith('/women-admin/call')) return u.hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type' } });
    const { op, args } = req.postDataJSON(); calls.push({ op, args });
    const ok = data => ({ outcome: 'ok', data }); let reply = { outcome: 'unknown_operation' };
    const o = orders.find(x => x.public_order_code === args.code);
    if (op === 'session.get') reply = ok({ role, permissions: ['orders.view', 'orders.manage', 'shipping.view', 'shipping.manage'] });
    if (op === 'shipping.get') reply = ok({ profiles: [], regions: [], rates: [] });
    if (op === 'orders.calls_today') reply = ok({ rows: [], hasMore: false });
    if (op === 'orders.list') reply = ok(live().filter(x => !args.status || x.status === args.status));
    // staleGet: the details page loaded before the order was sent, so it has no falcon badge yet.
    if (op === 'orders.get') reply = ok({ order: staleGet ? { ...o, falcon: undefined } : o, fulfillment: o.stage ? { stage: o.stage, version: 1 } : null, fulfillment_events: [] });
    if (op === 'falcon.followup' && args.filter === 'sent') reply = ok(live().filter(x => x.falcon));
    if (op === 'orders.trash') reply = role !== 'owner' ? { outcome: 'forbidden' } : o.falcon ? { outcome: 'falcon_dispatched' }
      : trash.has(o.public_order_code) ? { outcome: 'already_trashed' } : (trash.set(o.public_order_code, args.reason ?? null), { outcome: 'trashed' });
    if (op === 'orders.restore') reply = trash.delete(o.public_order_code) ? { outcome: 'restored' } : { outcome: 'not_trashed' };
    if (op === 'orders.trash_list') reply = ok([...trash].filter(([c]) => !args.code || c === args.code).map(([code, reason]) => ({ ...orders.find(x => x.public_order_code === code), deleted_at: new Date(Date.now() - 3600000).toISOString(), reason })));
    return route.fulfill({ status: reply.outcome === 'ok' || ['trashed', 'restored'].includes(reply.outcome) ? 200 : 409, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
  });
  return { calls, trash };
}
const codes = (page) => page.locator('#results .desk-only tbody tr a.rowlink, #results .mobile-only a.row-card').evaluateAll(
  as => [...new Set(as.map(a => a.getAttribute('href').split('/').pop()))].sort());

test('«مستني يترحّل» is exactly the Shipping page list, «اترحّل ✓» the Falcon ledger; both show counts', async ({ page }) => {
  await mock(page);
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  const unsent = page.locator('[data-falcon-filter="unsent"]'), sentChip = page.locator('[data-falcon-filter="sent"]');
  await expect(unsent).toHaveText('مستني يترحّل (2)');
  await expect(sentChip).toHaveText('اترحّل ✓ (2)');
  await unsent.click();
  await expect.poll(() => codes(page)).toEqual(['ORD-A2345671', 'ORD-A2345672']);
  await sentChip.click();
  await expect.poll(() => codes(page)).toEqual(['ORD-A2345674', 'ORD-A2345675']);
  await page.goto('/admin/#/shipping', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-ship-order]')).toHaveCount(2);
  expect(await page.locator('[data-ship-order]').evaluateAll(l => l.map(x => x.dataset.shipOrder).sort())).toEqual(['ORD-A2345671', 'ORD-A2345672']);
});

test('delete asks with order number and customer name, sends the reason, and the order leaves every list until restored', async ({ page }) => {
  const { calls } = await mock(page);
  await page.goto('/admin/#/orders/ORD-A2345671', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'حذف' }).click();
  const dialog = page.getByRole('dialog', { name: 'حذف الطلب' });
  await expect(dialog).toContainText('#1041');
  await expect(dialog).toContainText('عميلة 1');
  await dialog.getByLabel('السبب (اختياري)').fill('طلب اختبار');
  await dialog.getByRole('button', { name: 'حذف' }).click();
  await expect(page).toHaveURL(/#\/orders$/);
  expect(calls.filter(c => c.op === 'orders.trash').map(c => c.args)).toEqual([{ code: 'ORD-A2345671', reason: 'طلب اختبار' }]);
  await expect(page.locator('[data-falcon-filter="unsent"]')).toHaveText('مستني يترحّل (1)');
  await page.locator('[data-falcon-filter="unsent"]').click();
  await expect.poll(() => codes(page)).toEqual(['ORD-A2345672']);

  await page.locator('[data-status="trash"]').click();
  const row = page.locator('[data-trash-order="ORD-A2345671"]');
  await expect(row).toContainText('#1041');
  await expect(row).toContainText('طلب اختبار');
  await row.getByRole('button', { name: 'استرجاع' }).click();
  await expect(page.getByText('مفيش طلبات محذوفة')).toBeVisible();
  expect(calls.filter(c => c.op === 'orders.restore').map(c => c.args)).toEqual([{ code: 'ORD-A2345671' }]);
  await expect(page.locator('[data-falcon-filter="unsent"]')).toHaveText('مستني يترحّل (2)');
  expect(calls.filter(c => /^orders\.(transition|set_fulfillment)$/.test(c.op))).toEqual([]);
});

test('a cancelled delete sends nothing; an order sent to Falcon is never deleted', async ({ page }) => {
  const { calls } = await mock(page);
  await page.goto('/admin/#/orders/ORD-A2345672', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'حذف' }).click();
  await page.getByRole('dialog', { name: 'حذف الطلب' }).getByRole('button', { name: 'إلغاء' }).click();
  await page.goto('/admin/#/orders/ORD-A2345674', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'حذف' }).click();
  await expect(page.getByText('الطلب ده اترحّل لفالكون؛ الغيه عندهم الأول')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'حذف الطلب' })).toHaveCount(0);
  expect(calls.filter(c => c.op === 'orders.trash')).toEqual([]);
});

test('the server refusal is shown when the page did not know the order was sent', async ({ page }) => {
  const { calls } = await mock(page, { staleGet: true });
  await page.goto('/admin/#/orders/ORD-A2345674', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'حذف' }).click();
  await page.getByRole('dialog', { name: 'حذف الطلب' }).getByRole('button', { name: 'حذف' }).click();
  await expect(page.getByText('الطلب ده اترحّل لفالكون؛ الغيه عندهم الأول')).toBeVisible();
  await expect(page).toHaveURL(/orders\/ORD-A2345674$/);
  expect(calls.filter(c => c.op === 'orders.trash').length).toBe(1);
});

test('staff see neither the delete button nor the trash tab', async ({ page }) => {
  const { calls } = await mock(page, { role: 'staff' });
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-falcon-filter="unsent"]')).toBeVisible();
  await expect(page.locator('[data-status="trash"]')).toHaveCount(0);
  await page.goto('/admin/#/orders/ORD-A2345671', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('h2.code')).toContainText('#1041');
  await expect(page.getByRole('button', { name: 'حذف' })).toHaveCount(0);
  await expect(page.locator('[data-trashed-banner]')).toHaveCount(0);
  expect(calls.filter(c => c.op === 'orders.trash_list')).toEqual([]);
});

test('a deleted order opened from an old link shows «الطلب ده محذوف» with «استرجاع» (owner only)', async ({ page }) => {
  const { calls, trash } = await mock(page);
  trash.set('ORD-A2345672', null);
  await page.goto('/admin/#/orders/ORD-A2345672', { waitUntil: 'domcontentloaded' });
  const banner = page.locator('[data-trashed-banner]');
  await expect(banner).toContainText('الطلب ده محذوف');
  await expect(page.locator('[data-trash]')).toHaveCount(0);
  await banner.getByRole('button', { name: 'استرجاع' }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'حذف' })).toBeVisible();
  expect(calls.filter(c => c.op === 'orders.restore').map(c => c.args)).toEqual([{ code: 'ORD-A2345672' }]);
  // An order that is not deleted shows no banner.
  await page.goto('/admin/#/orders/ORD-A2345671', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('h2.code')).toContainText('#1041');
  await expect(page.locator('[data-trashed-banner]')).toHaveCount(0);
});
