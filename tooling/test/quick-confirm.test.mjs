import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canQuickConfirm, quickConfirmArgs } from '../../admin/js/quick-confirm.mjs';

const manage = (p) => p === 'orders.manage';
const viewOnly = () => false;
const o = (extra) => ({ public_order_code: 'ORD-A2345678', status: 'pending', status_version: 3, ...extra });

test('«تأكيد» only for pending orders, only with orders.manage', () => {
  assert.equal(canQuickConfirm(o(), manage), true);
  for (const status of ['confirmed', 'cancelled', undefined]) assert.equal(canQuickConfirm(o({ status }), manage), false, String(status));
  assert.equal(canQuickConfirm(o(), viewOnly), false);
  assert.equal(canQuickConfirm(o(), undefined), false);
  assert.equal(canQuickConfirm(o({ status_version: undefined }), manage), false, 'no version, no blind confirm');
  assert.equal(canQuickConfirm(null, manage), false);
});

test('it only ever asks pending → confirmed with the row\'s own version', () => {
  assert.deepEqual(quickConfirmArgs(o({ stage: 'shipped' })), { code: 'ORD-A2345678', version: 3, target: 'confirmed' });
});
