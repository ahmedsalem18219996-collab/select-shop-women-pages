import {html,render} from './ui.js';
import {CONFIG} from './config.js';

export function orderLabel(o){
  return Number.isSafeInteger(o?.short_no)&&o.short_no>=1001?'#'+o.short_no:'الرقم المختصر غير متاح';
}
const options=i=>Array.isArray(i?.option_selections)?i.option_selections:[];
const key=i=>JSON.stringify([i.product_public_code,options(i).map(o=>[o.name,o.value]).sort()]);
export function illustratedLines(order,lines){
  const photos=new Map();
  for(const i of order.card_items||[]){
    const k=key(i);
    if(!photos.has(k))photos.set(k,i);
    else if(photos.get(k)?.photo!==i.photo)photos.set(k,null);
  }
  return lines.map(i=>{
    const m=photos.get(key(i));
    return {...i,photo:m?.photo,generic:m?.generic};
  });
}
export function itemFacts(i){
  const facts=options(i).filter(o=>o?.value).map(o=>[String(o.name||'اختيار'),String(o.value)]);
  for(const name of ['اللون','المقاس'])if(!facts.some(([n])=>n===name))facts.push([name,'غير مسجل']);
  return facts;
}
// Only our own product-media paths; anything else has no photo.
export function photoUrl(item){
  const path=item?.photo;
  return typeof path==='string'&&/^media\/[a-zA-Z0-9_./-]+$/.test(path)&&!path.includes('..')?CONFIG.storagePublic+'product-media/'+path:null;
}
export function picture(item,eager){
  const url=photoUrl(item);
  if(!url)return html`<small class="muted">بدون صورة</small>`;
  return html`<img src="${url}" width="62" height="76" style="width:62px;height:76px;object-fit:contain;border-radius:9px;background:#fff" alt="${item.generic?'صورة عامة':'صورة المنتج'}" loading="${eager?'eager':'lazy'}" decoding="async" referrerpolicy="no-referrer">`;
}
export function itemCard(i,eager=false){
  return html`<span style="display:grid;grid-template-columns:62px minmax(0,1fr);align-items:center;gap:10px;margin:8px 0;white-space:normal;overflow-wrap:anywhere;text-align:start;line-height:1.6">
    <span>${picture(i,eager)}</span>
    <span style="display:grid;gap:3px">
      <strong>${i.product_title||i.product_public_code||'منتج'} × ${i.quantity}</strong>
      <span style="display:flex;flex-wrap:wrap;gap:4px 10px">${itemFacts(i).map(([n,v])=>html`<span>${n}: <bdi style="font-weight:700">${v}</bdi></span>`)}</span>
      ${i.generic&&i.photo?html`<small class="muted">صورة عامة للمنتج</small>`:''}
    </span></span>`;
}
export function itemCards(o){
  return html`${(o?.card_items||[]).map(i=>itemCard(i))}`;
}
export function productBlock(o){
  const box=document.createElement('span');
  box.style.cssText='display:block;min-width:0';
  render(box,itemCards(o));
  return box;
}
