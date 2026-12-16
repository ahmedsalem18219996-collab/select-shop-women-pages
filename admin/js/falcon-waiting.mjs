// One definition of «لسه ما اتبعتش», shared by the Shipping page and the orders filter «مستني يترحّل».
// Confirmed (so never cancelled), no Falcon shipment, and not already delivered or coming back (owner rule 2026-12-16).
export const DONE_STAGES = ['delivered', 'return_requested', 'returned'];
export const isWaitingForFalcon = (o) =>
  Boolean(o?.public_order_code) && o.status === 'confirmed' && !o.falcon && !DONE_STAGES.includes(o.stage);
