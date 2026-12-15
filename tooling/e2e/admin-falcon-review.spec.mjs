import { test, expect } from '@playwright/test';

test.use({ bypassCSP: true });

// Mock data only. No shipment is ever created here.
const order = (i) => ({ public_order_code: `ORD-A23456${70 + i}`, short_no: 1040 + i, buyer_name: `عميلة ${i}`, buyer_phone: '01000000000',
  delivery_region_label: 'القاهرة', created_at: `2026-12-15T09:1${i}:00.000Z`, status: 'confirmed', stage: 'new', status_version: 1,
  payment_method: 'cod', allowed_transitions: [], grand_total_minor: 86575, item_quantity: 1, items: [] });
const all = [order(1), order(2)];

test('review explains a long name and a Falcon refusal instead of "uncertain"', async ({ page }) => {
  const ops = [];
  await page.addInitScript(() => sessionStorage.setItem('wa.session', JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600000, email: 'fixture@example.test' })));
  await page.route('**/*', async route => {
    const req = route.request(); const u = new URL(req.url());
    if (!u.pathname.endsWith('/women-admin/call')) return u.hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type' } });
    const { op, args } = req.postDataJSON(); ops.push(op);
    const ok = data => ({ outcome: 'ok', data }); let reply = { outcome: 'unknown_operation' };
    if (op === 'session.get') reply = ok({ role: 'owner', permissions: ['orders.view', 'shipping.manage'] });
    if (op === 'orders.list') reply = ok(all.filter(o => !args.status || o.status === args.status));
    if (op === 'orders.calls_today') reply = ok({ rows: [], hasMore: false });
    if (op === 'falcon.preview') reply = { outcome: 'ok', dispatchEnabled: true, rows: [
      { code: args.orders[0].code, state: 'name_too_long', nameLength: 67, maxLength: 50 },
      { code: args.orders[1].code, state: 'check_required', reason: 'validation', fields: ['recipientName'] }] };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
  });
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  const panel = page.locator('[data-falcon-review]');
  await panel.getByRole('button', { name: 'اختيار الطلبات المؤكدة' }).click();
  await panel.getByRole('button', { name: 'تحديد كل اللي لسه ما اترحّلش' }).click();
  await panel.getByRole('button', { name: 'مراجعة المختار' }).click();
  await expect(panel).toContainText('الاسم طويل — صلّحه قبل الترحيل');
  await expect(panel).toContainText('اسم المستلمة 67 حرف، والحد 50');
  await expect(panel).toContainText('فالكون رفض الشحنة بسبب: اسم المستلمة');
  await expect(panel).not.toContainText('نتيجة غير مؤكدة');
  await expect(panel.getByRole('button', { name: 'تأكيد وترحيل المختار' })).toBeDisabled();
  expect(ops.filter(o => o === 'falcon.submit')).toEqual([]);
});

test('sent orders are listed with "مرحل ✓" and tracking, cannot be picked, and the counter splits waiting/sent', async ({ page }) => {
  const sentOrder = { ...order(3), falcon: { state: 'sent', tracking: 'FN701089', trackingUrl: 'https://falcon.lg.accuratess.com/track/FN701089' } };
  const list = [order(1), order(2), sentOrder];
  let previewed = [];
  await page.addInitScript(() => sessionStorage.setItem('wa.session', JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600000, email: 'fixture@example.test' })));
  await page.route('**/*', async route => {
    const req = route.request(); const u = new URL(req.url());
    if (!u.pathname.endsWith('/women-admin/call')) return u.hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type' } });
    const { op, args } = req.postDataJSON();
    const ok = data => ({ outcome: 'ok', data }); let reply = { outcome: 'unknown_operation' };
    if (op === 'session.get') reply = ok({ role: 'owner', permissions: ['orders.view', 'shipping.manage'] });
    if (op === 'orders.list') reply = ok(list.filter(o => !args.status || o.status === args.status));
    if (op === 'orders.calls_today') reply = ok({ rows: [], hasMore: false });
    if (op === 'falcon.preview') { previewed = args.orders.map(o => o.code); reply = { outcome: 'ok', dispatchEnabled: false, rows: args.orders.map(o => ({ code: o.code, state: 'destination_missing', area: 'القاهرة' })) }; }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
  });
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  const panel = page.locator('[data-falcon-review]');
  await expect(panel).toContainText('مستني الترحيل: 2 · اترحّل: 1');
  await panel.getByRole('button', { name: 'اختيار الطلبات المؤكدة' }).click();
  await expect(panel).toContainText('مرحل ✓');
  await expect(panel).toContainText('FN701089');
  await expect(panel.locator(`input[value="${sentOrder.public_order_code}"]`)).toBeDisabled();
  await panel.getByRole('button', { name: 'تحديد كل اللي لسه ما اترحّلش' }).click();
  await expect(panel).toContainText('المختار: 2 من 2');
  await expect(panel.locator(`input[value="${sentOrder.public_order_code}"]`)).not.toBeChecked();
  await panel.getByRole('button', { name: 'مراجعة المختار' }).click();
  await expect(panel).toContainText('محتاج تحديد منطقة');
  expect([...previewed].sort()).toEqual([order(1).public_order_code, order(2).public_order_code].sort());
  await expect(panel.locator(`input[value="${sentOrder.public_order_code}"]`)).toBeDisabled();
});
