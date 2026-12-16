// Pick list for the warehouse: the items of the given orders, grouped by product, then by colour × size.
// Pure (no DOM): input is orders.list rows with card_items; output keeps only product facts and order numbers.
const facts = (i) => {
  const chosen = (Array.isArray(i?.option_selections) ? i.option_selections : []).filter((o) => o?.value).map((o) => [String(o.name || 'اختيار'), String(o.value)]);
  for (const name of ['اللون', 'المقاس']) if (!chosen.some(([n]) => n === name)) chosen.push([name, 'غير مسجل']);
  // Colour first, then size, then anything else, so every product reads the same way.
  const rank = (n) => (n === 'اللون' ? 0 : n === 'المقاس' ? 1 : 2);
  return chosen.sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0], 'ar'));
};
const quantity = (i) => (Number.isSafeInteger(Number(i?.quantity)) && Number(i.quantity) > 0 ? Number(i.quantity) : 0);
const label = (o) => (Number.isSafeInteger(o?.short_no) && o.short_no >= 1001 ? '#' + o.short_no : String(o?.public_order_code || ''));

export function groupByProduct(orders) {
  const products = new Map();
  for (const o of Array.isArray(orders) ? orders : []) {
    for (const i of Array.isArray(o?.card_items) ? o.card_items : []) {
      const qty = quantity(i);
      if (!qty) continue;
      const key = String(i.product_public_code || i.product_title || 'منتج');
      const p = products.get(key) || { code: i.product_public_code || '', title: i.product_title || i.product_public_code || 'منتج', photo: null, total: 0, variants: new Map() };
      if (!p.photo && typeof i.photo === 'string' && !i.generic) p.photo = i.photo;
      p.total += qty;
      const f = facts(i), vKey = JSON.stringify(f);
      const v = p.variants.get(vKey) || { facts: f, quantity: 0, orders: [] };
      v.quantity += qty;
      if (!v.orders.some((x) => x.code === o.public_order_code)) v.orders.push({ code: o.public_order_code, label: label(o) });
      p.variants.set(vKey, v);
      products.set(key, p);
    }
  }
  const text = (v) => v.facts.map(([, value]) => value).join(' ');
  return [...products.values()]
    .map((p) => ({ ...p, variants: [...p.variants.values()].sort((a, b) => text(a).localeCompare(text(b), 'ar')) }))
    .sort((a, b) => b.total - a.total || a.title.localeCompare(b.title, 'ar'));
}
