import {orderLabel,productBlock} from './order-cards.js';
import {html,icon,render} from './ui.js';
// Owner-only UI. No customer details or credentials are persisted in browser storage.
const node=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;};
// Admin button classes: secondary = outline blue, link = blue text, primary set on submit below.
let pressed=null;
const button=(text,fn,cls='btn btn-soft falcon-secondary',iconName='')=>{
  const b=node('button',text,cls);b.type='button';
  if(iconName){const s=node('span');render(s,html`${icon(iconName)}`);b.prepend(...s.childNodes);}
  b.addEventListener('click',e=>{pressed=b;fn(e);});return b;
};
const stateLabel={ready:'جاهز للمراجعة',destination_missing:'محتاج تحديد منطقة',already_sent:'مرحل بالفعل',sent:'تم الترحيل',check_required:'نتيجة غير مؤكدة — راجع رقم الأوردر',not_attempted:'لم يتم الإرسال',changed:'الطلب تغير — راجعه مجددًا',ineligible:'غير مؤهل',name_too_long:'الاسم طويل — صلّحه قبل الترحيل'};
const fieldLabel={recipientName:'اسم المستلمة',recipientAddress:'العنوان',recipientMobile:'الموبايل',recipientZoneId:'المنطقة',recipientSubzoneId:'المنطقة الفرعية',price:'مبلغ التحصيل',refNumber:'رقم الأوردر',serviceId:'الخدمة'};
// Why a row stopped, in words, from the server's state, reason and field names (never Falcon's raw text).
function why(r){
  if(r.state==='name_too_long')return 'اسم المستلمة '+r.nameLength+' حرف، والحد '+r.maxLength+'. غالبًا العنوان مكتوب في خانة الاسم: صلّح الاسم في الطلب وراجعه تاني.';
  if(r.state!=='check_required'||!r.reason)return '';
  const fields=(Array.isArray(r.fields)?r.fields:[]).map(f=>fieldLabel[f]||f).join('، ');
  if(r.reason==='validation')return 'فالكون رفض الشحنة بسبب: '+(fields||'بيانات غير مقبولة')+'. صلّح البيانات، واتأكد من لوحة فالكون إن مفيش شحنة اتعملت قبل أي محاولة.';
  if(r.reason==='permission')return 'فالكون رفض الطلب: الحساب مش مسموحله بالعملية دي.';
  return 'فالكون رجّع خطأ ('+r.reason+'). اتأكد من لوحة فالكون قبل أي محاولة.';
}
const money=minor=>new Intl.NumberFormat('ar-EG',{style:'currency',currency:'EGP'}).format(minor/100);
const choice=r=>({code:r.code,serviceId:r.serviceId,zoneId:r.zoneId,subzoneId:r.subzoneId,revision:r.revision});
export function mountFalconReview(root,source,call){
  if(!root)return;
  root.replaceChildren();
  // Any order with a Falcon shipment is listed but cannot be picked again; only confirmed, unsent orders can.
  const shown=source.filter(o=>o.public_order_code&&(o.falcon||o.status==='confirmed'));
  const confirmed=shown.filter(o=>!o.falcon),sentCount=shown.length-confirmed.length;
  const byCode=new Map(shown.map(o=>[o.public_order_code,o]));
  function identity(code,reviewRow={}){
    const o=byCode.get(code)||{};
    const info=node('span');
    info.style.cssText='display:grid;gap:4px;min-width:0;overflow-wrap:anywhere';
    const phone=String(reviewRow.recipientMobile||o.buyer_phone||'').replace(/[^0-9٠-٩]/g,'');
    const amount=reviewRow.priceMinor??o.grand_total_minor;
    const title=reviewRow.recipientName||o.buyer_name||'طلب بدون اسم';
    const meta=[reviewRow.area||o.delivery_region_label,phone.length>=4?'آخر الموبايل: '+phone.slice(-4):'',Number(o.item_quantity)>0?'القطع: '+o.item_quantity:''];
    const tag=node('bdi',orderLabel(o),'code');tag.dir='ltr';const heading=node('span');heading.style.cssText='display:flex;align-items:center;gap:10px;flex-wrap:wrap';heading.append(tag,node('b',title));info.append(heading,node('span',meta.filter(Boolean).join(' · '),'muted'));
    if(amount!=null&&amount!==''&&Number.isSafeInteger(Number(amount)))info.append(node('b',money(Number(amount)),'num'));
    info.append(productBlock(o));return info;
  }
  function reference(code){
    const link=node('a','تفاصيل الطلب ↗');
    link.href='#/orders/'+encodeURIComponent(code);link.target='_blank';link.rel='noopener noreferrer';
    link.setAttribute('aria-label','تفاصيل الطلب '+code+' في تبويب جديد');
    const line=node('div');line.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap';
    line.append(link);return line;
  }
  const selected=new Set();let reviewed=[];let busy=false,dispatchEnabled=false;
  const head=node('h3','مراجعة شحن فالكون'),tally=node('p','مستني الترحيل: '+confirmed.length+' · اترحّل: '+sentCount),count=node('p','','muted'),notice=node('p','','muted'),pick=node('div','','stack'),details=node('div','','stack');
  notice.setAttribute('role','status');
  const opener=button('اختيار الطلبات المؤكدة',()=>{pick.hidden=!pick.hidden;pick.style.display=pick.hidden?'none':'';},undefined,'check');
  pick.hidden=true;pick.style.display='none';
  const batchSize=10;
  function checkedRows(result,orders){
    if(!Array.isArray(result.rows)||result.rows.length!==orders.length||
      result.rows.some((r,i)=>r?.code!==orders[i].code))throw Error('unexpected_batch');
    return result.rows;
  }
  const review=button('مراجعة المختار',async()=>run(async()=>{
    dispatchEnabled=false;sync();
    reviewed=[];details.replaceChildren();
    const orders=[...selected].map(code=>({code})),rows=[];
    let allowed=true;
    for(let i=0;i<orders.length;i+=batchSize){
      const batch=orders.slice(i,i+batchSize);
      notice.textContent='مراجعة '+(i+1)+'–'+(i+batch.length)+' من '+orders.length;
      const r=await api('falcon.preview',{orders:batch});
      rows.push(...checkedRows(r,batch));allowed=allowed&&r.dispatchEnabled===true;
    }
    dispatchEnabled=allowed;reviewed=rows;draw();notice.textContent=dispatchEnabled?'راجع الوجهات والمبالغ قبل التأكيد.':'مراجعة فقط — الترحيل لفالكون متوقف.';
  }),undefined,'search');
  const editing=()=>!!details.querySelector('[data-falcon-editor]');
  const submit=button('تأكيد وترحيل المختار',async()=>{
    if(!dispatchEnabled||editing()||!reviewed.length||reviewed.some(r=>r.state!=='ready')||reviewed.length!==selected.size||busy)return;
    if(!window.confirm('تأكيد إرسال '+reviewed.length+' طلب لفالكون؟'))return;
    const orders=reviewed.map(choice);
    await run(async()=>{
      const results=[];
      for(let i=0;i<orders.length;i+=batchSize){
        const batch=orders.slice(i,i+batchSize);
        try {
          const r=await api('falcon.submit',{orders:batch,confirmed:true});
          const rows=checkedRows(r,batch);results.push(...rows);
          if(rows.every(x=>['sent','already_sent'].includes(x.state)))continue;
        } catch {
          results.push(...batch.map(({code})=>({code,state:'check_required'})));
        }
        notice.textContent='وقفنا عند الدفعة دي. راجع حالة كل طلب قبل أي محاولة.';
        results.push(...orders.slice(i+batch.length).map(({code})=>({code,state:'not_attempted'})));
        break;
      }
      reviewed=results;dispatchEnabled=false;
      draw();
    });
  });
  submit.className='btn btn-primary falcon-cta';submit.prepend(...(()=>{const s=node('span');render(s,html`${icon('truck')}`);return s.childNodes;})());submit.disabled=true;review.disabled=true;
  root.append(head,tally,opener,count,pick,details,notice,submit);
  for(const o of shown){
    const label=node('label','','row');const cb=node('input');cb.type='checkbox';cb.value=o.public_order_code;
    if(o.falcon){cb.disabled=true;cb.dataset.sent='true';}
    cb.addEventListener('change',()=>{
      if(busy){cb.checked=selected.has(cb.value);return;}
      cb.checked?selected.add(cb.value):selected.delete(cb.value);
      dispatchEnabled=false;reviewed=[];details.replaceChildren();sync();
    });
    const row=node('div','','card');
    row.style.cssText='display:grid;gap:8px;min-width:0';
    label.style.cssText='display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:12px;cursor:pointer';
    cb.style.cssText='width:20px;height:20px';
    label.append(cb,identity(o.public_order_code));row.append(label);
    if(o.falcon){const done=o.falcon.state==='sent';const badge=node('span',done?'مرحل ✓':'قيد الإرسال — راجعه','badge '+(done?'info':'warn'));const line=node('div');line.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap';line.append(badge);if(o.falcon.tracking){const t=node('bdi',o.falcon.tracking,'code');t.dir='ltr';line.append(t);}row.append(line);label.style.cursor='default';}
    row.append(reference(o.public_order_code));pick.append(row);
  }
  if(confirmed.length){
    const all=button('تحديد كل اللي لسه ما اترحّلش',()=>{
      if(busy)return;
      const select=selected.size!==confirmed.length;selected.clear();
      for(const cb of pick.querySelectorAll('input:not([data-sent])')){cb.checked=select;if(select)selected.add(cb.value);}
      dispatchEnabled=false;reviewed=[];details.replaceChildren();notice.textContent='';sync();
    });
    all.className='btn btn-sm falcon-link';all.dataset.chooseAll='true';pick.prepend(all);
  }
  pick.append(review);
  if(!confirmed.length)pick.prepend(node('p','لا توجد طلبات مؤكدة في القائمة الحالية.','muted'));
  function sync(){
    count.textContent='المختار: '+selected.size+' من '+confirmed.length;
    const all=pick.querySelector('[data-choose-all]');
    if(all){all.disabled=busy;all.textContent=selected.size===confirmed.length?'إلغاء تحديد الكل':'تحديد كل اللي لسه ما اترحّلش';}
    review.disabled=busy||selected.size===0;
    submit.hidden=!dispatchEnabled;submit.style.display=dispatchEnabled?'':'none';
    submit.disabled=!dispatchEnabled||busy||editing()||!reviewed.length||reviewed.length!==selected.size||reviewed.some(r=>r.state!=='ready');
    for(const e of pick.querySelectorAll('input'))e.disabled=busy||e.dataset.sent==='true';
    for(const e of details.querySelectorAll('button,select'))e.disabled=busy;
  }
  async function api(op,args){
    const r=await call(op,args);
    if(r.outcome!=='ok'&&r.outcome!=='saved')throw Error(r.outcome||'unavailable');
    return r;
  }
  async function run(fn){
    if(busy)return;busy=true;notice.textContent='جاري التنفيذ…';
    // The pressed button shows a spinner and "جاري التنفيذ…" until the call ends.
    const b=pressed&&root.contains(pressed)?pressed:null,label=b?[...b.childNodes]:[];
    if(b){const spin=node('span','','spin');spin.setAttribute('aria-hidden','true');b.replaceChildren(spin,'جاري التنفيذ…');b.setAttribute('aria-busy','true');}
    sync();
    try {await fn();if(notice.textContent==='جاري التنفيذ…')notice.textContent='تمت المراجعة.';}
    catch {notice.textContent='الخدمة غير متاحة أو غير مفعلة. لم يتم تأكيد أي إرسال.';}
    finally{busy=false;if(b){b.replaceChildren(...label);b.removeAttribute('aria-busy');}sync();}
  }
  function draw(){
    details.replaceChildren();
    for(const r of reviewed){
      const card=node('section','','card stack');if(r.state!=='ready')card.append(identity(r.code,r));
      card.append(node('b',r.state==='check_required'&&r.reason?'فالكون رفض الطلب':stateLabel[r.state]||'راجع الطلب'));if(why(r))card.append(node('p',why(r)));card.append(reference(r.code));
      if(r.state==='ready'){
        card.append(node('bdi',orderLabel(byCode.get(r.code)||{public_order_code:r.code}),'code'),productBlock(byCode.get(r.code)));
        for(const [k,v] of [['الاسم',r.recipientName],['الموبايل',r.recipientMobile],['العنوان',r.address],['الخدمة',r.service],['المنطقة',r.zone],['المنطقة الفرعية',r.subzone],['مبلغ التحصيل',money(r.priceMinor)]])card.append(node('p',k+': '+v));
      }
      if(r.tracking){card.append(node('p','رقم التتبع: '+r.tracking));if(r.falconStatus)card.append(node('p','حالة الشحنة: '+r.falconStatus));try{const url=new URL(r.trackingUrl);if(url.protocol==='https:'){const a=node('a','تتبع الشحنة');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';card.append(a);}}catch{/* invalid URL omitted */}}
      if(r.state==='check_required')card.append(button('مراجعة رقم الأوردر فقط',()=>run(async()=>{const out=await api('falcon.reconcile',{code:r.code});reviewed=reviewed.map(x=>x.code===r.code?out.row:x);draw();})));
      if(['ready','destination_missing'].includes(r.state))card.append(button('تحديد / تعديل المنطقة',()=>run(()=>edit(card,r)),'btn btn-sm falcon-link'));
      details.append(card);
    }
    sync();
  }
  async function edit(card,r){
    if(editing()){notice.textContent='طبّق تعديل المنطقة المفتوح أو الغيه الأول.';return;}
    const form=node('div','','stack');
    const opts=(label,items)=>{const field=node('label',label+' ');const s=node('select','','input');const empty=node('option','اختر');empty.value='';s.append(empty);for(const i of items){const o=node('option',i.name);o.value=String(i.id);s.append(o);}field.append(s);return {field,s};};
    const cat=await api('falcon.catalog',{});const service=opts('الخدمة',cat.services),zone=opts('المنطقة',[]),sub=opts('المنطقة الفرعية',[]);
    function replace(s,items){const blank=node('option','اختر');blank.value='';s.replaceChildren(blank);for(const i of items){const o=node('option',i.name);o.value=String(i.id);s.append(o);}}
    service.s.addEventListener('change',()=>run(async()=>{replace(zone.s,[]);replace(sub.s,[]);if(service.s.value)replace(zone.s,(await api('falcon.catalog',{serviceId:Number(service.s.value)})).zones);}));
    zone.s.addEventListener('change',()=>run(async()=>{replace(sub.s,[]);if(zone.s.value)replace(sub.s,(await api('falcon.catalog',{serviceId:Number(service.s.value),zoneId:Number(zone.s.value)})).subzones);}));
    function ids(){return {serviceId:Number(service.s.value),zoneId:Number(zone.s.value),subzoneId:Number(sub.s.value)};}
    async function apply(save){
      const i=ids();if(Object.values(i).some(n=>!n)){notice.textContent='اختار الخدمة والمنطقة والمنطقة الفرعية.';return;}
      if(save){if(!r.regionKey||!window.confirm('حفظ الربط الافتراضي لهذه المنطقة للأوردرات القادمة؟'))return;await api('falcon.map_region',{regionKey:r.regionKey,...i});}
      const out=await api('falcon.preview',{orders:[{code:r.code,...i}]});dispatchEnabled=dispatchEnabled&&out.dispatchEnabled===true;reviewed=reviewed.map(x=>x.code===r.code?out.rows[0]:x);draw();
    }
    form.append(node('p','منطقة المتجر: '+(r.regionKey||r.area||'غير محددة')),service.field,zone.field,sub.field,button('استخدم لهذا الأوردر فقط',()=>run(()=>apply(false))));
    if(r.regionKey)form.append(button('حفظ الربط الافتراضي',()=>run(()=>apply(true))));
    form.append(button('إلغاء تعديل المنطقة',()=>{if(!busy){form.remove();sync();notice.textContent='تم إلغاء التعديل.';}}));
    form.dataset.falconEditor='true';card.append(form);
  }
  sync();
}
