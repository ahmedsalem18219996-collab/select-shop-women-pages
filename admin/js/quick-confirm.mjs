// «تأكيد» on an orders-list card: pending orders only, for staff with orders.manage.
// It only ever asks the server to move pending → confirmed; never any other status, stage or Falcon.
export const canQuickConfirm = (o, can) =>
  o?.status === 'pending' && Number.isSafeInteger(o.status_version) && typeof o.public_order_code === 'string' && can?.('orders.manage') === true;
export const quickConfirmArgs = (o) => ({ code: o.public_order_code, version: o.status_version, target: 'confirmed' });
