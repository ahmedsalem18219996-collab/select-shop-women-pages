import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const adapter = readFileSync(new URL("../js/store-adapter.js", import.meta.url), "utf8");
const home = "أدوات منزلية";
const coats = "جاكيت";
const sets = "أطقم";
const image = "https://byluoipdunralsurwebt.supabase.co/storage/v1/object/public/product-media/media/0123456789abcdef0123456789abcdef.jpg";
const item = (n, category, options = {}) => ({
  publicCode: "SS-" + n, title: "Product " + n, category, priceMinor: 125000,
  purchasable: true, image, ...options,
});
async function load(categories, items) {
  const window = {
    SELECT_CONFIG: { links: {} },
    addEventListener() {},
    __womenCatalogRequest: Promise.resolve({ ok: true, json: async () => ({ categories, items }) }),
  };
  runInNewContext(adapter, {
    window, URL, URLSearchParams,
    document: { currentScript: { src: "https://selectshopeg.com/js/store-adapter.js" } },
    location: { origin: "https://selectshopeg.com", search: "" },
    localStorage: { getItem: () => null }, console,
  });
  const result = await window.SelectStore.loadCatalog();
  assert.equal(window.SELECT_CONFIG.loadError, false);
  return result;
}
test("homewares stay after clothing even when homewares lead the admin order and items are mixed", async () => {
  const data = await load([home, coats, sets], [
    item(1100, home), item(1101, sets, { isNew: true }), item(1102, coats),
    item(1103, home), item(1104, sets), item(1105, coats),
  ]);
  assert.deepEqual(Array.from(data.categories), ["الكل", "الجديد", coats, sets, home]);
  assert.deepEqual(Array.from(data.products, p => p.id), [
    "SS-1102", "SS-1105", "SS-1101", "SS-1104", "SS-1100", "SS-1103",
  ]);
  assert.equal(data.products[2].url, "https://selectshopeg.com/lp/?p=SS-1101");
  assert.equal(data.products[2].price, 1250);
  assert.equal(data.products[2].isNew, true);
});
test("clothing follows admin order; uncategorized items remain available before homewares", async () => {
  const data = await load([sets, home, coats], [
    item(1100, home), item(1101, "not public"), item(1102, coats), item(1103, sets),
  ]);
  assert.deepEqual(Array.from(data.products, p => p.cat), [sets, coats, "", home]);
});

test("the five catalog exceptions go below clothing without changing their category", async () => {
  const data = await load([home, coats, sets], [
    item(1110, coats), item(1111, sets), item(1112, sets), item(1100, home),
    item(1113, sets), item(1114, sets), item(1115, coats), item(1116, sets),
  ]);
  assert.deepEqual(Array.from(data.products, p => p.id), [
    "SS-1115", "SS-1116", "SS-1110", "SS-1111", "SS-1112", "SS-1100", "SS-1113", "SS-1114",
  ]);
  assert.equal(data.products.find(p => p.id === "SS-1110").cat, coats);
  assert.equal(data.products.find(p => p.id === "SS-1112").cat, sets);
});
