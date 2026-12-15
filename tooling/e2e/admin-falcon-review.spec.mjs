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
  await panel.getByRole('button', { name: 'تحديد كل المؤكدة الظاهرة' }).click();
  await panel.getByRole('button', { name: 'مراجعة المختار' }).click();
  await expect(panel).toContainText('الاسم طويل — صلّحه قبل الترحيل');
  await expect(panel).toContainText('اسم المستلمة 67 حرف، والحد 50');
  await expect(panel).toContainText('فالكون رفض الشحنة بسبب: اسم المستلمة');
  await expect(panel).not.toContainText('نتيجة غير مؤكدة');
  await expect(panel.getByRole('button', { name: 'تأكيد وترحيل المختار' })).toBeDisabled();
  expect(ops.filter(o => o === 'falcon.submit')).toEqual([]);
});

test('a suggested area says "مقترح – راجعه" and a many-subzone governorate cannot get a default', async ({ page }) => {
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
      { code: args.orders[0].code, state: 'ready', suggested: true, revision: 'a'.repeat(64), refNumber: '1041', recipientName: 'عميلة 1', recipientMobile: '01000000000', address: 'عنوان تجريبي مدينة نصر',
        regionKey: 'cairo', area: 'القاهرة', priceMinor: 86575, serviceId: 1, zoneId: 1, subzoneId: 370, service: 'شحن عادى', zone: 'القاهرة', subzone: 'مدينة نصر' },
      { code: args.orders[1].code, state: 'destination_missing', regionKey: 'cairo', area: 'القاهرة' }] };
    if (op === 'falcon.catalog') reply = args.zoneId ? { outcome: 'ok', subzones: [{ id: 365, name: 'النزهة' }, { id: 370, name: 'مدينة نصر' }] }
      : args.serviceId ? { outcome: 'ok', zones: [{ id: 1, name: 'القاهرة' }] } : { outcome: 'ok', services: [{ id: 1, name: 'شحن عادى' }] };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
  });
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  const panel = page.locator('[data-falcon-review]');
  await panel.getByRole('button', { name: 'اختيار الطلبات المؤكدة' }).click();
  await panel.getByRole('button', { name: 'تحديد كل المؤكدة الظاهرة' }).click();
  await panel.getByRole('button', { name: 'مراجعة المختار' }).click();
  await expect(panel).toContainText('مقترح – راجعه');
  await expect(panel).toContainText('المنطقة الفرعية «مدينة نصر» اتختارت من كلمات العنوان');
  await panel.getByRole('button', { name: 'تحديد / تعديل المنطقة' }).first().click();
  const save = panel.getByRole('button', { name: 'حفظ الربط الافتراضي' });
  await expect(save).toBeVisible();
  const selects = panel.locator('[data-falcon-editor] select');
  await selects.nth(0).selectOption('1');
  await expect(selects.nth(1).locator('option')).toHaveCount(2);
  await selects.nth(1).selectOption('1');
  await expect(selects.nth(2).locator('option')).toHaveCount(3);
  await expect(save).toBeHidden();
  expect(ops.filter(o => o === 'falcon.submit' || o === 'falcon.map_region')).toEqual([]);
});
