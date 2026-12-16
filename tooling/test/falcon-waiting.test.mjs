import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWaitingForFalcon, DONE_STAGES } from '../../admin/js/falcon-waiting.mjs';

test('waiting for Falcon: confirmed, no shipment, not delivered or coming back', () => {
  const o = (extra) => ({ public_order_code: 'ORD-A2345678', status: 'confirmed', stage: 'preparing', ...extra });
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
