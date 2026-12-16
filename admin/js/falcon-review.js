// Shipping page: send every confirmed, unsent order to Falcon in one step, and list what was sent.
// Owner-only UI. Loads its own lists, so the filters on the orders page never change what is shown here.
import {itemFacts,orderLabel,photoUrl} from './order-cards.js?rev=20261217-ship-items';
import {falconBadges} from './falcon-status.js';
import {showProductPick} from './product-pick.js?rev=20261217-ship-items';
import {html,icon,render,$,$$,money} from './ui.js';

const BATCH=10,LIMIT=100,DONE_STAGES=['delivered','return_requested','returned'];
const fieldLabel={recipientName:'اسم المستلمة',recipientAddress:'العنوان',recipientMobile:'الموبايل',recipientZoneId:'المنطقة',recipientSubzoneId:'المنطقة الفرعية',price:'مبلغ التحصيل',refNumber:'رقم الأوردر',serviceId:'الخدمة'};
// Why an order was left behind, in words, from the server's state, reason and field names (never Falcon's raw text).
export function why(r){
  if(r.state==='name_too_long')return 'الاسم طويل: '+r.nameLength+' حرف والحد '+r.maxLength+'. غالبًا العنوان مكتوب في خانة الاسم.';
  if(r.state==='destination_missing')return 'المنطقة مش مربوطة بفالكون'+(r.area?': '+r.area:'')+'.';
  if(r.state==='changed')return 'الطلب اتغيّر أثناء الإرسال. اضغط ابعت تاني.';
  if(r.state==='ineligible')return 'الطلب مش مؤكد.';
  if(r.state==='already_sent')return 'اتبعت قبل كده.';
  if(r.state==='not_attempted')return 'متبعتش: وقفنا قبله بسبب نتيجة غير مؤكدة.';
  if(r.state==='check_required'&&r.reason==='validation')return 'فالكون رفض الشحنة بسبب: '+((Array.isArray(r.fields)?r.fields:[]).map(f=>fieldLabel[f]||f).join('، ')||'بيانات غير مقبولة')+'.';
  if(r.state==='check_required'&&r.reason==='permission')return 'فالكون رفض: الحساب مش مسموحله بالعملية دي.';
  if(r.state==='check_required')return 'نتيجة غير مؤكدة. اتأكد من لوحة فالكون قبل أي محاولة.';
  return 'راجع الطلب.';
}
const choice=r=>({code:r.code,serviceId:r.serviceId,zoneId:r.zoneId,subzoneId:r.subzoneId,revision:r.revision});
function checkedRows(result,batch){
  if(result?.outcome!=='ok'||!Array.isArray(result.rows)||result.rows.length!==batch.length||
    result.rows.some((r,i)=>r?.code!==batch[i].code))throw Error('unexpected_batch');
  return result.rows;
}
const chunks=list=>Array.from({length:Math.ceil(list.length/BATCH)},(_,i)=>list.slice(i*BATCH,i*BATCH+BATCH));

// One row per piece: 56px square photo (or a grey box), name, colour, size and quantity.
function shipItems(o){
  const items=Array.isArray(o.card_items)?o.card_items:[];
  if(!items.length)return '';
  return html`<span style="display:grid;gap:8px" data-ship-items>${items.map(i=>{
    const url=photoUrl(i),f=Object.fromEntries(itemFacts(i)),title=i.product_title||i.product_public_code||'منتج';
    return html`<span data-ship-item style="display:grid;grid-template-columns:56px minmax(0,1fr);gap:10px;align-items:center;min-width:0">
      ${url?html`<button type="button" data-ship-photo="${url}" aria-label="${'تكبير صورة '+title}" style="width:56px;height:56px;padding:0;border:0;border-radius:8px;overflow:hidden;background:var(--surface-2);cursor:zoom-in">
          <img src="${url}" alt="" width="56" height="56" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="width:56px;height:56px;object-fit:cover;display:block"></button>`
        :html`<span role="img" aria-label="بدون صورة" style="width:56px;height:56px;border-radius:8px;background:var(--surface-2);display:grid;place-items:center;color:var(--muted)">${icon('image')}</span>`}
      <span style="display:grid;gap:2px;min-width:0;line-height:1.5">
        <span><b>${title}</b> <b class="num" dir="ltr">×${i.quantity}</b></span>
        <small class="muted">اللون: <bdi>${f['اللون']}</bdi> · المقاس: <bdi>${f['المقاس']}</bdi></small>
      </span></span>`;})}</span>`;
}
function zoomPhoto(url){
  let d=document.getElementById('women-ship-photo');
  if(!d){
    d=document.createElement('dialog');d.id='women-ship-photo';
    d.style.cssText='padding:0;border:0;border-radius:12px;max-width:min(92vw,560px);background:#fff';
    d.addEventListener('click',()=>d.close());
    document.body.append(d);
  }
  render(d,html`<img src="${url}" alt="صورة القطعة" referrerpolicy="no-referrer" style="display:block;max-width:100%;max-height:80vh;object-fit:contain"><button type="button" class="btn btn-soft" style="width:100%;min-height:44px">إغلاق</button>`);
  d.showModal();
}

export function mountFalconShip(root,call){
  if(!root)return;
  const problems=new Map();// code -> row the server left behind; kept across reloads so the reason stays visible
  let busy=false,notice='';
  const say=text=>{notice=text;const line=$('[data-ship-notice]',root);if(line)line.textContent=text;};
  async function load(){
    const [open,recent]=await Promise.all([call('orders.list',{status:'confirmed',limit:LIMIT}),call('orders.list',{limit:LIMIT})]);
    if(open?.outcome!=='ok'||recent?.outcome!=='ok'||!Array.isArray(open.data)||!Array.isArray(recent.data)){
      render(root,html`<p class="err" role="alert">تعذر تحميل الطلبات. حدّث الصفحة.</p>`);return;
    }
    // Owner rule 2026-12-16: an order already delivered or coming back is never waiting to ship.
    const waiting=open.data.filter(o=>o.public_order_code&&!o.falcon&&!DONE_STAGES.includes(o.stage));
    const seen=new Set(),sent=[...open.data,...recent.data].filter(o=>o.falcon&&o.public_order_code&&!seen.has(o.public_order_code)&&seen.add(o.public_order_code));
    // shortcut: lists stop at 100 orders (server cap); say so instead of hiding the rest. Page through them if the shop outgrows it.
    draw(waiting,sent,open.data.length>=LIMIT,recent.data.length>=LIMIT);
  }
  function draw(waiting,sent,waitingCapped,sentCapped){
    render(root,html`
      <section class="card stack" data-ship-waiting aria-labelledby="ship-waiting-h">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h3 id="ship-waiting-h">لسه ما اتبعتش (${waiting.length})</h3>
          ${waiting.length?html`<button type="button" class="btn btn-soft falcon-secondary" data-pick-open>${icon('box')}تجميع حسب المنتج</button>`:''}</div>
        ${waitingCapped?html`<p class="muted">بيظهر أول ${LIMIT} طلب بس. ابعتهم وبعدين حدّث الصفحة.</p>`:''}
        ${waiting.length?html`<div class="stack">${waiting.map(o=>{const p=problems.get(o.public_order_code);return html`
          <label class="card" data-ship-order="${o.public_order_code}" style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:start;cursor:pointer;min-height:44px">
            <input type="checkbox" value="${o.public_order_code}" checked style="width:22px;height:22px;margin-top:2px">
            <span style="display:grid;gap:4px;min-width:0;overflow-wrap:anywhere">
              <span style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><bdi class="code" dir="ltr">${orderLabel(o)}</bdi><b>${o.buyer_name||'طلب بدون اسم'}</b></span>
              ${shipItems(o)}
              <span class="muted">${[o.delivery_region_label,Number(o.item_quantity)>0?'القطع: '+o.item_quantity:''].filter(Boolean).join(' · ')}</span>
              <b class="num">${money(o.grand_total_minor)}</b>
              ${p?html`<span style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="badge warn">اتساب</span><span data-ship-why>${why(p)}</span></span>`:''}
            </span>
          </label>`;})}</div>
          <button type="button" class="btn btn-primary falcon-cta" data-send-all>${icon('truck')}<span data-send-label>ابعت الكل لفالكون (${waiting.length})</span></button>`
        :html`<p class="muted">مفيش طلبات مؤكدة مستنية الشحن.</p>`}
        <p class="muted" role="status" data-ship-notice>${notice}</p>
      </section>
      <section class="card stack" data-ship-sent aria-labelledby="ship-sent-h" style="margin-top:14px">
        <h3 id="ship-sent-h">اتبعت (${sent.length})</h3>
        ${sentCapped?html`<p class="muted">بيظهر آخر ${LIMIT} طلب بس.</p>`:''}
        ${sent.length?html`<div class="stack">${sent.map(o=>html`
          <div class="card" data-sent-order="${o.public_order_code}" style="display:grid;gap:6px;min-width:0;overflow-wrap:anywhere">
            <span style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><bdi class="code" dir="ltr">${orderLabel(o)}</bdi><b>${o.buyer_name||'طلب بدون اسم'}</b>
              ${o.falcon.state==='sent'?'':html`<span class="badge warn">نتيجة غير مؤكدة — راجع لوحة فالكون</span>`}</span>
            ${shipItems(o)}
            <span class="row" style="flex-wrap:wrap;gap:6px">${falconBadges(o)}</span>
          </div>`)}</div>`:html`<p class="muted">لسه مفيش شحنات.</p>`}
      </section>`);
    $('[data-pick-open]',root)?.addEventListener('click',()=>showProductPick(waiting));
    // preventDefault: the photo sits inside the order's <label>, so a tap must not untick the order.
    $$('[data-ship-photo]',root).forEach(b=>b.addEventListener('click',e=>{e.preventDefault();zoomPhoto(b.dataset.shipPhoto);}));
    const button=$('[data-send-all]',root),boxes=$$('input[type=checkbox]',root);
    const picked=()=>boxes.filter(b=>b.checked).map(b=>b.value);
    const sync=()=>{
      if(!button)return;const n=picked().length;
      $('[data-send-label]',button).textContent=(n===boxes.length?'ابعت الكل لفالكون (':'ابعت المختار لفالكون (')+n+')';
      button.disabled=busy||n===0;boxes.forEach(b=>{b.disabled=busy;});
    };
    boxes.forEach(b=>b.addEventListener('change',sync));
    button?.addEventListener('click',async()=>{
      if(busy)return;busy=true;sync();
      const label=[...button.childNodes];button.setAttribute('aria-busy','true');
      try{await send(picked());}
      catch{say('الخدمة مش متاحة دلوقتي. متأكدناش من إرسال أي طلب في الدفعة الأخيرة؛ راجع لوحة فالكون قبل أي محاولة.');}
      finally{busy=false;if(button.isConnected){button.replaceChildren(...label);button.removeAttribute('aria-busy');sync();}}
      await load();
    });
    sync();
  }
  async function send(codes){
    // 1) Review every picked order. Nothing is sent until the whole review is back.
    const reviewed=[];let enabled=true;
    try{
      for(const [i,batch] of chunks(codes.map(code=>({code}))).entries()){
        say('بنراجع '+(i*BATCH+1)+'–'+(i*BATCH+batch.length)+' من '+codes.length+'…');
        const r=await call('falcon.preview',{orders:batch});
        reviewed.push(...checkedRows(r,batch));enabled=enabled&&r.dispatchEnabled===true;
      }
    }catch{say('تعذرت المراجعة. متبعتش أي طلب.');return;}
    for(const r of reviewed){if(r.state==='ready')problems.delete(r.code);else problems.set(r.code,r);}
    const ready=reviewed.filter(r=>r.state==='ready'),skipped=reviewed.length-ready.length;
    if(!enabled){say('الإرسال لفالكون متوقف من الإعدادات. متبعتش أي طلب.');return;}
    if(!ready.length){say('مفيش طلب جاهز. السبب مكتوب جنب كل طلب.');return;}
    if(!window.confirm('هيتبعت '+ready.length+' طلب لفالكون'+(skipped?'، ويتساب '+skipped+' فيهم مشكلة':'')+'. متأكد؟')){say('اتلغى. متبعتش أي طلب.');return;}
    // 2) Send only the reviewed revision of each ready order. Stop at the first batch that is not fully confirmed.
    let sent=0,stopped=false;
    for(const [i,batch] of chunks(ready.map(choice)).entries()){
      say('بنبعت '+(i*BATCH+1)+'–'+(i*BATCH+batch.length)+' من '+ready.length+'…');
      let rows;
      try{rows=checkedRows(await call('falcon.submit',{orders:batch,confirmed:true}),batch);}
      catch{rows=batch.map(({code})=>({code,state:'check_required'}));}
      for(const r of rows){if(['sent','already_sent'].includes(r.state)){if(r.state==='sent')sent++;problems.delete(r.code);}else problems.set(r.code,r);}
      if(rows.every(r=>['sent','already_sent'].includes(r.state)))continue;
      for(const {code} of ready.slice((i+1)*BATCH))problems.set(code,{code,state:'not_attempted'});
      stopped=true;break;
    }
    say('اتبعت '+sent+(skipped?' · اتساب '+skipped:'')+(stopped?'. وقفنا عند دفعة نتيجتها مش مؤكدة: راجع لوحة فالكون قبل أي محاولة.':'.'));
  }
  render(root,html`<p class="muted">بنحمّل الطلبات…</p>`);
  load();
}
