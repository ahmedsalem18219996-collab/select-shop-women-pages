// Owner-only UI. No customer details or credentials are persisted in browser storage.
const node=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,fn)=>{const b=node('button',text,'btn');b.type='button';b.addEventListener('click',fn);return b;};
const stateLabel={ready:'جاهز للمراجعة',destination_missing:'محتاج تحديد منطقة',already_sent:'مرحل بالفعل',sent:'تم الترحيل',check_required:'نتيجة غير مؤكدة — راجع رقم الأوردر',not_attempted:'لم يتم الإرسال',changed:'الطلب تغير — راجعه مجددًا',ineligible:'غير مؤهل'};
const money=minor=>new Intl.NumberFormat('ar-EG',{style:'currency',currency:'EGP'}).format(minor/100);
const choice=r=>({code:r.code,serviceId:r.serviceId,zoneId:r.zoneId,subzoneId:r.subzoneId,revision:r.revision});
export function mountFalconReview(root,source,call){
  if(!root)return;
  root.replaceChildren();
  const confirmed=source.filter(o=>o.status==='confirmed'&&o.public_order_code);
  const selected=new Set();let reviewed=[];let busy=false,dispatchEnabled=false;
  const head=node('h3','مراجعة شحن فالكون'),count=node('p','0 / 10','muted'),notice=node('p','','muted'),pick=node('div','','stack'),details=node('div','','stack');
  notice.setAttribute('role','status');
  const opener=button('اختيار الطلبات المؤكدة',()=>{pick.hidden=!pick.hidden;});
  pick.hidden=true;
  const review=button('مراجعة المختار',async()=>run(async()=>{
    dispatchEnabled=false;sync();
    const r=await api('falcon.preview',{orders:[...selected].map(code=>({code}))});
    dispatchEnabled=r.dispatchEnabled===true;reviewed=r.rows;draw();notice.textContent=dispatchEnabled?'راجع الوجهات والمبالغ قبل التأكيد.':'مراجعة فقط — الترحيل لفالكون متوقف.';
  }));
  const editing=()=>!!details.querySelector('[data-falcon-editor]');
  const submit=button('تأكيد وترحيل المختار',async()=>{
    if(!dispatchEnabled||editing()||!reviewed.length||reviewed.some(r=>r.state!=='ready')||reviewed.length!==selected.size||busy)return;
    if(!window.confirm('تأكيد إرسال '+reviewed.length+' طلب لفالكون؟'))return;
    const orders=reviewed.map(choice);
    await run(async()=>{
      try { const r=await api('falcon.submit',{orders,confirmed:true});reviewed=r.rows; }
      catch { reviewed=orders.map(r=>({code:r.code,state:'check_required'}));notice.textContent='النتيجة غير مؤكدة. راجع رقم الأوردر قبل أي محاولة.'; }
      draw();
    });
  });
  submit.className='btn btn-primary';submit.disabled=true;review.disabled=true;
  root.append(head,opener,count,pick,details,notice,submit);
  for(const o of confirmed){
    const label=node('label','','row');const cb=node('input');cb.type='checkbox';cb.value=o.public_order_code;
    cb.addEventListener('change',()=>{
      if(busy){cb.checked=selected.has(cb.value);return;}
      if(cb.checked&&selected.size===10){cb.checked=false;notice.textContent='الحد الأقصى 10 طلبات.';return;}
      cb.checked?selected.add(cb.value):selected.delete(cb.value);
      dispatchEnabled=false;reviewed=[];details.replaceChildren();sync();
    });
    label.append(cb,node('span',o.public_order_code));pick.append(label);
  }
  pick.append(review);
  if(!confirmed.length)pick.prepend(node('p','لا توجد طلبات مؤكدة في القائمة الحالية.','muted'));
  function sync(){
    count.textContent=selected.size+' / 10';
    review.disabled=busy||selected.size===0;
    submit.hidden=!dispatchEnabled;
    submit.disabled=!dispatchEnabled||busy||editing()||!reviewed.length||reviewed.length!==selected.size||reviewed.some(r=>r.state!=='ready');
    for(const e of pick.querySelectorAll('input'))e.disabled=busy||(!e.checked&&selected.size===10);
    for(const e of details.querySelectorAll('button,select'))e.disabled=busy;
  }
  async function api(op,args){
    const r=await call(op,args);
    if(r.outcome!=='ok'&&r.outcome!=='saved')throw Error(r.outcome||'unavailable');
    return r;
  }
  async function run(fn){
    if(busy)return;busy=true;notice.textContent='جاري التنفيذ…';sync();
    try {await fn();if(notice.textContent==='جاري التنفيذ…')notice.textContent='تمت المراجعة.';}
    catch {notice.textContent='الخدمة غير متاحة أو غير مفعلة. لم يتم تأكيد أي إرسال.';}
    finally{busy=false;sync();}
  }
  function draw(){
    details.replaceChildren();
    for(const r of reviewed){
      const card=node('section','','card stack');card.append(node('b',r.code+' — '+(stateLabel[r.state]||'راجع الطلب')));
      if(r.state==='ready'){
        for(const [k,v] of [['الاسم',r.recipientName],['الموبايل',r.recipientMobile],['العنوان',r.address],['الخدمة',r.service],['المنطقة',r.zone],['المنطقة الفرعية',r.subzone],['مبلغ التحصيل',money(r.priceMinor)]])card.append(node('p',k+': '+v));
      }
      if(r.tracking){card.append(node('p','رقم التتبع: '+r.tracking));if(r.falconStatus)card.append(node('p','حالة الشحنة: '+r.falconStatus));try{const url=new URL(r.trackingUrl);if(url.protocol==='https:'){const a=node('a','تتبع الشحنة');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';card.append(a);}}catch{/* invalid URL omitted */}}
      if(r.state==='check_required')card.append(button('مراجعة رقم الأوردر فقط',()=>run(async()=>{const out=await api('falcon.reconcile',{code:r.code});reviewed=reviewed.map(x=>x.code===r.code?out.row:x);draw();})));
      if(['ready','destination_missing'].includes(r.state))card.append(button('تحديد / تعديل المنطقة',()=>run(()=>edit(card,r))));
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
