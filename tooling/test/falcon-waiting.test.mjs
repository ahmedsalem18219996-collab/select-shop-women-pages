import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWaitingForFalcon, DONE_STAGES, ineligibleWhy } from '../../admin/js/falcon-waiting.mjs';

const o = (extra) => ({ public_order_code: 'ORD-A2345678', status: 'confirmed', stage: 'preparing', ...extra });

test('waiting for Falcon: confirmed, no shipment, not delivered or coming back', () => {
  assert.equal(isWaitingForFalcon(o()), true);
  assert.equal(isWaitingForFalcon(o({ stage: null })), true);
  assert.equal(isWaitingForFalcon(o({ status: 'pending' })), false);
  assert.equal(isWaitingForFalcon(o({ status: 'cancelled' })), false);
  assert.equal(isWaitingForFalcon(o({ falcon: { state: 'sending' } })), false);
  for (const stage of DONE_STAGES) assert.equal(isWaitingForFalcon(o({ stage })), false, stage);
  assert.deepEqual(DONE_STAGES, ['delivered', 'return_requested', 'returned']);
  assert.equal(isWaitingForFalcon(o({ public_order_code: '' })), false);
  assert.equal(isWaitingForFalcon(null), false);
});

test('same rule as the server: shipped by hand still waits; a carrier or tracking typed in by hand does not', () => {
  assert.equal(isWaitingForFalcon(o({ stage: 'shipped', manual_tracking: false })), true, '#1040 case');
  assert.equal(isWaitingForFalcon(o({ stage: 'shipped' })), true, 'list from a server without the field');
  assert.equal(isWaitingForFalcon(o({ stage: 'shipped', manual_tracking: true })), false);
  assert.equal(isWaitingForFalcon(o({ stage: 'preparing', manual_tracking: true })), false);
  assert.equal(isWaitingForFalcon(o({ stage: 'shipped', falcon: { state: 'sent', tracking: 'FN701263' } })), false);
});

test('every refusal reason has its own message, never «مش مؤكد» unless it really is not confirmed', () => {
  const msg = (reason, stage) => ineligibleWhy({ state: 'ineligible', reason, stage });
  assert.equal(msg('not_confirmed'), 'الطلب مش مؤكد.');
  assert.equal(msg('cancelled'), 'الطلب ملغي.');
  assert.match(msg('manual_tracking'), /شركة شحن أو رقم تتبع/);
  assert.equal(msg('stage', 'delivered'), 'الطلب متعلّم اتسلّم.');
  assert.equal(msg('stage', 'returned'), 'الطلب متعلّم اترجع.');
  assert.equal(msg('stage', 'return_requested'), 'الطلب عليه طلب استرجاع.');
  const all = ['cancelled', 'not_confirmed', 'manual_tracking', 'not_cod', 'amount', 'split', 'trashed'].map((r) => msg(r));
  assert.equal(new Set(all).size, all.length, 'one message per reason');
  assert.equal(msg(undefined), 'الطلب مش جاهز للترحيل.', 'old server with no reason');
});
