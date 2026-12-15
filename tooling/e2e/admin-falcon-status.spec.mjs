import { test, expect } from '@playwright/test';

test.use({ bypassCSP: true });

const shipped = 'ORD-A2345678';
const plain = 'ORD-A2345679';
const trackingUrl = 'https://falcon.example.invalid/track/FN701049';

async function openAs(page, path, url = trackingUrl) {
  const ops = [];
  const orders = [shipped, plain].map((public_order_code, index) => ({ public_order_code, short_no: 1001 + index,
    buyer_name: `عميلة تجريبية ${index + 1}`, buyer_phone: '01000000000', delivery_address: 'شارع تجريبي',
    delivery_region_label: 'القاهرة', created_at: `2026-12-15T09:0${index}:00.000Z`, status: 'confirmed', stage: index ? null : 'shipped',
    status_version: 1, payment_method: 'cod', allowed_transitions: [], grand_total_minor: 86575, item_quantity: 1, items: [],
    ...(index ? {} : { falcon: { state: 'sent', tracking: 'FN701049', trackingUrl: url, statusCode: 'OTD', statusName: 'خارج للتوصيل' } }),
  }));
  await page.addInitScript(() => {
    sessionStorage.setItem('wa.session', JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600000, email: 'fixture@example.test' }));
  });
  await page.route('**/*', async route => {
    const request = route.request();
    const target = new URL(request.url());
    if (!target.pathname.endsWith('/women-admin/call')) {
      return target.hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient');
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'authorization, apikey, content-type',
    } });
    const { op, args } = request.postDataJSON();
    ops.push(op);
    const ok = data => ({ outcome: 'ok', data });
    let reply = { outcome: 'unknown_operation' };
    if (op === 'session.get') reply = ok({ role: 'staff', permissions: ['orders.view'] });
    if (op === 'orders.list') reply = ok(orders.filter(o => !args.status || o.status === args.status));
    if (op === 'orders.get') reply = ok({ order: orders.find(o => o.public_order_code === args.code), fulfillment: null, fulfillment_events: [] });
    if (op === 'orders.calls_today') reply = ok({ rows: [], hasMore: false });
    if (op === 'dashboard.summary') reply = ok({ products: { public: 0, draft: 0 }, views: { today: 0, days_7: 0 }, low_stock: [] });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
  });
  await page.goto(`/admin/#/${path}`, { waitUntil: 'domcontentloaded' });
  return ops;
}

test('a dispatched order shows the Falcon badge, tracking and last status; others show nothing', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name.includes('mobile');
  const ops = await openAs(page, 'orders');
  const scope = page.locator(mobile ? '.list.mobile-only' : '.table-wrap.desk-only');
  await expect(scope.getByText('مرحل لفالكون')).toHaveCount(1);
  await expect(scope.getByText('آخر حالة: خارج للتوصيل')).toBeVisible();
  const line = scope.locator('[data-falcon="FN701049"]');
  await expect(line).toBeVisible();
  if (mobile) {
    // The whole row is a link, so the tracking code is text here (no nested anchor).
    await expect(line.locator('a')).toHaveCount(0);
    await expect(line).toContainText('FN701049');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth));
  } else {
    const link = line.getByRole('link', { name: /FN701049/ });
    await expect(link).toHaveAttribute('href', trackingUrl);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
  }
  expect(ops.filter(op => /^falcon\.(submit|pilot|map_region)$/.test(op))).toEqual([]);
});

test('order details link the Falcon tracking page', async ({ page }) => {
  await openAs(page, `orders/${shipped}`);
  const link = page.locator('.page-head').getByRole('link', { name: /FN701049/ });
  await expect(link).toHaveAttribute('href', trackingUrl);
  await expect(page.locator('.page-head').getByText('مرحل لفالكون')).toBeVisible();
});

test('an unsafe tracking link is shown as text only', async ({ page }) => {
  await openAs(page, `orders/${shipped}`, 'javascript:alert(1)');
  const line = page.locator('.page-head [data-falcon="FN701049"]');
  await expect(line).toContainText('FN701049');
  await expect(line.locator('a')).toHaveCount(0);
});
