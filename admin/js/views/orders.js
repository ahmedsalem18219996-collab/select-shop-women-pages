import { orderLabel, itemCard, itemCards, illustratedLines, itemFacts } from '../order-cards.js';
import { t } from '../i18n.js';
import { html, render, $, $$, icon, money, fmtNum, ago, date, statusBadge, skRows, confirmDialog, withBusy, done, fail, debounce, toMinor, sheet, closeLayer, island } from '../ui.js';
import { call } from '../api.js';
import { chooseOrderReason, mountOrderFollowup, mountTodayCalls, snapshotItems } from '../order-followup.js';
import { activityLine } from './dashboard.js';
import { shippingSlipData } from '../shipping-slip-data.mjs';
import { showShippingSlip } from '../shipping-slip.js';
import { falconBadges } from '../falcon-status.js';
import { isWaitingForFalcon } from '../falcon-waiting.mjs?rev=20261219-quick-confirm';
import { canQuickConfirm, quickConfirmArgs } from '../quick-confirm.mjs?rev=20261219-quick-confirm';

const SENT_TO_FALCON = 'الطلب ده اترحّل لفالكون؛ الغيه عندهم الأول';
const TRASH_MESSAGES = { falcon_dispatched: SENT_TO_FALCON, already_trashed: 'الطلب ده محذوف بالفعل.', not_trashed: 'الطلب ده مش في المحذوفة.' };
const trashFail = (r) => TRASH_MESSAGES[r?.outcome] ? island('error', TRASH_MESSAGES[r.outcome]) : fail(r);

const STAGES = ['preparing', 'shipped', 'delivered'];
const NEXT = { null: ['preparing'], preparing: ['shipped'], shipped: ['delivered', 'returned'], delivered: ['return_requested'], return_requested: ['returned', 'delivered'] };

// UTF-8 BOM CSV is directly editable in Excel without putting buyer data on a third-party service.
// Prefix spreadsheet formula triggers so untrusted notes/addresses cannot execute as Excel formulas.
const csvCell = (value) => {
  let text = String(value ?? '').replace(/\u0000/g, '');
  if (/^\s*[=+@-]/.test(text) || /^\s*[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
};
function orderShippingRow(data) {
  const o = data?.order || {}, f = data?.fulfillment || {};
  const lines = snapshotItems(o);
  const summary = lines.map(x => {
    const sizes = itemFacts(x).map(([k,v]) => k+': '+v).join(' / ');
    return [x.product_title || x.product_public_code || 'منتج', sizes, '×' + (x.quantity ?? 1)].filter(Boolean).join(' ');
  }).join(' | ');
  return [o.short_no, o.created_at, o.status, o.buyer_name, o.buyer_phone,
    o.delivery_region_label, o.delivery_address, o.delivery_notes, summary,
    lines.reduce((total,x)=>total+(Number(x.quantity)||0),0),
    Number(o.merchandise_subtotal_minor || 0)/100,
    Number(o.shipping_total_minor || 0)/100,
    Number(o.grand_total_minor || 0)/100,
    o.payment_method === 'cod' ? 'الدفع عند الاستلام' : (o.payment_method || ''),
    f.carrier || '', f.tracking_code || ''];
}
async function exportShippingCsv(button, state) {
  if (!confirm('تحميل بيانات عملاء الشحن على جهازك؟ احتفظ بالملف بأمان وشاركه مع شركة الشحن فقط.')) return;
  const original = button.textContent;
  button.disabled = true;
  button.textContent = 'بنجهز ملف الشحن…';
  try {
    // Existing privileged API caps lists to 100. Never silently export a partial batch.
    const result = await call('orders.list', {
      status: (['active', 'trash'].includes(state.status) ? 'confirmed' : (state.status || 'confirmed')), q: state.q || null, stage: state.stage || null, limit: 100
    });
    if (result.outcome !== 'ok' || !Array.isArray(result.data)) { fail(result); return; }
    if (result.data.length >= 100) {
      alert('فيه 100 طلب أو أكتر مطابقين للفلتر. يمكن تضييق البحث أو اختيار حالة محددة قبل التنزيل حتى لا يفوت أي طلب.');
      return;
    }
    const records = [];
    for (const item of result.data) {
      const detail = await call('orders.get', { code: item.public_order_code });
      if (detail.outcome !== 'ok' || !detail.data?.order) {
        throw new Error('تعذر قراءة تفاصيل أحد الأوردرات. لم ننزّل ملفًا ناقصًا.');
      }
      if (!Number.isSafeInteger(detail.data.order.short_no) || detail.data.order.short_no < 1001) {
        alert('في طلب من غير رقم مختصر. حدّث الصفحة قبل التصدير.'); return;
      }
      records.push(orderShippingRow(detail.data));
    }
    if (!records.length) { alert('مفيش أوردرات مطابقة للتصدير.'); return; }
    const head = ['رقم الطلب','تاريخ الطلب','حالة الطلب','اسم العميل','الموبايل','المحافظة',
      'العنوان بالتفصيل','ملاحظات التوصيل','المنتجات والمقاسات','إجمالي القطع',
      'سعر المنتجات (جنيه)','مصاريف الشحن (جنيه)','الإجمالي للتحصيل (جنيه)',
      'طريقة الدفع','شركة الشحن','رقم التتبع'];
    const csv = '\uFEFF' + [head,...records].map(row=>row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'select-shop-women-shipping-' + new Date().toISOString().slice(0,10) + '.csv';
    document.body.append(link); link.click(); link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
    done('تم تجهيز ملف الشحن ('+records.length+' أوردر). افتحه في Excel.');
  } catch (error) {
    alert('التصدير وقف من غير تنزيل ملف ناقص: ' + String(error?.message || 'خطأ اتصال'));
  } finally { button.disabled = false; button.textContent = original; }
}

// Standalone owner pilot. Never mix the trial into sales, exports or bulk selections.
async function pilotOrder(el) {
  render(el, html`<section class="card stack" dir="rtl">
    <a href="#/orders">رجوع للطلبات</a>
    <h2>اختبار فالكون · طلب تجريبي واحد</h2>
    <p>خارج المبيعات والمخزون. إصدار البوليصة حقيقي، والإلغاء مش تلقائي.</p>
    <div data-pilot-body class="stack"></div>
    <p data-pilot-msg role="status">جاري المراجعة…</p>
    <button type="button" class="btn" data-pilot-check>تحقق من الحالة فقط</button>
  </section>`);
  const box=$('[data-pilot-body]',el),msg=$('[data-pilot-msg]',el),check=$('[data-pilot-check]',el);
  let busy=false;
  async function run(revision) {
    if(busy)return;
    if(revision && !window.confirm('إصدار بوليصة حقيقية واحدة للتجربة؟ التحصيل جنيه، ورسوم التوصيل المعروضة سابقًا ٧٠ جنيه. الإلغاء غير مضمون.'))return;
    busy=true;check.disabled=true;box.replaceChildren();
    msg.textContent=revision?'جاري الإصدار…':'جاري التحقق…';
    try{
      const r=await call('falcon.pilot',revision?{action:'issue',revision,confirmed:true}:{action:'review'});
      if(r.outcome!=='ok')throw Error();
      if(r.tracking){
        msg.textContent='رقم التتبع: '+r.tracking+(r.status?' · '+r.status:'');
        render(box,html`<a href="https://falcon.lg.accuratess.com/admin/shipments" target="_blank" rel="noopener noreferrer">فتح قائمة فالكون لمراجعة البوليصة والإلغاء</a>`);
      }else if(!revision && r.state==='ready' && r.revision){
        render(box,html`<b>طرد اختبار × ١ — لا يُسلّم</b><p>${r.name} · <bdi>${r.phone}</bdi></p>
          <p>${r.address}</p><p>${r.service} · ${r.zone} · ${r.subzone}</p>
          <b>التحصيل: ١ جنيه شامل الشحن</b>
          <button type="button" data-pilot-issue class="btn btn-primary">إصدار بوليصة الاختبار فقط</button>`);
        $('[data-pilot-issue]',box).onclick=()=>run(r.revision);
        msg.textContent='رسوم التوصيل المعروضة سابقًا: ٧٠ جنيه. مفيش طلب التقاط من المتجر.';
      }else msg.textContent=r.state==='expired'?'انتهت صلاحية الاختبار.':'الإصدار غير مؤكد. تحقق من الحالة فقط، من غير إعادة الإرسال.';
    }catch{msg.textContent='تعذر التحقق. راجع الحالة قبل أي إجراء.';}
    finally{busy=false;check.disabled=false;}
  }
  check.onclick=()=>run();
  await run();
}

async function renderList({ el, query, session, can }) {
  if(query.get('pilot')==='falcon' && session?.role==='owner' && can('shipping.manage'))return pilotOrder(el);
  const state = { q: query.get('q') || '', status: query.get('status') ?? 'active', stage: query.get('stage') || '', falcon: query.get('falcon') || '' };
  const canRefreshFalcon = session?.role === 'owner' && can('shipping.manage');
  render(el, html`<div class="page">
    <div class="page-head"><div><h2>${t('orders.title')}</h2><p>${t('orders.subtitle')}</p></div>
      <div class="actions">${canRefreshFalcon ? html`<button type="button" class="btn btn-soft falcon-secondary" data-falcon-refresh>${icon('refresh')}تحديث حالات فالكون</button>` : ''}
      ${session?.role === 'owner' ? html`<button type="button" class="btn btn-primary" data-export-shipping>تنزيل شيت الشحن (Excel)</button>` : ''}</div></div>
    ${canRefreshFalcon ? html`<p class="muted" role="status" data-falcon-refresh-status style="font-size:12px"></p>` : ''}
    ${session?.role === 'owner' ? html`<p class="muted" style="font-size:12px">ينزّل الأوردرات المؤكدة حسب الفلتر الحالي (حتى 99 أوردر في كل ملف). الملف فيه بيانات العملاء؛ شاركه مع شركة الشحن فقط.</p>` : ''}
    ${session?.role === 'owner' && can('shipping.manage') ? html`<a class="btn btn-soft falcon-secondary" data-falcon-ship-link href="#/shipping" style="margin-bottom:14px">${icon('truck')}الترحيل لفالكون بقى في صفحة الشحن</a>` : ''}
    <section class="card stack" aria-label="اتصالات النهارده" data-today-calls style="margin-bottom:14px"></section>
    <section class="card" aria-label="خطوات البيع حسب الطلب" style="margin-bottom:14px">
      <b>البيع حسب الطلب — بدون مخزون فعلي</b>
      <p class="muted" style="margin-top:6px">الطلب الجديد يظل «معلقًا» حتى يتم التأكد من بيانات العميل واللون والمقاس والعنوان، ومراجعة التوافر والسعر عند المورد. بعد الاتفاق والتجهيز، يتم تأكيد الطلب وبدء الشحن. أرقام المخزون في النظام تنظيمية ولا تعني وجود البضاعة لديك.</p>
    </section>
    <div class="toolbar"><label class="searchbox"><span class="sr">${t('app.search')}</span>${icon('search')}<input class="input" id="q" type="search" value="${state.q}" placeholder="رقم الطلب أو الاسم أو الموبايل" autocomplete="off"></label>
      <div class="chips" role="group" aria-label="${t('products.status')}" style="justify-content:flex-end">
        ${['active', '', 'pending', 'confirmed', 'cancelled'].map((s) => html`<button class="chip" data-status="${s}" aria-pressed="${state.status === s}">${s === 'active' ? 'الجارية' : s ? t('status.' + s) : t('app.all')}</button>`)}
        ${session?.role === 'owner' ? html`<button class="chip" data-status="trash" aria-pressed="${state.status === 'trash'}">${icon('trash')}المحذوفة</button>` : ''}</div></div>
    <div class="chips" role="group" aria-label="${t('orders.stageFilter')}">${['', 'none', 'preparing', 'shipped', 'delivered', 'return_requested', 'returned'].map((s) => html`<button class="chip" data-stage="${s}" aria-pressed="${state.stage === s}">${s ? t('stage.' + s) : t('orders.stageFilter')}</button>`)}</div>
    <div class="chips" role="group" aria-label="متابعة فالكون">${[['', 'كل الطلبات'], ['returns', 'المرتجعات'], ['followup', 'محتاج متابعة'], ['sent', 'اترحّل ✓'], ['unsent', 'مستني يترحّل']].map(([f, label]) => html`<button class="chip" data-falcon-filter="${f}" aria-pressed="${state.falcon === f}">${label}${f === 'sent' || f === 'unsent' ? html`<span data-falcon-count="${f}"></span>` : ''}</button>`)}</div>
    <div id="results">${skRows(6)}</div></div>`);
  $('[data-export-shipping]', el)?.addEventListener('click',e=>exportShippingCsv(e.currentTarget,state));
  void mountTodayCalls($('[data-today-calls]', el), { canManage: can('orders.manage'), call });
  const results = $('#results', el);
  let lastLoad = 0, shown = new Map();
  const load = async () => {
    const request = ++lastLoad;
    // Active view queries both states independently; cancelled history stays available via its tab.
    // We never delete, mutate, or silently count cancelled tests as active customer orders.
    // Falcon follow-up lists come from the shipment ledger, not from order status or stage.
    // «مستني يترحّل» is the Shipping page's «لسه ما اتبعتش»: same list call, same isWaitingForFalcon.
    const trash = state.status === 'trash';
    const responses = trash ? [await call('orders.trash_list', {})]
      : state.falcon === 'unsent' ? [await call('orders.list', { status: 'confirmed', limit: 100 })]
      : state.falcon ? [await call('falcon.followup', { filter: state.falcon })]
      : state.status === 'active'
      ? await Promise.all(['pending', 'confirmed'].map(status => call('orders.list', {
          q: state.q || null, status, stage: state.stage || null
        })))
      : [await call('orders.list', { q: state.q || null, status: state.status || null, stage: state.stage || null })];
    if (request !== lastLoad) return;
    const error = responses.find(r => r.outcome !== 'ok' || !Array.isArray(r.data));
    if (error) { fail(error); return; }
    const rows = trash ? responses[0].data : state.falcon === 'unsent' ? responses[0].data.filter(isWaitingForFalcon)
      : state.falcon ? responses[0].data : state.status === 'active'
      ? responses.flatMap(r => r.data).sort((a, b) =>
          String(b.created_at).localeCompare(String(a.created_at)) ||
          String(b.public_order_code).localeCompare(String(a.public_order_code))).slice(0, 100)
      : responses[0].data;
    if (trash) { renderTrash(rows); return; }
    shown = new Map(rows.map((o) => [o.public_order_code, o]));
    if (!rows.length) { render(results, html`<div class="empty">${icon('cart')}<b>${state.falcon ? 'مفيش طلبات هنا دلوقتي' : t('orders.empty')}</b>${state.falcon ? html`<p class="muted">القائمة دي بتتبني من آخر «تحديث حالات فالكون».</p>` : ''}</div>`); return; }
    render(results, html`
      <div class="list mobile-only">${rows.map((o, k) => html`<a class="row-card" style="--k:${k};grid-template-columns:minmax(0,1fr) auto;height:auto" href="#/orders/${o.public_order_code}">
        <span class="row-main"><b>${o.buyer_name}</b><span class="row-meta"><bdi class="code">${orderLabel(o)}</bdi><span>${o.delivery_region_label}</span><span>${ago(o.created_at)}</span></span></span>
        <span class="row-end"><b class="num">${money(o.grand_total_minor)}</b>${statusBadge(o.status)}${o.stage ? statusBadge(o.stage) : ''}</span>${o.falcon ? html`<span class="row" style="grid-column:1/-1;flex-wrap:wrap;gap:6px">${falconBadges(o, { link: false })}</span>` : ''}<span style="grid-column:1/-1;min-width:0">${itemCards(o)}</span>${quickButton(o, 'grid-column:1/-1;')}</a>`)}</div>
      <div class="table-wrap desk-only"><table class="t"><thead><tr><th>#</th><th>${t('orders.customer')}</th><th>${t('orders.region')}</th><th>${t('orders.items')}</th><th>${t('orders.total')}</th><th>${t('products.status')}</th><th>${t('orders.fulfillment')}</th><th></th></tr></thead>
        <tbody>${rows.map((o) => html`<tr><td><a class="rowlink code" href="#/orders/${o.public_order_code}"><bdi>${orderLabel(o)}</bdi></a></td>
          <td>${o.buyer_name}<br><small class="muted ltr">${o.buyer_phone}</small></td><td>${o.delivery_region_label}</td><td style="min-width:225px">${o.card_items?.length?itemCards(o):fmtNum(o.item_quantity)}</td>
          <td class="num"><b>${money(o.grand_total_minor)}</b></td><td>${statusBadge(o.status)}</td><td>${o.stage ? statusBadge(o.stage) : o.falcon ? '' : html`<span class="muted">—</span>`}${o.falcon ? html`<div class="row" style="flex-wrap:wrap;gap:6px;margin-top:4px">${falconBadges(o)}</div>` : ''}</td>
          <td class="muted">${ago(o.created_at)}${canQuickConfirm(o, can) ? html`<br>${quickButton(o, 'margin-top:6px;')}` : ''}</td></tr>`)}</tbody></table></div>`);
  };
  const quickButton = (o, style) => canQuickConfirm(o, can)
    ? html`<button type="button" class="btn btn-primary btn-sm" data-quick-confirm="${o.public_order_code}" style="${style}min-height:44px">${t('app.confirm')}</button>` : '';
  // «تأكيد» on a pending card. The card is a link, so the click must not open the order.
  // Same orders.transition as the order page (target confirmed, the row's status_version); nothing else.
  results.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-quick-confirm]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const o = shown.get(b.dataset.quickConfirm);
    if (!canQuickConfirm(o, can) || b.disabled) return;
    const yes = await new Promise((resolve) => {
      const box = sheet({ title: 'تأكيد الطلب ' + orderLabel(o),
        body: html`<div class="stack" data-quick-confirm-sheet><span class="row" style="flex-wrap:wrap;gap:8px"><bdi class="code">${orderLabel(o)}</bdi><span>${o.delivery_region_label}</span></span>
          <span style="display:block;min-width:0">${itemCards(o)}</span>
          <span class="row" style="justify-content:space-between"><span>${t('orders.total')}</span><b class="num">${money(o.grand_total_minor)}</b></span></div>`,
        foot: html`<button class="btn btn-ghost" data-no>${t('app.cancel')}</button><button class="btn btn-primary" data-yes>${t('app.confirm')}</button>` });
      $('[data-no]', box).onclick = () => { closeLayer(); resolve(false); };
      $('[data-yes]', box).onclick = () => { closeLayer(); resolve(true); };
      $$('[data-close]', document.getElementById('layer')).forEach((x) => x.addEventListener('click', () => resolve(false)));
    });
    if (!yes || !b.isConnected) return;
    const res = await withBusy(b, () => call('orders.transition', quickConfirmArgs(o)));
    if (res.outcome === 'changed') done('اتأكد الطلب ' + orderLabel(o));
    else if (res.outcome === 'conflict') island('error', 'الطلب ده اتغيّر من مكان تاني. القايمة اتحدثت، راجعه وأكّد تاني.');
    else { fail(res); return; }
    // Refresh in place: the list re-renders without a skeleton and the scroll position is kept.
    const y = window.scrollY;
    await load(); counts();
    window.scrollTo(0, y);
  });
  // Trash tab: deleted orders with a restore button each (Owner only; the server checks too).
  const renderTrash = (rows) => {
    if (!rows.length) { render(results, html`<div class="empty">${icon('trash')}<b>مفيش طلبات محذوفة</b></div>`); return; }
    render(results, html`<div class="stack">${rows.map((o) => html`<div class="card" data-trash-order="${o.public_order_code}" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center">
      <span style="display:grid;gap:4px;min-width:0;overflow-wrap:anywhere">
        <span class="row" style="flex-wrap:wrap;gap:8px"><bdi class="code">${orderLabel(o)}</bdi><b>${o.buyer_name}</b>${statusBadge(o.status)}</span>
        <span class="muted">${money(o.grand_total_minor)} · اتحذف ${ago(o.deleted_at)}${o.reason ? ' · ' + o.reason : ''}</span>
      </span>
      <button type="button" class="btn btn-soft" data-restore="${o.public_order_code}" style="min-height:44px">${icon('refresh')}استرجاع</button></div>`)}</div>`);
    $$('[data-restore]', results).forEach((b) => b.addEventListener('click', async () => {
      const r = await withBusy(b, () => call('orders.restore', { code: b.dataset.restore }));
      if (r.outcome === 'restored') { done('اترجع الطلب'); load(); counts(); } else trashFail(r);
    }));
  };
  // Counts on «اترحّل ✓» and «مستني يترحّل» (server lists cap at 100).
  const counts = async () => {
    const [sent, open] = await Promise.all([call('falcon.followup', { filter: 'sent' }), call('orders.list', { status: 'confirmed', limit: 100 })]);
    const show = (k, n, more) => { const s = $(`[data-falcon-count="${k}"]`, el); if (s) s.textContent = n == null ? '' : ` (${fmtNum(n)}${more ? '+' : ''})`; };
    show('sent', sent.outcome === 'ok' && Array.isArray(sent.data) ? sent.data.length : null, sent.truncated);
    show('unsent', open.outcome === 'ok' && Array.isArray(open.data) ? open.data.filter(isWaitingForFalcon).length : null, open.data?.length >= 100);
  };
  $('#q', el).addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); load(); }, 350));
  $$('[data-status]', el).forEach((b) => b.addEventListener('click', () => { state.status = b.dataset.status; $$('[data-status]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load(); }));
  $$('[data-stage]', el).forEach((b) => b.addEventListener('click', () => { state.stage = b.dataset.stage; $$('[data-stage]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load(); }));
  $$('[data-falcon-filter]', el).forEach((b) => b.addEventListener('click', () => { state.falcon = b.dataset.falconFilter; $$('[data-falcon-filter]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load(); }));
  $('[data-falcon-refresh]', el)?.addEventListener('click', async (e) => {
    const line = $('[data-falcon-refresh-status]', el);
    line.textContent = 'جاري قراءة الحالات من فالكون… (قراءة فقط)';
    const btn = e.currentTarget, label = btn.innerHTML;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = '<span class="spin" aria-hidden="true"></span>جاري التنفيذ…';
    const r = await call('falcon.refresh_statuses', {}).finally(() => { if (btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = label; } });
    if (!el.isConnected) return;
    // Falcon error code/reason only (no raw upstream text), so "not found" never hides a failed query.
    const errs = (list) => (Array.isArray(list) ? list : []).slice(0, 3)
      .map((x) => [x.stage === 'code' ? 'برقم التتبع' : x.stage === 'ref' ? 'برقم الأوردر' : '', x.error, x.reason].filter(Boolean).join(' ')).join('، ');
    const s = r.outcome === 'ok' ? r.summary : null;
    if (!s) { line.textContent = 'تعذّر التحديث دلوقتي. مفيش أي حاجة اتغيرت.' + (r.error ? ` (خطأ فالكون: ${errs([r])})` : ''); fail(r); return; }
    line.textContent = `اتحدّث ${fmtNum(s.updated)} من ${fmtNum(s.checked)} شحنة` +
      ` · لقيتها برقم التتبع ${fmtNum(s.foundByCode)} · برقم الأوردر ${fmtNum(s.foundByRef)} · مش لاقيها ${fmtNum(s.notFound)}` +
      (s.mismatched ? ` · ${fmtNum(s.mismatched)} رقم تتبع مختلف (محتاج مراجعة)` : '') +
      (s.failed ? ` · ${fmtNum(s.failed)} فشلت` : '') +
      (r.errors?.length ? ` · أخطاء من فالكون: ${errs(r.errors)}` : '');
    load();
  });
  void counts();
  await load();
}

function mountReturnFinance(section, code) {
  const fields = [['refundedMinor', 'المبلغ اللي اترد للعميلة'], ['returnShippingMinor', 'مصاريف شحن المرتجع']];
  const validAmount = (value) => value === null || (Number.isSafeInteger(value) && value >= 0);
  const valid = (data) => data?.code === code && data.stage === 'returned' &&
    Number.isSafeInteger(data.version) && data.version >= 0 && fields.every(([key]) => validAmount(data[key]));
  const paint = (data) => {
    render(section, html`<h3>تسوية المرتجع</h3>
      <p class="muted" id="return-finance-hint">بالجنيه المصري. سيب الخانة فاضية لو الرقم لسه ما اتسجّلش، واكتب 0 لو القيمة صفر.</p>
      <form class="stack" aria-describedby="return-finance-hint">
        <div class="grid2">${fields.map(([key, label]) => html`<label class="field"><span>${label}</span>
          <div class="input-money"><input name="${key}" inputmode="decimal" value="${data[key] === null ? '' : data[key] / 100}"><span>EGP</span></div>
        </label>`)}</div>
        <div class="row"><span class="space"></span><button class="btn btn-primary">${t('app.save')}</button></div>
      </form>`);
    const form = $('form', section);
    form.onsubmit = async (event) => {
      event.preventDefault();
      const args = { code, version: data.version };
      for (const [key, label] of fields) {
        const raw = $('[name="' + key + '"]', form).value.trim();
        const value = raw === '' ? null : toMinor(raw.replace('٫', '.'));
        if (raw !== '' && value === null) { fail({ outcome: 'invalid', field: label }); return; }
        args[key] = value;
      }
      const result = await withBusy($('button', form), () => call('orders.return_finance_save', args));
      if (!section.isConnected) return;
      if (result.outcome === 'saved' && valid(result.data)) {
        paint(result.data);
        done();
      } else {
        fail(result);
        if (result.outcome === 'conflict' && valid(result.data)) paint(result.data);
      }
    };
  };
  const load = async () => {
    render(section, html`<h3>تسوية المرتجع</h3><p class="muted" role="status">جاري تحميل مبالغ المرتجع…</p>`);
    const result = await call('orders.return_finance_get', { code });
    if (!section.isConnected) return;
    if (result.outcome === 'ok' && valid(result.data)) { paint(result.data); return; }
    render(section, html`<h3>تسوية المرتجع</h3><p class="note" role="alert">تعذّر تحميل مبالغ المرتجع.</p>
      <button class="btn btn-soft" type="button">${t('app.retry')}</button>`);
    $('button', section).onclick = load;
  };
  return load();
}

async function renderDetail(ctx, code) {
  const { el, can } = ctx;
  render(el, html`<div class="page">${skRows(1, 80)}${skRows(2, 200)}</div>`);
  const owner = ctx.session?.role === 'owner';
  // Owner only: is this order in the trash? (trash_list is Owner-only on the server too)
  const [r, inTrash] = await Promise.all([call('orders.get', { code }),
    owner ? call('orders.trash_list', { code }).then((t) => t.outcome === 'ok' && t.data?.length > 0) : false]);
  if (r.outcome !== 'ok') { r.outcome === 'not_found' ? render(el, html`<div class="empty">${icon('cart')}<b>${t('err.notFound')}</b><a class="btn btn-ghost" href="#/orders">${t('app.back')}</a></div>`) : fail(r); return; }
  const { order: o, fulfillment: f, fulfillment_events: ev = [], activity } = r.data;
  const reload = () => renderDetail(ctx, code);
  const stage = f?.stage || null;
  const lines = illustratedLines(o,snapshotItems(o));
  const slip = can('orders.manage') ? shippingSlipData(o, f, lines) : null;
  if(slip){slip.label=orderLabel(o);slip.products=lines;}
  const next = o.status === 'confirmed' ? (NEXT[stage] || []) : [];
  const history = [...(o.history || []).map((h) => ({ at: h.changed_at, text: t('status.' + h.to_status) })), ...ev.map((e) => ({ at: e.at, text: t('stage.' + e.to) + (e.note ? ` · ${e.note}` : '') }))]
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  render(el, html`<div class="page">
    <div class="page-head"><div><a class="btn btn-ghost btn-sm" href="#/orders">${icon(document.dir === 'rtl' ? 'chev' : 'chevBack')}${t('nav.orders')}</a>
      <h2 style="margin-top:8px" class="code"><bdi>${orderLabel(o)}</bdi></h2><p class="row">${statusBadge(o.status)}${stage ? statusBadge(stage) : ''}<span class="muted">${date(o.created_at)}</span></p>${o.falcon ? html`<p class="row" style="flex-wrap:wrap;gap:6px">${falconBadges(o)}</p>` : ''}</div>
      ${can('orders.manage') ? html`<div class="actions">
        ${slip ? html`<button type="button" class="btn btn-ghost" data-shipping-slip>${icon('truck')}بوليصة الشحن</button>` : ''}
        ${(o.allowed_transitions || []).includes('confirmed') ? html`<button class="btn btn-primary" data-to="confirmed">${icon('check')}${t('orders.confirm')}</button>` : ''}
        ${(o.allowed_transitions || []).includes('cancelled') && (!stage || stage === 'preparing') ? html`<button class="btn btn-danger" data-to="cancelled">${t('orders.cancel')}</button>` : ''}
        ${owner && !inTrash ? html`<button type="button" class="btn btn-ghost" data-trash>${icon('trash')}حذف</button>` : ''}</div>` : ''}</div>
    ${inTrash ? html`<div class="card row" role="status" data-trashed-banner style="justify-content:space-between;flex-wrap:wrap;gap:10px;border-color:var(--danger);background:var(--danger-bg)">
      <b>${icon('trash')}الطلب ده محذوف</b><button type="button" class="btn btn-soft" data-restore-here style="min-height:44px">${icon('refresh')}استرجاع</button></div>` : ''}
    <div class="editor"><div class="stack">
      <section class="card stack" aria-label="تأكيد المكالمة" data-order-followup></section>
      ${o.status === 'pending' ? html`<section class="card stack" aria-label="مراجعة طلب جديد حسب الطلب">
        <h3>قبل تأكيد الأوردر</h3>
        <p class="muted">١. التأكد من بيانات العميل واللون والمقاس. ٢. مراجعة السعر والتوافر عند المورد. ٣. تحديد ميعاد الشحن وتوفير القطعة. ٤. بعد ذلك يتم استخدام «تأكيد الطلب»؛ وإذا كانت القطعة غير متاحة، يتم إلغاء الطلب بدلًا من تأكيد شحن غير مضمون.</p>
      </section>` : ''}
      ${o.status === 'confirmed' ? html`<section class="card stack"><div class="card-head"><h3>${t('orders.fulfillment')}</h3>${f?.tracking_code ? html`<span class="code muted">${f.carrier || ''} ${f.tracking_code}</span>` : ''}</div>
        <div class="stepper">${STAGES.map((s) => { const idx = STAGES.indexOf(stage), i = STAGES.indexOf(s); return html`<div class="step ${i < idx || (stage === 'delivered' && s === 'delivered') ? 'done' : i === idx ? 'now' : ''}"><i></i>${t('stage.' + s)}</div>`; })}
          <div class="step ${['return_requested', 'returned'].includes(stage) ? 'now' : ''}"><i></i>${stage === 'returned' ? t('stage.returned') : t('stage.return_requested')}</div></div>
        ${can('orders.manage') && next.length ? html`<form class="stack" id="ff"><div class="grid2">
          <label class="field"><span>${t('orders.nextStage')}</span><select class="select" id="fs">${next.map((s) => html`<option value="${s}">${s === 'returned' && stage === 'shipped' ? `${t('stage.returned')} / رفض الاستلام` : t('stage.' + s)}</option>`)}</select></label>
          <label class="field"><span>${t('orders.carrier')}</span><input class="input" id="fc" value="${f?.carrier || ''}" maxlength="80"></label>
          <label class="field"><span>${t('orders.tracking')}</span><input class="input ltr" id="ft" value="${f?.tracking_code || ''}" maxlength="80"></label>
          <label class="field"><span>${t('orders.note')}</span><input class="input" id="fn" maxlength="500"></label></div>
          <div class="row"><span class="space"></span><button class="btn btn-primary">${t('app.save')}</button></div></form>` : ''}</section>` : ''}
      ${stage === 'returned' && can('owner') ? html`<section class="card stack" id="return-finance" aria-label="تسوية المرتجع"></section>` : ''}
      <section class="card"><div class="card-head"><h3>${t('orders.items')}</h3><span class="muted">${fmtNum(lines.length)}</span></div>
        <div class="order-items">${lines.map((it) => html`<div class="order-item"><div>${itemCard(it)}<a class="rowlink code" href="#/products/${it.product_public_code}">${it.product_public_code}</a></div>
          <b class="num">${money(it.line_total_minor)}</b></div>`)}</div>
        <div class="totals" style="margin-top:14px"><div><span>${t('orders.subtotal')}</span><span class="num">${money(o.merchandise_subtotal_minor)}</span></div>
          <div><span>${t('orders.shippingFee')}</span><span class="num">${money(o.shipping_total_minor)}</span></div>
          <div class="grand"><span>${t('orders.total')}</span><span class="num">${money(o.grand_total_minor)}</span></div></div></section>
    </div><aside>
      <section class="card"><div class="card-head"><h3>${t('orders.customer')}</h3>${can('customers.view') ? html`<a class="btn btn-ghost btn-sm" href="#/customers/${o.public_order_code}">${t('app.open')}</a>` : ''}</div>
        <dl class="kv"><dt>${t('orders.customer')}</dt><dd>${o.buyer_name}</dd><dt>${t('settings.phone')}</dt><dd class="ltr">${o.buyer_phone}</dd>
          <dt>${t('orders.region')}</dt><dd>${o.delivery_region_label}</dd><dt>${t('orders.address')}</dt><dd style="white-space:pre-line">${o.delivery_address}</dd>
          ${o.delivery_notes ? html`<dt>${t('orders.notes')}</dt><dd>${o.delivery_notes}</dd>` : ''}<dt>${t('orders.payment')}</dt><dd>${o.payment_method === 'cod' ? t('orders.cod') : o.payment_method}</dd></dl></section>
      <section class="card order-attribution" id="order-attribution" hidden><div class="card-head"><h3>مصدر الطلب (الإعلان)</h3></div><dl></dl></section>
      <section class="card"><div class="card-head"><h3>${t('orders.history')}</h3></div><ul class="timeline">${history.map((h) => html`<li>${h.text}<small>${date(h.at)}</small></li>`)}</ul></section>
      ${activity?.length ? html`<section class="card"><div class="card-head"><h3>${t('nav.activity')}</h3></div><ul class="timeline">${activity.map((a) => html`<li>${activityLine(a)}<small>${date(a.at)}</small></li>`)}</ul></section>` : ''}
    </aside></div></div>`);
  $('[data-shipping-slip]', el)?.addEventListener('click', () => showShippingSlip(slip));
  const hasFollowup = mountOrderFollowup($('[data-order-followup]', el), { order: o, canManage: can('orders.manage'), call });
  const settlement = $('#return-finance', el);
  if (settlement) mountReturnFinance(settlement, o.public_order_code);
  // Campaign parameters recorded with the order (utm_*, ad set). Optional: older orders or a server without it show nothing.
  call('orders.attribution', { code }).then((a) => {
    const box = $('#order-attribution', el);
    if (!box || a?.outcome !== 'ok' || !a.data || typeof a.data !== 'object') return;
    const names = { source: 'المصدر', medium: 'الوسيلة', campaign: 'الحملة', adset: 'مجموعة الإعلانات', ad: 'الإعلان', content: 'المحتوى', term: 'الكلمة', landing: 'صفحة الهبوط' };
    const dl = box.querySelector('dl');
    Object.entries(names).forEach(([k, label]) => {
      if (typeof a.data[k] !== 'string' || !a.data[k]) return;
      const dt = document.createElement('dt'); dt.textContent = label;
      const dd = document.createElement('dd'); dd.textContent = a.data[k]; dd.dataset.attr = k;
      dl.append(dt, dd);
    });
    box.hidden = !dl.childElementCount;
  }).catch(() => null);
  $$('[data-to]', el).forEach((b) => b.addEventListener('click', async () => {
    const to = b.dataset.to;
    const cancelled = to === 'cancelled';
    const action = cancelled ? t('orders.cancel') : t('orders.confirm');
    const args = { code, version: o.status_version, target: to };
    if (cancelled && await hasFollowup()) {
      if (!b.isConnected) return;
      const reason = await chooseOrderReason(action, action, t('orders.cancelQ'));
      if (!reason) return;
      args.reason = reason;
    } else if (!(await confirmDialog({ title: action, text: cancelled ? t('orders.cancelQ') : 'هل تمت مراجعة بيانات العميل وتوافر اللون والمقاس والسعر عند المورد، وتحديد ميعاد الشحن؟ تأكيد الطلب يعني أن الطلب جاهز للتجهيز والشحن.', okText: action, danger: cancelled }))) return;
    if (!b.isConnected) return;
    const res = await withBusy(b, () => call('orders.transition', args));
    if (res.outcome === 'changed') { done(); reload(); } else { fail(res); if (res.outcome === 'conflict') reload(); }
  }));
  $('[data-restore-here]', el)?.addEventListener('click', async (e) => {
    const res = await withBusy(e.currentTarget, () => call('orders.restore', { code }));
    if (res.outcome === 'restored') { done('اترجع الطلب'); reload(); } else trashFail(res);
  });
  $('[data-trash]', el)?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (o.falcon) { island('error', SENT_TO_FALCON); return; }
    const reason = await new Promise((resolve) => {
      const box = sheet({ title: 'حذف الطلب',
        body: html`<p style="margin:0">هيتشال الطلب <bdi class="code">${orderLabel(o)}</bdi> للعميلة <b>${o.buyer_name}</b> من كل القوائم والعدادات. مش هيتمسح، وتقدر ترجّعه من «المحذوفة».</p>
          <label class="field"><span>السبب (اختياري)</span><textarea class="textarea" id="trash-reason" rows="2" maxlength="300"></textarea></label>`,
        foot: html`<button class="btn btn-ghost" data-no>${t('app.cancel')}</button><button class="btn btn-danger" data-yes>حذف</button>` });
      $('[data-no]', box).onclick = () => { closeLayer(); resolve(null); };
      $('[data-yes]', box).onclick = () => { const v = $('#trash-reason', box).value.trim(); closeLayer(); resolve(v); };
      $$('[data-close]', document.getElementById('layer')).forEach((x) => x.addEventListener('click', () => resolve(null)));
    });
    if (reason === null || !b.isConnected) return;
    const res = await withBusy(b, () => call('orders.trash', { code, ...(reason ? { reason } : {}) }));
    if (res.outcome === 'trashed') { done('اتحذف الطلب'); location.hash = '#/orders'; } else trashFail(res);
  });
  $('#ff', el)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const args = { code, stage: $('#fs', form).value, version: f?.version || 0,
      carrier: $('#fc', form).value.trim() || null, tracking_code: $('#ft', form).value.trim() || null, note: $('#fn', form).value.trim() || null };
    if (args.stage === 'returned' && await hasFollowup()) {
      if (!form.isConnected) return;
      const reason = await chooseOrderReason(stage === 'shipped' ? 'رفض الاستلام أو الإرجاع' : 'سبب الإرجاع', t('app.save'));
      if (!reason) return;
      args.reason = reason;
    }
    if (!form.isConnected) return;
    const res = await withBusy($('button', form), () => call('orders.set_fulfillment', args));
    if (res.outcome === 'saved') { done(); reload(); } else { fail(res); if (res.outcome === 'conflict') reload(); }
  });
}

export default {
  title: (params) => params[0] || t('nav.orders'),
  render(ctx) { return ctx.params[0] ? renderDetail(ctx, ctx.params[0]) : renderList(ctx); },
};
