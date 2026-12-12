// One locally rendered A4 page per order. Browser canvas shapes Arabic and mixed Arabic/Latin text;
// JPEGs are embedded in PDF without a network request or uploading customer data.
const pageW = 794, pageH = 1123, margin = 42, scale = 2;
const currency = new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP' });
const westernDigits = value => value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
const isolate = value => '\u2066' + value + '\u2069';

function wrap(ctx, text, width) {
  return String(text).split(/\r?\n/).flatMap(paragraph => {
    const lines = [];
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? line + ' ' + word : word;
      if (ctx.measureText(candidate).width <= width) { line = candidate; continue; }
      if (line) lines.push(line);
      line = '';
      for (const character of word) {
        if (line && ctx.measureText(line + character).width > width) { lines.push(line); line = ''; }
        line += character;
      }
    }
    lines.push(line);
    return lines;
  });
}

async function slipImage(canvas, data) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, pageW, pageH);
  const sections = [
    ['SELECT SHOP', 18, true],
    ['بوليصة تجهيز الشحنة', 32, true],
    ['طلب: ' + isolate(data.code), 24, true],
    ['المستلم: ' + data.name, 22],
    ['التليفون: ' + isolate(westernDigits(data.phone)), 22],
    ...(data.region ? [['المنطقة: ' + data.region, 22]] : []),
    ['العنوان: ' + data.address, 22],
    ...(data.carrier ? [['شركة الشحن: ' + data.carrier, 22]] : []),
    ...(data.tracking ? [['رقم التتبع المسجّل: ' + isolate(data.tracking), 22]] : []),
    ...(data.lines.length ? [['محتويات الشحنة', 24, true]] : []),
    ...data.lines.map(l => [[l.title, l.options, l.qty ? 'الكمية: ' + l.qty : ''].filter(Boolean).join(' · '), 21]),
    [data.codMinor == null ? 'لا يوجد مبلغ تحصيل عند الاستلام' : 'المبلغ للتحصيل: ' + currency.format(data.codMinor / 100), 25, true],
    ['مستند من المتجر. لا ينشئ شحنة عند الناقل.', 18],
  ];
  const font = (size, bold) => (bold ? 'bold ' : '') + size + 'px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.direction = 'rtl';
  const blocks = sections.map(([text, size, bold]) => {
    ctx.font = font(size, bold);
    const lines = wrap(ctx, text, pageW - margin * 2);
    return { lines, size, bold, step: size + 11 };
  });
  const height = blocks.reduce((sum, b) => sum + b.step * b.lines.length + 9, 0);
  const fit = Math.min(1, (pageH - margin * 2) / height);
  ctx.translate(pageW - margin, margin);
  ctx.scale(fit, fit);
  ctx.fillStyle = '#171717';
  let y = 0;
  for (const { lines, size, bold, step } of blocks) {
    ctx.font = font(size, bold);
    for (const line of lines) { ctx.fillText(line, 0, y); y += step; }
    y += 9;
  }
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === 'image/jpeg') resolve(blob);
    else reject(new Error('Cannot render slip'));
  }, 'image/jpeg', 0.9));
}

export async function buildSlipsPdf(slips) {
  if (!slips.length || slips.length > 25) throw new Error('Invalid batch size');
  const canvas = document.createElement('canvas');
  canvas.width = pageW * scale;
  canvas.height = pageH * scale;
  const encoder = new TextEncoder();
  let offset = 0;
  const chunks = [], offsets = [0];
  const write = (value) => {
    const part = typeof value === 'string' ? encoder.encode(value) : value;
    chunks.push(part);
    offset += part.size ?? part.length;
  };
  const object = (id, ...parts) => {
    offsets[id] = offset;
    write(id + ' 0 obj\n');
    parts.forEach(write);
    write('\nendobj\n');
  };
  write('%PDF-1.4\n');
  write(new Uint8Array([37, 226, 227, 207, 211, 10]));
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Count ' + slips.length + ' /Kids [' + slips.map((_, i) => (3 + 3 * i) + ' 0 R').join(' ') + '] >>');
  try {
    for (const [i, slip] of slips.entries()) {
      const image = await slipImage(canvas, slip);
      const id = 3 + 3 * i;
      const stream = 'q\n595.28 0 0 841.89 0 0 cm\n/Slip Do\nQ\n';
      object(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Slip ' +
        (id + 1) + ' 0 R >> >> /Contents ' + (id + 2) + ' 0 R >>');
      object(id + 1, '<< /Type /XObject /Subtype /Image /Width ' + canvas.width + ' /Height ' + canvas.height +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + image.size + ' >>\nstream\n', image, '\nendstream');
      object(id + 2, '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
    }
  } finally { canvas.width = canvas.height = 1; }
  const xref = offset;
  write('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
  offsets.slice(1).forEach(n => write(String(n).padStart(10, '0') + ' 00000 n \n'));
  write('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(chunks, { type: 'application/pdf' });
}
