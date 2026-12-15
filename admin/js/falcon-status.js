// Falcon shipment line for an order row. Data comes only from the server ledger (order.falcon).
import { html } from './ui.js';

const httpsOnly = (value) => {
  try { const url = new URL(String(value)); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; }
};

// Owner decision 2026-12-15: the word is always on the badge; colour only repeats it.
const RETURNED = ['RTS', 'RCV', 'OTR', 'RTRN'];
const FOLLOWUP = ['DEX', 'HTR'];
export function falconCategory(f) {
  if (!f) return null;
  if (f.cancelled === true) return html`<span class="badge plain">ملغية</span>`;
  if (RETURNED.includes(f.statusCode)) return html`<span class="badge danger">مرتجع</span>`;
  if (f.statusCode === 'RJCT') return html`<span class="badge danger">مرفوض من الشحن</span>`;
  if (FOLLOWUP.includes(f.statusCode)) return html`<span class="badge warn">فشل تسليم – كلّم العميلة</span>`;
  return null;
}

// link=false inside a row that is itself a link (no nested anchors).
export function falconBadges(o, { link = true } = {}) {
  const f = o?.falcon;
  if (!f || typeof f !== 'object') return '';
  const url = link ? httpsOnly(f.trackingUrl) : '';
  const status = f.statusName || f.statusCode;
  return html`<span class="falcon-line" data-falcon="${f.tracking || ''}">
    <span class="badge info">مرحل لفالكون</span>${falconCategory(f) || ''}
    ${f.tracking
      ? (url ? html`<a class="code ltr" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="تتبع الشحنة ${f.tracking} على فالكون">${f.tracking}</a>`
        : html`<bdi class="code">${f.tracking}</bdi>`)
      : html`<span class="badge warn">بانتظار رقم التتبع</span>`}
    ${status ? html`<span class="muted">آخر حالة: ${status}</span>` : ''}
  </span>`;
}
