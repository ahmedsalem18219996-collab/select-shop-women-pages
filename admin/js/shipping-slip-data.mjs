export const shippingSlipEligible = (order, stage) =>
  order?.status === 'confirmed' && !['returned', 'return_requested'].includes(stage);

const clean = (value) => typeof value === 'string' ? value.trim() : '';

export function shippingSlipData(order, fulfillment, items) {
  if (!shippingSlipEligible(order, fulfillment?.stage)) return null;
  const code = clean(order.public_order_code);
  const name = clean(order.buyer_name);
  const phone = clean(order.buyer_phone);
  const address = clean(order.delivery_address);
  if (!code || !name || !phone || !address) return null;
  const rawTotal = order.grand_total_minor;
  const total = typeof rawTotal === 'number' || (typeof rawTotal === 'string' && /^[0-9]+$/.test(rawTotal)) ? Number(rawTotal) : NaN;
  const cod = order.payment_method === 'cod';
  if (cod && (!Number.isSafeInteger(total) || total < 0 || (order.currency && order.currency !== 'EGP'))) return null;
  const lines = (Array.isArray(items) ? items : []).map((item) => ({
    title: clean(item?.product_title) || clean(item?.product_public_code) || 'منتج',
    qty: Number.isSafeInteger(Number(item?.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : null,
    options: (Array.isArray(item?.option_selections) ? item.option_selections : []).map((opt) => clean(opt?.value)).filter(Boolean).join(' / '),
  }));
  return {
    code, name, phone, address, lines, region: clean(order.delivery_region_label),
    carrier: clean(fulfillment?.carrier), tracking: clean(fulfillment?.tracking_code),
    codMinor: cod ? total : null,
  };
}
