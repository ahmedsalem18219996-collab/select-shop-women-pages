import { test, expect } from "@playwright/test";

test("the home grid and category tabs put homewares after clothing", async ({ page }) => {
  const home = "أدوات منزلية";
  await page.route("**/women-store-bridge/catalog", async route => {
    const upstream = await route.fetch();
    const body = await upstream.json();
    const base = body.items.find(item => item.image);
    const item = (code, title, category) => ({ ...base, publicCode: code, title, category, isNew: false, colours: [] });
    body.categories = [home, "أطقم", "جاكيت"];
    body.items = [
      item("SS-1110", "طقم توابل", "جاكيت"),
      item("SS-9901", "برطمان", home),
      item("SS-9902", "جاكيت شتوي", "جاكيت"),
      item("SS-9903", "طقم خروج", "أطقم"),
      item("SS-9904", "ممسحة", home),
    ];
    await route.fulfill({ response: upstream, json: body });
  });
  await page.goto("/");
  await expect(page.locator("#feed .shot-link")).toHaveCount(5);
  await expect(page.locator("#feed .card h3")).toHaveText(["طقم خروج", "جاكيت شتوي", "طقم توابل", "برطمان", "ممسحة"]);
  await expect(page.locator("#tapeIn .seg")).toHaveText(["الكل", "أطقم", "جاكيت", home]);
  await page.getByRole("tab", { name: home }).click();
  await expect(page.locator("#feed .card h3")).toHaveText(["برطمان", "ممسحة"]);
  await expect(page.locator("#feed .shot-link").first()).toHaveAttribute("href", /\/lp\/\?p=SS-9901$/);
});
