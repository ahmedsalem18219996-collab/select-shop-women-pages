import { test, expect } from '@playwright/test';

test.use({ bypassCSP: true });

const falcon = (statusCode, extra = {}) => ({ state: 'sent', tracking: `FN${statusCode}`, trackingUrl: null, statusCode, statusName: `اسم ${statusCode}`, cancelled: false, ...extra });
const order = (i, f) => ({ public_order_code: `ORD-A23456${70 + i}`, short_no: 1001 + i, buyer_name: `عميلة ${i}`, buyer_phone: '01000000000',
  delivery_region_label: 'القاهرة', created_at: `2026-12-15T09:${10 + i}:00.000Z`, status: 'confirmed', stage: 'shipped', status_version: 1,
  payment_method: 'cod', allowed_transitions: [], grand_total_minor: 86575, item_quantity: 1, items: [], ...(f ? { falcon: f } : {}) });
const all = [order(1, falcon('RTS')), order(2, falcon('RJCT')), order(3, falcon('DEX')), order(4, falcon('OTD', { cancelled: true })), order(5, falcon('OTD')), order(6)];

async function openAs(page, { role = 'owner', permissions = ['orders.view', 'shipping.manage'], refresh = { outcome: 'ok', summary: { checked: 5, updated: 4, notFound: 0, mismatched: 1, failed: 0 } } } = {}) {
  const ops = [];
  await page.addInitScript(() => {
    sessionStorage.setItem('wa.session', JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600000, email: 'fixture@example.test' }));
  });
  await page.route('**/*', async route => {
    const request = route.request();
    const target = new URL(request.url());
    if (!target.pathname.endsWith('/women-admin/call')) return target.hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient');
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type' } });
    const { op, args } = request.postDataJSON();
    ops.push({ op, args });
    const ok = data => ({ outcome: 'ok', data });
    let reply = { outcome: 'unknown_operation' };
    if (op === 'session.get') reply = ok({ role, permissions });
    if (op === 'orders.list') reply = ok(all.filter(o => !args.status || o.status === args.status));
    if (op === 'orders.calls_today') reply = ok({ rows: [], hasMore: false });
    if (op === 'falcon.preview') reply = ok({ orders: [], dispatchEnabled: false });
    if (op === 'falcon.followup') reply = ok(all.filter(o => (args.filter === 'returns' ? ['RTS', 'RJCT'] : ['DEX']).includes(o.falcon?.statusCode)));
    if (op === 'falcon.refresh_statuses') reply = refresh;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
  });
  await page.goto('/admin/#/orders', { waitUntil: 'domcontentloaded' });
  return ops;
}

const rows = (page, mobile) => page.locator(mobile ? '.list.mobile-only .row-card' : '.table-wrap.desk-only tbody tr');

test('Falcon badges say the word for return, rejected, failed delivery and cancelled', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name.includes('mobile');
  await openAs(page);
  const r = rows(page, mobile);
  await expect(r).toHaveCount(6);
  const row = i => r.filter({ hasText: `عميلة ${i}` });
  await expect(row(1)).toContainText('مرتجع');
  await expect(row(2)).toContainText('مرفوض من الشحن');
  await expect(row(3)).toContainText('فشل تسليم – كلّم العميلة');
  await expect(row(4)).toContainText('ملغية');
  for (const i of [5, 6]) for (const word of ['مرتجع', 'مرفوض من الشحن', 'فشل تسليم', 'ملغية']) await expect(row(i)).not.toContainText(word);
  if (mobile) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth));
});

test('returns and follow-up filters list only those orders from the server', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name.includes('mobile');
  const ops = await openAs(page);
  await page.getByRole('button', { name: 'المرتجعات' }).click();
  await expect(rows(page, mobile)).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'المرتجعات' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'محتاج متابعة' }).click();
  await expect(rows(page, mobile)).toHaveCount(1);
  await expect(rows(page, mobile).first()).toContainText('فشل تسليم – كلّم العميلة');
  // 'sent' is the page-load count for «اترحّل ✓», not a filter click.
  expect(ops.filter(o => o.op === 'falcon.followup' && o.args.filter !== 'sent').map(o => o.args.filter)).toEqual(['returns', 'followup']);
  await page.getByRole('button', { name: 'كل الطلبات' }).click();
  await expect(rows(page, mobile)).toHaveCount(6);
});

test('owner refresh reads statuses only and reports what changed', async ({ page }) => {
  const ops = await openAs(page);
  await page.getByRole('button', { name: 'تحديث حالات فالكون' }).click();
  await expect(page.locator('[data-falcon-refresh-status]')).toContainText('اتحدّث 4 من 5 شحنة');
  await expect(page.locator('[data-falcon-refresh-status]')).toContainText('رقم تتبع مختلف');
  expect(ops.filter(o => /^falcon\.(submit|pilot|map_region|reconcile)$/.test(o.op))).toEqual([]);
  expect(ops.filter(o => o.op === 'falcon.refresh_statuses')).toHaveLength(1);
});

test('a failed refresh says nothing changed', async ({ page }) => {
  await openAs(page, { refresh: { outcome: 'falcon_unavailable' } });
  await page.getByRole('button', { name: 'تحديث حالات فالكون' }).click();
  await expect(page.locator('[data-falcon-refresh-status]')).toContainText('مفيش أي حاجة اتغيرت');
});

test('staff without shipping.manage do not get the refresh button', async ({ page }) => {
  await openAs(page, { role: 'staff', permissions: ['orders.view'] });
  await expect(page.getByRole('button', { name: 'المرتجعات' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تحديث حالات فالكون' })).toHaveCount(0);
});

test('refresh shows every count and Falcon errors, so "not found" never hides a failed query', async ({ page }) => {
  await openAs(page, { refresh: { outcome: 'ok', summary: { checked: 1, updated: 0, foundByCode: 0, foundByRef: 0, notFound: 0, mismatched: 0, failed: 1 },
    errors: [{ stage: 'code', error: 'upstream_error', reason: 'schema' }] } });
  await page.getByRole('button', { name: 'تحديث حالات فالكون' }).click();
  const line = page.locator('[data-falcon-refresh-status]');
  await expect(line).toContainText('لقيتها برقم التتبع 0 · برقم الأوردر 0 · مش لاقيها 0');
  await expect(line).toContainText('أخطاء من فالكون: برقم التتبع upstream_error schema');
});

test('Falcon buttons: refresh is an outline button, busy while reading, and 44px tall', async ({ page }) => {
  let release;
  const gate = new Promise(r => { release = r; });
  await openAs(page);
  // Registered after the fixture so it runs first and holds only the refresh call.
  await page.route('**/women-admin/call', async (route, request) => {
    if (request.method() === 'POST' && request.postDataJSON().op === 'falcon.refresh_statuses') await gate;
    return route.fallback();
  });
  const button = page.locator('[data-falcon-refresh]');
  await expect(button).toHaveClass(/falcon-secondary/);
  // Round: a fractional page offset can report 43.99999 for a 44px min-height.
  expect(Math.round((await button.boundingBox()).height)).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(button).toHaveAttribute('aria-busy', 'true');
  await expect(button).toContainText('جاري التنفيذ…');
  await expect(button).toBeDisabled();
  release();
  await expect(button).toHaveText('تحديث حالات فالكون');
  await expect(button).toBeEnabled();
});
