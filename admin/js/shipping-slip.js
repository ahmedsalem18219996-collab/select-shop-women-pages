import {itemCard} from './order-cards.js';
import { html, render } from './ui.js';

const printable = new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP' });

export function showShippingSlip(data) {
  if (!data || document.getElementById('women-shipping-slip')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'women-shipping-slip';
  dialog.dir = 'rtl';
  dialog.lang = 'ar';
  dialog.setAttribute('aria-labelledby', 'women-slip-title');
  render(dialog, html`
    <style>
    #women-shipping-slip{width:min(94vw,35rem);max-height:90dvh;padding:0;border:1px solid #a8a8a8;border-radius:14px;color:#171717;background:#fff;font:16px/1.55 system-ui,sans-serif;overflow:auto}
    #women-shipping-slip::backdrop{background:#0009}
    #women-shipping-slip .slip{padding:18px;overflow-wrap:anywhere}
    #women-shipping-slip h2,#women-shipping-slip h3{margin:0 0 5px;color:#171717}
    #women-shipping-slip p{margin:0 0 9px}
    #women-shipping-slip header{border-bottom:2px solid #222;margin-bottom:12px}
    #women-shipping-slip dl{display:grid;grid-template-columns:max-content 1fr;gap:5px 10px;margin:0 0 12px}
    #women-shipping-slip dt{font-weight:700}
    #women-shipping-slip dd{margin:0;white-space:pre-wrap}
    #women-shipping-slip ul{padding-inline-start:20px;margin:0 0 12px}
    #women-shipping-slip .slip-total{border:2px solid #222;padding:8px;margin-block:10px;font-weight:700}
    #women-shipping-slip footer{display:flex;gap:10px;margin-top:10px}
    #women-shipping-slip footer button{padding:9px 12px;border:1px solid #222;background:white;color:#111;border-radius:7px;font:inherit;cursor:pointer}
    @media print{
      @page{margin:8mm}
      html:has(#women-shipping-slip[open]),body:has(>#women-shipping-slip[open]){height:auto!important;overflow:visible!important;background:#fff!important;margin:0!important;padding:0!important}
      body:has(>#women-shipping-slip[open]) > :not(#women-shipping-slip),#women-shipping-slip footer,#women-shipping-slip .slip-screen{display:none!important}
      #women-shipping-slip::backdrop{background:transparent!important}
      #women-shipping-slip[open]{position:static!important;margin:0!important;width:100%!important;max-width:none!important;max-height:none!important;overflow:visible!important;border:0!important;border-radius:0!important}
      #women-shipping-slip .slip{padding:0!important}
    }
    </style>
    <div class="slip">
      <header><p>SELECT SHOP</p><h2 id="women-slip-title">بوليصة تجهيز الشحنة</h2><p>طلب <bdi>${data.label||data.code}</bdi></p>${data.label&&data.label!==data.code?html`<small>المرجع: <bdi>${data.code}</bdi></small>`:''}</header>
      <dl><dt>المستلم</dt><dd>${data.name}</dd><dt>التليفون</dt><dd><bdi>${data.phone}</bdi></dd>
        ${data.region ? html`<dt>المنطقة</dt><dd>${data.region}</dd>` : ''}
        <dt>العنوان</dt><dd>${data.address}</dd>
        ${data.carrier ? html`<dt>شركة الشحن</dt><dd>${data.carrier}</dd>` : ''}
        ${data.tracking ? html`<dt>رقم التتبع المسجّل</dt><dd><bdi>${data.tracking}</bdi></dd>` : ''}
      </dl>
      ${data.products?.length ? html`<h3>محتويات الشحنة</h3>${data.products.map(i=>html`<div style="break-inside:avoid">${itemCard(i,true)}</div>`)}` : data.lines.length ? html`<h3>محتويات الشحنة</h3><ul>${data.lines.map(l => html`<li>${l.title}${l.options ? html` · ${l.options}` : ''}${l.qty ? html` · الكمية: ${l.qty}` : ''}</li>`)}</ul>` : ''}
      <p class="slip-total">${data.codMinor == null ? 'لا يوجد مبلغ تحصيل عند الاستلام على هذه البوليصة' : html`المبلغ للتحصيل: <bdi>${printable.format(data.codMinor / 100)}</bdi>`}</p>
      <p>مستند من المتجر. لا ينشئ شحنة عند الناقل.</p>
      <p class="slip-screen">تقدر تختار «حفظ PDF» من شاشة الطباعة لو الخيار متاح على جهازك.</p>
      <footer><button type="button" data-print-slip>طباعة / PDF</button><button type="button" data-close-slip>إغلاق</button></footer>
    </div>`);
  const focused = document.activeElement;
  document.body.append(dialog);
  dialog.addEventListener('close', () => { dialog.remove(); if (focused?.isConnected) focused.focus(); }, { once: true });
  dialog.querySelector('[data-print-slip]').onclick = () => window.print();
  dialog.querySelector('[data-close-slip]').onclick = () => dialog.close();
  dialog.showModal();
}
