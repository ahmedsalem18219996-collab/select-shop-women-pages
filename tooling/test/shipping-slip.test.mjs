import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shippingSlipData } from '../../admin/js/shipping-slip-data.mjs';
const order = { status:'confirmed',public_order_code:'ORD-TEST',buyer_name:'اسم تجريبي',buyer_phone:'01000000000',delivery_region_label:'القاهرة',delivery_address:'عنوان تجريبي',delivery_notes:'note private',grand_total_minor:159900,payment_method:'cod',currency:'EGP' };
test('confirmed COD retains server total and optional tracking; no notes',()=>{
  const d=shippingSlipData(order,{ stage:'preparing',carrier:'Demo',tracking_code:'REF-7',note:'internal' },[{product_title:'Test',quantity:2,option_selections:[{value:'XL'}]}]);
  assert.equal(d.codMinor,159900); assert.equal(d.tracking,'REF-7'); assert.equal(d.lines[0].qty,2); assert.equal(d.lines[0].options,'XL'); assert.doesNotMatch(JSON.stringify(d),/private|internal/);
});
test('pending, cancelled, returned, absent total and invalid number are not printable',()=>{
  for(const status of ['pending','cancelled']) assert.equal(shippingSlipData({...order,status},null,[]),null);
  assert.equal(shippingSlipData(order,{stage:'returned'},[]),null);
  assert.equal(shippingSlipData({...order,grand_total_minor:null},null,[]),null);
  assert.equal(shippingSlipData({...order,grand_total_minor:-5},null,[]),null);
});
test('does not invent tracking or a cash amount for non-COD',()=>{
  const d=shippingSlipData({...order,payment_method:'card'},null,[]);
  assert.equal(d.tracking,''); assert.equal(d.codMinor,null);
});
test('batch selection excludes pending, cancelled, and returns', async () => {
  const { shippingSlipEligible } = await import('../../admin/js/shipping-slip-data.mjs');
  assert.equal(shippingSlipEligible(order, 'preparing'), true);
  assert.equal(shippingSlipEligible(order, 'return_requested'), false);
  assert.equal(shippingSlipEligible(order, 'returned'), false);
  assert.equal(shippingSlipEligible({...order,status:'cancelled'}), false);
  assert.equal(shippingSlipEligible({...order,status:'pending'}), false);
});
