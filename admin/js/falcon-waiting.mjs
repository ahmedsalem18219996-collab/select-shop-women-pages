// One definition of «لسه ما اتبعتش», shared by the Shipping page and the orders filter «مستني يترحّل».
// Same rule as the server's Falcon check (owner decision 2026-12-19): confirmed, no Falcon shipment, stage empty,
// preparing or shipped (set by hand is fine), and no carrier or tracking code typed in by hand.
export const DONE_STAGES = ['delivered', 'return_requested', 'returned'];
export const isWaitingForFalcon = (o) =>
  Boolean(o?.public_order_code) && o.status === 'confirmed' && !o.falcon && !DONE_STAGES.includes(o.stage) && !o.manual_tracking;

// Why the server refused an order ({state:'ineligible', reason, stage}), one message per reason.
const REASONS = {
  cancelled: 'الطلب ملغي.',
  not_confirmed: 'الطلب مش مؤكد.',
  manual_tracking: 'الطلب عليه شركة شحن أو رقم تتبع متسجّل بالإيد. لو هيتبعت لفالكون امسحهم من صفحة الطلب الأول.',
  not_cod: 'الطلب مش دفع عند الاستلام.',
  amount: 'مبلغ التحصيل مش مقبول.',
  split: 'الطلب متقسّم لأكتر من شحنة.',
  trashed: 'الطلب محذوف.',
};
const STAGES = { delivered: 'الطلب متعلّم اتسلّم.', return_requested: 'الطلب عليه طلب استرجاع.', returned: 'الطلب متعلّم اترجع.' };
export const ineligibleWhy = (r) =>
  r?.reason === 'stage' ? STAGES[r.stage] || 'مرحلة الطلب مش بتسمح بالترحيل.' : REASONS[r?.reason] || 'الطلب مش جاهز للترحيل.';
