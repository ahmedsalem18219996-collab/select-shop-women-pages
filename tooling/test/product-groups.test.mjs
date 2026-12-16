import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupByProduct } from '../../admin/js/product-groups.mjs';

const item = (code, title, colour, size, quantity, photo = 'media/p/' + code + '.webp') => ({ product_public_code: code, product_title: title, quantity, photo,
  option_selections: [...(size ? [{ name: 'المقاس', value: size }] : []), ...(colour ? [{ name: 'اللون', value: colour }] : [])] });
const order = (n, items) => ({ public_order_code: 'ORD-' + n, short_no: n, buyer_name: 'private name', buyer_phone: '01000000000', card_items: items });

test('groups items by product, then colour × size, with totals and the orders of each line', () => {
  const groups = groupByProduct([
    order(1043, [item('SS-1', 'بالون', 'أسود', 'L', 1), item('SS-2', 'بلوزة', 'أبيض', '', 1)]),
    order(1025, [item('SS-1', 'بالون', 'أسود', 'L', 2), item('SS-1', 'بالون', 'بيج', 'M', 1)]),
    order(1044, [item('SS-1', 'بالون', 'أسود', 'L', 1)]),
  ]);
  assert.deepEqual(groups.map((g) => [g.title, g.total]), [['بالون', 5], ['بلوزة', 1]]);
  const [black, beige] = groups[0].variants;
  assert.deepEqual(black.facts, [['اللون', 'أسود'], ['المقاس', 'L']]);
  assert.equal(black.quantity, 4);
  assert.deepEqual(black.orders, [{ code: 'ORD-1043', label: '#1043' }, { code: 'ORD-1025', label: '#1025' }, { code: 'ORD-1044', label: '#1044' }]);
  assert.deepEqual([beige.quantity, beige.orders.map((o) => o.label)], [1, ['#1025']]);
  assert.deepEqual(groups[1].variants[0].facts, [['اللون', 'أبيض'], ['المقاس', 'غير مسجل']]);
});

test('keeps only product facts and order numbers: no customer details, no generic photos, no empty lines', () => {
  const groups = groupByProduct([order(1050, [item('SS-3', 'فستان', 'أحمر', 'S', 0), { ...item('SS-4', 'جاكيت', 'كحلي', 'XL', 1), generic: true }])]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].photo, null);
  assert.ok(!JSON.stringify(groups).includes('private name') && !JSON.stringify(groups).includes('01000000000'));
  assert.deepEqual(groupByProduct(null), []);
});
