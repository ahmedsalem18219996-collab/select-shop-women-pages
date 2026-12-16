import { test, expect } from '@playwright/test';

test.use({ bypassCSP: true });

// Mock data only. No shipment is ever created here.
const order = (i, extra = {}) => ({ public_order_code: `ORD-A23456${70 + i}`, short_no: 1040 + i, buyer_name: `عميلة ${i}`, buyer_phone: '01000000000',
  delivery_region_label: 'القاهرة', created_at: `2026-12-15T09:1${i}:00.000Z`, status: 'confirmed', stage: 'new', status_version: 1,
  payment_method: 'cod', allowed_transitions: [], grand_total_minor: 86575, item_quantity: 1, items: [], ...extra });
const sentFalcon = (n) => ({ state: 'sent', tracking: `FN7010${n}`, trackingUrl: `https://falcon.lg.accuratess.com/track/FN7010${n}`, statusName: 'خارج للتوصيل' });
const ready = (code) => ({ code, state: 'ready', serviceId: 1, zoneId: 1, subzoneId: 365, revision: 'a'.repeat(64) });

// preview(code) -> row; submit(batch) -> rows. Submitted "sent" rows get a shipment, like the server ledger.
async function mock(page, opts) {
  const { orders, preview = ready, submit } = opts;
  const calls = [];
  await page.addInitScript(() => sessionStorage.setItem('wa.session', JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600000, email: 'fixture@example.test' })));
  await page.route('**/*', async route => {
    const req = route.request(); const u = new URL(req.url());
    if (!u.pathname.endsWith('/women-admin/call')) return u.hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type' } });
    const { op, args } = req.postDataJSON(); calls.push({ op, args });
    const ok = data => ({ outcome: 'ok', data }); let reply = { outcome: 'unknown_operation' };
    if (op === 'session.get') reply = ok({ role: 'owner', permissions: ['orders.view', 'shipping.view', 'shipping.manage'] });
    if (op === 'shipping.get') reply = ok({ profiles: [], regions: [], rates: [] });
    if (op === 'orders.list') reply = ok(orders.filter(o => !args.status || o.status === args.status));
    if (op === 'orders.calls_today') reply = ok({ rows: [], hasMore: false });
    if (op === 'falcon.preview') reply = { outcome: 'ok', dispatchEnabled: opts.dispatchEnabled ?? true, rows: args.orders.map(o => preview(o.code)) };
    if (op === 'falcon.submit') {
      const rows = submit ? submit(args.orders) : args.orders.map(o => ({ code: o.code, state: 'sent' }));
      rows.forEach((r, i) => { if (r.state === 'sent') Object.assign(orders.find(o => o.public_order_code === r.code), { falcon: sentFalcon(50 + i) }); });
      reply = { outcome: 'ok', rows };
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
  });
  return calls;
}

test('shipping page: everything unsent is ticked, one button sends the ready ones and leaves the rest with a reason', async ({ page }) => {
  const orders = [order(1), order(2), order(3), order(4), order(5, { falcon: sentFalcon(89) })];
  const [long, nowhere] = [orders[1].public_order_code, orders[2].public_order_code];
  const calls = await mock(page, { orders, preview: code =>
    code === long ? { code, state: 'name_too_long', nameLength: 67, maxLength: 50 }
      : code === nowhere ? { code, state: 'destination_missing', area: 'شمال سيناء' } : ready(code) });
  let asked = '';
  page.on('dialog', d => { asked = d.message(); d.accept(); });
  await page.goto('/admin/#/shipping', { waitUntil: 'domcontentloaded' });
  const waiting = page.locator('[data-ship-waiting]'), sent = page.locator('[data-ship-sent]');
  await expect(waiting.getByRole('heading')).toHaveText('لسه ما اتبعتش (4)');
  await expect(sent.getByRole('heading')).toHaveText('اتبعت (1)');
  await expect(waiting.locator('input[type=checkbox]:checked')).toHaveCount(4);
  await expect(sent).toContainText('عميلة 5');
  await expect(sent.getByRole('link', { name: /FN701089/ })).toHaveAttribute('href', 'https://falcon.lg.accuratess.com/track/FN701089');
  await expect(sent).toContainText('آخر حالة: خارج للتوصيل');
  // Its own lists: confirmed orders and the latest orders, never the orders-page search or stage filters.
  expect(calls.filter(c => c.op === 'orders.list').map(c => c.args)).toEqual([{ status: 'confirmed', limit: 100 }, { limit: 100 }]);

  await waiting.getByRole('button', { name: 'ابعت الكل لفالكون (4)' }).click();
  await expect(waiting).toContainText('اتبعت 2 · اتساب 2.');
  expect(asked).toBe('هيتبعت 2 طلب لفالكون، ويتساب 2 فيهم مشكلة. متأكد؟');
  const submits = calls.filter(c => c.op === 'falcon.submit');
  expect(submits).toHaveLength(1);
  expect(submits[0].args.confirmed).toBe(true);
  expect(submits[0].args.orders.map(o => o.code).sort()).toEqual([orders[0].public_order_code, orders[3].public_order_code].sort());
  expect(submits[0].args.orders.every(o => o.revision === 'a'.repeat(64) && o.subzoneId === 365)).toBe(true);
  // After the send the page reloads: sent orders move down, the two left behind keep their reason.
  await expect(waiting.getByRole('heading')).toHaveText('لسه ما اتبعتش (2)');
  await expect(sent.getByRole('heading')).toHaveText('اتبعت (3)');
  await expect(waiting.locator(`[data-ship-order="${long}"]`)).toContainText('الاسم طويل: 67 حرف والحد 50');
  await expect(waiting.locator(`[data-ship-order="${nowhere}"]`)).toContainText('المنطقة مش مربوطة بفالكون: شمال سيناء');
});

test('an uncertain batch stops the send: later batches are never submitted', async ({ page }) => {
  const orders = Array.from({ length: 12 }, (_, i) => order(i));
  const calls = await mock(page, { orders, submit: batch => batch.map((o, i) => ({ code: o.code, state: i === 0 ? 'check_required' : 'sent' })) });
  page.on('dialog', d => d.accept());
  await page.goto('/admin/#/shipping', { waitUntil: 'domcontentloaded' });
  const waiting = page.locator('[data-ship-waiting]');
  await waiting.getByRole('button', { name: 'ابعت الكل لفالكون (12)' }).click();
  await expect(waiting).toContainText('وقفنا عند دفعة نتيجتها مش مؤكدة');
  expect(calls.filter(c => c.op === 'falcon.preview')).toHaveLength(2);
  expect(calls.filter(c => c.op === 'falcon.submit')).toHaveLength(1);
  await expect(waiting).toContainText('نتيجة غير مؤكدة. اتأكد من لوحة فالكون');
  await expect(waiting).toContainText('متبعتش: وقفنا قبله');
});

test('nothing is sent when dispatch is off, or when the confirmation is cancelled, or for unticked orders', async ({ page }) => {
  const orders = [order(1), order(2)];
  let enabled = false;
  const calls = await mock(page, { orders, get dispatchEnabled() { return enabled; } });
  page.on('dialog', d => d.dismiss());
  await page.goto('/admin/#/shipping', { waitUntil: 'domcontentloaded' });
  const waiting = page.locator('[data-ship-waiting]');
  await waiting.getByRole('button', { name: 'ابعت الكل لفالكون (2)' }).click();
  await expect(waiting).toContainText('الإرسال لفالكون متوقف من الإعدادات. متبعتش أي طلب.');
  enabled = true;
  await waiting.locator(`input[value="${orders[1].public_order_code}"]`).uncheck();
  await waiting.getByRole('button', { name: 'ابعت المختار لفالكون (1)' }).click();
  await expect(waiting).toContainText('اتلغى. متبعتش أي طلب.');
  expect(calls.filter(c => c.op === 'falcon.preview').at(-1).args.orders).toEqual([{ code: orders[0].public_order_code }]);
  expect(calls.filter(c => c.op === 'falcon.submit')).toEqual([]);
});

test('the orders page has no Falcon panel, only a link to the shipping page', async ({ page }) => {
  await mock(page, { orders: [order(1)] });
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-falcon-ship-link]')).toHaveAttribute('href', '#/shipping');
  await expect(page.getByRole('button', { name: /ابعت|ترحيل المختار|مراجعة المختار/ })).toHaveCount(0);
  await page.locator('[data-falcon-ship-link]').click();
  await expect(page.locator('[data-ship-waiting]')).toBeVisible();
});

test('group by product: colour × size with counts and order links; print has only products, quantities and order numbers', async ({ page }) => {
  const line = (code, title, colour, size, quantity) => ({ product_public_code: code, product_title: title, quantity, photo: `media/p/${code}.webp`,
    option_selections: [{ name: 'اللون', value: colour }, { name: 'المقاس', value: size }] });
  const orders = [order(3, { card_items: [line('SS-1', 'بدلة بالون', 'أسود', 'L', 1)] }), order(4, { card_items: [line('SS-1', 'بدلة بالون', 'أسود', 'L', 2), line('SS-2', 'بلوزة', 'أبيض', 'M', 1)] }),
    order(5, { falcon: sentFalcon(89), card_items: [line('SS-9', 'منتج مترحّل', 'أحمر', 'S', 1)] })];
  const calls = await mock(page, { orders });
  await page.goto('/admin/#/shipping', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'تجميع حسب المنتج' }).click();
  const pick = page.locator('#women-product-pick');
  await expect(pick).toContainText('طلبات لسه ما اتبعتش: 2 طلب · 4 قطعة');
  const balloon = pick.locator('[data-pick-product="SS-1"]');
  await expect(balloon).toContainText('الإجمالي: 3 قطعة');
  await expect(balloon.locator('[data-pick-variant]')).toHaveText([/أسود × L\s*3/]);
  await expect(balloon.getByRole('link', { name: '#1043' })).toHaveAttribute('href', '#/orders/ORD-A2345673');
  await expect(balloon.getByRole('link', { name: '#1044' })).toHaveAttribute('href', '#/orders/ORD-A2345674');
  await expect(pick).not.toContainText('منتج مترحّل');
  await expect(pick).not.toContainText('عميلة');
  await page.emulateMedia({ media: 'print' });
  await expect(pick.locator('img').first()).toBeHidden();
  await expect(pick.getByRole('button', { name: 'طباعة' })).toBeHidden();
  await expect(balloon).toContainText('#1043، #1044');
  await page.emulateMedia({ media: 'screen' });
  await pick.getByRole('button', { name: 'إغلاق' }).click();
  await expect(pick).toHaveCount(0);
  expect(calls.filter(c => c.op.startsWith('falcon.'))).toEqual([]);
});

test('delivered, return-requested and returned orders are not waiting: not listed, not sent, not in the pick list', async ({ page }) => {
  const item = { product_public_code: 'SS-1', product_title: 'بدلة بالون', quantity: 1, option_selections: [] };
  const orders = [order(1, { card_items: [item] }), ...['delivered', 'return_requested', 'returned'].map((stage, i) => order(2 + i, { stage, card_items: [item] }))];
  const calls = await mock(page, { orders });
  page.on('dialog', d => d.accept());
  await page.goto('/admin/#/shipping', { waitUntil: 'domcontentloaded' });
  const waiting = page.locator('[data-ship-waiting]');
  await expect(waiting.getByRole('heading')).toHaveText('لسه ما اتبعتش (1)');
  await expect(waiting.locator('[data-ship-order]')).toHaveCount(1);
  await page.getByRole('button', { name: 'تجميع حسب المنتج' }).click();
  await expect(page.locator('#women-product-pick')).toContainText('طلبات لسه ما اتبعتش: 1 طلب · 1 قطعة');
  await page.locator('#women-product-pick').getByRole('button', { name: 'إغلاق' }).click();
  await waiting.getByRole('button', { name: 'ابعت الكل لفالكون (1)' }).click();
  await expect(waiting).toContainText('اتبعت 1.');
  expect(calls.filter(c => c.op === 'falcon.preview').flatMap(c => c.args.orders.map(o => o.code))).toEqual([orders[0].public_order_code]);
  expect(calls.filter(c => c.op === 'falcon.submit').flatMap(c => c.args.orders.map(o => o.code))).toEqual([orders[0].public_order_code]);
});

test('every order card lists its pieces: 56px photo or a grey box, name, colour, size, quantity; tapping a photo zooms without unticking', async ({ page }) => {
  const line = (code, title, colour, size, quantity, photo = `media/p/${code}.webp`) => ({ product_public_code: code, product_title: title, quantity, photo,
    option_selections: [{ name: 'اللون', value: colour }, { name: 'المقاس', value: size }] });
  const orders = [order(1, { card_items: [line('SS-1', 'بدلة بالون', 'أسود', 'L', 2), line('SS-2', 'بلوزة كتان', 'أبيض', 'M', 1, null)] }),
    order(2, { falcon: sentFalcon(7), card_items: [line('SS-3', 'فستان', 'أحمر', 'S', 1)] })];
  await mock(page, { orders });
  await page.goto('/admin/#/shipping', { waitUntil: 'domcontentloaded' });
  const card = page.locator('[data-ship-order="ORD-A2345671"]');
  const items = card.locator('[data-ship-item]');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('بدلة بالون');
  await expect(items.nth(0)).toContainText('×2');
  await expect(items.nth(0)).toContainText('اللون: أسود · المقاس: L');
  const img = items.nth(0).locator('img');
  await expect(img).toHaveAttribute('src', /product-media\/media\/p\/SS-1\.webp$/);
  await expect(img).toHaveAttribute('loading', 'lazy');
  expect(await img.evaluate(e => [getComputedStyle(e).objectFit, e.getBoundingClientRect().width, e.getBoundingClientRect().height])).toEqual(['cover', 56, 56]);
  await expect(items.nth(1).getByRole('img', { name: 'بدون صورة' })).toBeVisible();
  await expect(items.nth(1)).toContainText('اللون: أبيض · المقاس: M');
  await expect(page.locator('[data-sent-order="ORD-A2345672"] [data-ship-item]')).toContainText('فستان');
  await items.nth(0).getByRole('button', { name: 'تكبير صورة بدلة بالون' }).click();
  await expect(page.locator('#women-ship-photo')).toBeVisible();
  await expect(card.locator('input[type=checkbox]')).toBeChecked();
  await page.locator('#women-ship-photo').getByRole('button', { name: 'إغلاق' }).click();
  await expect(page.locator('#women-ship-photo')).toBeHidden();
});
