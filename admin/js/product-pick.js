// «تجميع حسب المنتج» for orders not yet sent: what to pull from stock, and for which orders.
// Screen shows photos and order links; print is black and white: product names, quantities and order numbers only.
import {groupByProduct} from './product-groups.mjs';
import {picture} from './order-cards.js';
import {html,render} from './ui.js';

const ID='women-product-pick';
export function showProductPick(orders){
  if(document.getElementById(ID))return;
  const groups=groupByProduct(orders),pieces=groups.reduce((n,g)=>n+g.total,0);
  const dialog=document.createElement('dialog');
  dialog.id=ID;dialog.dir='rtl';dialog.lang='ar';dialog.setAttribute('aria-labelledby','pick-title');
  render(dialog,html`
    <style>
    #${ID}{width:min(96vw,44rem);max-height:92dvh;padding:0;border:1px solid #a8a8a8;border-radius:14px;color:#171717;background:#fff;font:16px/1.55 system-ui,sans-serif;overflow:auto}
    #${ID}::backdrop{background:#0009}
    #${ID} .pick{padding:18px;overflow-wrap:anywhere}
    #${ID} h2,#${ID} h3{margin:0 0 6px;color:#171717}
    #${ID} header{border-bottom:2px solid #222;margin-bottom:12px;padding-bottom:6px}
    #${ID} section{border:1px solid #bbb;border-radius:10px;padding:12px;margin-bottom:12px;break-inside:avoid}
    #${ID} .pick-head{display:grid;grid-template-columns:62px minmax(0,1fr);gap:10px;align-items:center}
    #${ID} table{width:100%;border-collapse:collapse;margin-top:8px}
    #${ID} th,#${ID} td{border-bottom:1px solid #ddd;padding:6px 4px;text-align:start;vertical-align:top}
    #${ID} td.n{font-weight:700;white-space:nowrap}
    #${ID} a{color:#0b4bd8;margin-inline-end:8px;display:inline-block;min-height:28px}
    #${ID} footer{display:flex;gap:10px;flex-wrap:wrap;position:sticky;bottom:0;background:#fff;padding:12px 18px;border-top:1px solid #ddd}
    #${ID} footer button{min-height:44px;padding:9px 14px;border:1px solid #222;background:#fff;color:#111;border-radius:8px;font:inherit;cursor:pointer}
    #${ID} .print-only{display:none}
    @media print{
      @page{margin:8mm}
      html:has(#${ID}[open]),body:has(>#${ID}[open]){height:auto!important;overflow:visible!important;background:#fff!important;margin:0!important;padding:0!important}
      body:has(>#${ID}[open]) > :not(#${ID}),#${ID} footer,#${ID} .pick-photo,#${ID} .screen-only{display:none!important}
      #${ID} .print-only{display:inline!important}
      #${ID}::backdrop{background:transparent!important}
      #${ID}[open]{position:static!important;margin:0!important;width:100%!important;max-width:none!important;max-height:none!important;overflow:visible!important;border:0!important;border-radius:0!important}
      #${ID} .pick{padding:0!important}
      #${ID} *{color:#000!important;background:#fff!important}
      #${ID} .pick-head{grid-template-columns:1fr!important}
    }
    </style>
    <div class="pick">
      <header><h2 id="pick-title">تجميع حسب المنتج</h2><p>طلبات لسه ما اتبعتش: ${orders.length} طلب · ${pieces} قطعة</p></header>
      ${groups.length?groups.map(g=>html`<section data-pick-product="${g.code}">
        <div class="pick-head"><span class="pick-photo">${picture(g,true)}</span>
          <span><h3>${g.title}</h3><span>${g.code?html`<bdi>${g.code}</bdi> · `:''}الإجمالي: <b>${g.total}</b> قطعة</span></span></div>
        <table><thead><tr><th>اللون × المقاس</th><th>القطع</th><th>الأوردرات</th></tr></thead><tbody>
          ${g.variants.map(v=>html`<tr data-pick-variant><td>${v.facts.map(([,value])=>value).join(' × ')}</td><td class="n">${v.quantity}</td>
            <td><span class="screen-only">${v.orders.map(o=>html`<a href="#/orders/${encodeURIComponent(o.code)}" target="_blank" rel="noopener noreferrer"><bdi>${o.label}</bdi></a>`)}</span>
              <span class="print-only">${v.orders.map(o=>o.label).join('، ')}</span></td></tr>`)}
        </tbody></table></section>`):html`<p>مفيش منتجات في الطلبات دي.</p>`}
    </div>
    <footer><button type="button" data-print-pick>طباعة</button><button type="button" data-close-pick>إغلاق</button></footer>`);
  const focused=document.activeElement;
  document.body.append(dialog);
  dialog.addEventListener('close',()=>{dialog.remove();if(focused?.isConnected)focused.focus();},{once:true});
  dialog.querySelector('[data-print-pick]').onclick=()=>window.print();
  dialog.querySelector('[data-close-pick]').onclick=()=>dialog.close();
  dialog.showModal();
}
