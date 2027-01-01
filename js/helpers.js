function updateBadge() {
  if (!navigator.setAppBadge || !S.me) return;
  const n = S.tasks.filter(t => mine(t) && eff(t) !== 'done').length;
  n ? navigator.setAppBadge(n).catch(() => {}) : navigator.clearAppBadge().catch(() => {});
}
function saveCache() {
  if (!S.me) return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      email: S.me.email,
      saved_at: new Date().toISOString(),
      s: {
        me: S.me,
        rawMembers: S.rawMembers || S.members || [],
        members: S.members || [],
        reps: S.reps || [],
        meetings: S.meetings || [],
        rawTasks: S.rawTasks || S.tasks || [],
        tasks: S.tasks || [],
        done: S.done || [],
        items: S.items || [],
        itemStats: S.itemStats || {},
        props: S.props || [],
        votes: S.votes || [],
        ordSet: S.ordSet || null,
        rawOrders: S.rawOrders || S.orders || [],
        orders: S.orders || [],
        oitems: S.oitems || [],
        opay: S.opay || [],
        ocost: S.ocost || {},
        dbSupPay: S.dbSupPay || [],
        dbRepHand: S.dbRepHand || [],
        dbExpenses: S.dbExpenses || [],
        pubItems: S.pubItems || [],
        kbItems: S.kbItems || []
      }
    }));
  } catch (e) {}
}
const shrink = f => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const k = Math.min(1, 1600 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(i.src); c.toBlob(b => b ? ok(b) : no(), 'image/jpeg', 0.8); }; i.onerror = no; i.src = URL.createObjectURL(f); });
async function stor(method, path, body, type) {
  return fetch(API + '/storage/v1/' + path, { method, headers: Object.assign({ apikey: KEY, Authorization: 'Bearer ' + await tok() }, type ? { 'Content-Type': type } : {}), body });
}

// ============================================================================
// محرك توليد وإرسال فواتير وسندات PDF العربية الفوري (بدون مكتبات خارجية)
// يحوّل لوحة Canvas عالية الدقة إلى ملف PDF قياسي صالح للإرسال المباشر
// ============================================================================
function jpegBytesToPdfBlob(jpegBytes, imgW, imgH) {
  const pdfW = 595.28; // عرض A4 بالنقاط
  const pdfH = Math.max(420, +((imgH / imgW) * pdfW).toFixed(2));
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const offsets = [0];

  const pushStr = s => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.byteLength;
  };
  const pushBytes = b => {
    chunks.push(b);
    offset += b.byteLength;
  };
  const startObj = id => {
    offsets[id] = offset;
    pushStr(id + ' 0 obj\n');
  };
  const endObj = () => pushStr('\nendobj\n');

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  // 2: Pages
  startObj(2);
  pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  endObj();

  // 3: Page
  startObj(3);
  pushStr('<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im1 4 0 R >> >> /MediaBox [0 0 ' + pdfW + ' ' + pdfH + '] /Contents 5 0 R >>');
  endObj();

  // 4: Image XObject (DCTDecode = JPEG)
  startObj(4);
  pushStr('<< /Type /XObject /Subtype /Image /Width ' + imgW + ' /Height ' + imgH + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpegBytes.byteLength + ' >>\nstream\n');
  pushBytes(jpegBytes);
  pushStr('\nendstream');
  endObj();

  // 5: Page Content Stream
  const contentStream = 'q\n' + pdfW + ' 0 0 ' + pdfH + ' 0 0 cm\n/Im1 Do\nQ\n';
  const contentBytes = enc.encode(contentStream);
  startObj(5);
  pushStr('<< /Length ' + contentBytes.byteLength + ' >>\nstream\n');
  pushBytes(contentBytes);
  pushStr('\nendstream');
  endObj();

  // XRef Table
  const xrefPos = offset;
  pushStr('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i++) {
    pushStr(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  }
  pushStr('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF');

  return new Blob(chunks, { type: 'application/pdf' });
}

function canvasToJpegUint8(canvas, quality = 0.92) {
  return new Promise((resolve, reject) => {
    const readBlob = blob => {
      if (typeof blob.arrayBuffer === 'function') {
        blob.arrayBuffer().then(buf => resolve(new Uint8Array(buf))).catch(reject);
        return;
      }
      const fr = new FileReader();
      fr.onload = () => resolve(new Uint8Array(fr.result));
      fr.onerror = () => reject(new Error('تعذّر قراءة بيانات الـ PDF'));
      fr.readAsArrayBuffer(blob);
    };
    try {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(blob => {
          if (!blob) return reject(new Error('تعذّر إنشاء صورة الـ PDF'));
          readBlob(blob);
        }, 'image/jpeg', quality);
      } else {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const bin = atob(dataUrl.split(',')[1] || '');
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        resolve(bytes);
      }
    } catch (e) {
      reject(e);
    }
  });
}

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : ['—'];
}

async function generateInvoicePdfBlob(data) {
  if (document.fonts && document.fonts.ready) {
    try { await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 800))]); } catch (e) {}
  }

  const W = 1200;
  const pad = 56;
  const innerW = W - pad * 2;
  const items = Array.isArray(data.items) && data.items.length ? data.items : [{ name: 'إجمالي الطلب', qty: 1, price: data.total || 0, line_total: data.total || 0 }];
  const rowH = 54;
  const H = Math.max(960, 740 + items.length * rowH + (data.notes ? 90 : 0));

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  c.dir = 'rtl';
  const ctx = c.getContext('2d');
  ctx.direction = 'rtl';

  const font = (weight, size) => `${weight} ${size}px "IBM Plex Sans Arabic", Tahoma, Arial, sans-serif`;
  const fmt = n => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const cur = data.currency || 'ر.ي';
  const tpl = data.template || 'navy';
  const themes = {
    navy: { primary: '#1e2f4d', accent: '#1e2f4d', thBg: '#1e2f4d', thFg: '#ffffff', totBg: '#1e2f4d', totFg: '#ffffff', title: 'فــــــــاتورة' },
    orange: { primary: '#2e2550', accent: '#f28b30', thBg: '#f28b30', thFg: '#1e1b4b', totBg: '#f28b30', totFg: '#1e1b4b', title: 'فاتورة مبيعات' },
    yellow: { primary: '#111827', accent: '#facc15', thBg: '#111827', thFg: '#ffffff', totBg: '#facc15', totFg: '#111827', title: 'فاتورة مبيعات' },
    royal: { primary: '#0b1426', accent: data.accent || '#c9a24e', thBg: '#0b1426', thFg: '#ffffff', totBg: '#0b1426', totFg: '#f6e3a8', title: 'فاتورة مبيعات رسمية' }
  };
  const th = themes[tpl] || themes.navy;
  const accent = th.accent;
  const navy = th.primary;

  // خلفية بيضاء نقية
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // شريط علوي مزدوج الهوية
  if (tpl === 'yellow') {
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, W * 0.42, 22);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(W * 0.42, 0, W * 0.58, 22);
  } else {
    ctx.fillStyle = navy;
    ctx.fillRect(0, 0, W, 16);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 16, W, 6);
  }

  let y = 58;

  // ترويسة المتجر (يمين)
  ctx.textAlign = 'right';
  ctx.fillStyle = navy;
  ctx.font = font('700', 36);
  ctx.fillText(data.storeName || 'متجرك', W - pad, y + 28);

  let subY = y + 62;
  if (data.slogan) {
    ctx.fillStyle = accent;
    ctx.font = font('700', 20);
    ctx.fillText(data.slogan, W - pad, subY);
    subY += 30;
  }
  const contactParts = [
    data.storePhone ? 'هاتف: ' + data.storePhone : '',
    data.storeAddress ? data.storeAddress : '',
    data.taxNo ? 'الرقم الضريبي: ' + data.taxNo : ''
  ].filter(Boolean).join('  ·  ');
  if (contactParts) {
    ctx.fillStyle = '#475467';
    ctx.font = font('400', 18);
    ctx.fillText(contactParts, W - pad, subY);
  }

  // صندوق رقم الفاتورة (يسار)
  const boxW = 360, boxH = 122, boxX = pad, boxY = y - 8;
  ctx.fillStyle = tpl === 'navy' ? '#1e2f4d' : '#f8fafc';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(boxX, boxY, boxW, boxH);
  ctx.fillStyle = accent;
  ctx.fillRect(boxX + boxW - 6, boxY, 6, boxH);

  ctx.textAlign = 'right';
  ctx.fillStyle = tpl === 'navy' ? '#cbd5e1' : '#64748b';
  ctx.font = font('700', 18);
  ctx.fillText(data.docTitle || th.title, boxX + boxW - 20, boxY + 30);

  ctx.fillStyle = tpl === 'navy' ? '#ffffff' : navy;
  ctx.font = font('700', 30);
  ctx.fillText('#' + (data.orderNo || '—'), boxX + boxW - 20, boxY + 66);

  ctx.fillStyle = tpl === 'navy' ? '#e2e8f0' : '#475467';
  ctx.font = font('400', 17);
  ctx.fillText('التاريخ: ' + (data.orderDate || ''), boxX + boxW - 20, boxY + 98);

  // شارة التصنيف (مستعجل / VIP / إلخ) إن وجدت
  if (data.categoryLabel && data.categoryLabel !== 'عادي') {
    ctx.fillStyle = data.categoryBg || '#fef2f2';
    ctx.fillRect(boxX + 14, boxY + 16, 125, 34);
    ctx.fillStyle = data.categoryColor || '#b91c1c';
    ctx.font = font('700', 16);
    ctx.textAlign = 'center';
    ctx.fillText(data.categoryLabel, boxX + 76, boxY + 39);
  }

  y = Math.max(subY + 24, boxY + boxH + 24);

  // خط فاصل
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(W - pad, y);
  ctx.stroke();
  y += 24;

  // بطاقة بيانات العميل والطلب
  const custH = 104;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(pad, y, innerW, custH);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pad, y, innerW, custH);

  const colW = innerW / 3;
  ctx.textAlign = 'right';

  // العمود 1: العميل
  ctx.fillStyle = '#64748b';
  ctx.font = font('400', 16);
  ctx.fillText('فـــاتورة إلى / العميل', W - pad - 18, y + 32);
  ctx.fillStyle = '#0f172a';
  ctx.font = font('700', 22);
  ctx.fillText(String(data.customerName || 'عميل الكرام').slice(0, 32), W - pad - 18, y + 66);
  if (data.customerPhone) {
    ctx.fillStyle = '#475467';
    ctx.font = font('400', 17);
    ctx.fillText('هاتف: ' + data.customerPhone, W - pad - 18, y + 92);
  }

  // العمود 2: العنوان
  ctx.fillStyle = '#64748b';
  ctx.font = font('400', 16);
  ctx.fillText('عنوان التوصيل', W - pad - colW - 18, y + 32);
  ctx.fillStyle = '#0f172a';
  ctx.font = font('700', 19);
  ctx.fillText(String(data.customerAddress || '—').slice(0, 38), W - pad - colW - 18, y + 66);

  // العمود 3: حالة السداد والمندوب
  ctx.fillStyle = '#64748b';
  ctx.font = font('400', 16);
  ctx.fillText('حالة الفاتورة والتوصيل', W - pad - colW * 2 - 18, y + 32);
  const isPaid = (+data.balance || 0) <= 0 && (+data.total || 0) > 0;
  ctx.fillStyle = isPaid ? '#15803d' : '#b42318';
  ctx.font = font('700', 19);
  ctx.fillText(isPaid ? '✓ مسدّدة بالكامل' : 'المطلوب تحصيله: ' + fmt(data.balance) + ' ' + cur, W - pad - colW * 2 - 18, y + 64);
  if (data.repName) {
    ctx.fillStyle = '#475467';
    ctx.font = font('400', 16);
    ctx.fillText('المندوب: ' + data.repName, W - pad - colW * 2 - 18, y + 90);
  }

  y += custH + 26;

  // جدول الأصناف
  const thH = 50;
  ctx.fillStyle = th.thBg;
  ctx.fillRect(pad, y, innerW, thH);

  // أعمدة الجدول من اليمين لليسار: # (60) | الصنف (520) | الكمية (120) | السعر (180) | الإجمالي (208)
  const c1 = W - pad - 30;
  const c2 = W - pad - 75;
  const c3 = pad + 388 + 60;
  const c4 = pad + 208 + 90;
  const c5 = pad + 24;

  ctx.fillStyle = th.thFg;
  ctx.font = font('700', 18);
  ctx.textAlign = 'center';
  ctx.fillText(tpl === 'navy' ? 'NO' : 'م', c1, y + 32);
  ctx.textAlign = 'right';
  ctx.fillText('الصنف / البيان', c2, y + 32);
  ctx.textAlign = 'center';
  ctx.fillText('الكمية', c3, y + 32);
  ctx.fillText('سعر الوحدة', c4, y + 32);
  ctx.textAlign = 'left';
  ctx.fillText('الإجمالي (' + cur + ')', c5, y + 32);

  y += thH;

  let totQty = 0;
  items.forEach((it, idx) => {
    const q = +it.qty || 1;
    const p = +it.price || 0;
    const lt = it.line_total != null ? +it.line_total : (q * p);
    totQty += q;

    ctx.fillStyle = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
    ctx.fillRect(pad, y, innerW, rowH);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad, y, innerW, rowH);

    if (tpl === 'yellow') {
      ctx.fillStyle = '#111827';
      ctx.fillRect(W - pad - 60, y, 60, rowH);
      ctx.fillStyle = '#ffffff';
    } else {
      ctx.fillStyle = '#64748b';
    }
    ctx.font = font('700', 18);
    ctx.textAlign = 'center';
    ctx.fillText(String(idx + 1), c1, y + 34);

    ctx.fillStyle = '#0f172a';
    ctx.font = font('700', 19);
    ctx.textAlign = 'right';
    const itemTitle = wrapCanvasText(ctx, it.name || 'صنف', 490)[0];
    ctx.fillText(itemTitle, c2, y + 34);

    ctx.font = font('700', 19);
    ctx.textAlign = 'center';
    ctx.fillText(String(q), c3, y + 34);

    ctx.font = font('400', 19);
    ctx.fillText(fmt(p), c4, y + 34);

    ctx.font = font('700', 20);
    ctx.textAlign = 'left';
    ctx.fillText(fmt(lt), c5, y + 34);

    y += rowH;
  });

  // شريط مجموع القطع
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(pad, y, innerW, 44);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(pad, y, innerW, 44);
  ctx.fillStyle = '#334155';
  ctx.font = font('700', 17);
  ctx.textAlign = 'right';
  ctx.fillText('إجمالي الأصناف: ' + items.length + ' صنف  |  إجمالي القطع: ' + totQty, W - pad - 18, y + 28);
  y += 66;

  // ملخص الحساب النهائي (يسار) + القواعد والتعليمات (يمين)
  const sumW = 460;
  const sumX = pad;
  let sumY = y;

  const drawSumRow = (label, val, isBold, bg, fg) => {
    const rh = isBold ? 50 : 38;
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(sumX, sumY, sumW, rh);
    }
    ctx.fillStyle = fg || '#0f172a';
    ctx.font = font(isBold ? '700' : '400', isBold ? 21 : 18);
    ctx.textAlign = 'right';
    ctx.fillText(label, sumX + sumW - 16, sumY + (isBold ? 32 : 26));
    ctx.textAlign = 'left';
    ctx.fillText(val, sumX + 16, sumY + (isBold ? 32 : 26));
    sumY += rh;
  };

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(sumX, y, sumW, 210);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(sumX, y, sumW, 210);

  drawSumRow('المجموع الفرعي:', fmt(data.subtotal) + ' ' + cur, false);
  if (+data.deliveryFee > 0) drawSumRow('رسوم التوصيل:', '+' + fmt(data.deliveryFee) + ' ' + cur, false);
  if (+data.discount > 0) drawSumRow('الخصم الممنوح:', '-' + fmt(data.discount) + ' ' + cur, false, null, '#b42318');
  drawSumRow('الإجمالي النهائي:', fmt(data.total) + ' ' + cur, true, th.totBg, th.totFg);
  drawSumRow('المبلغ المدفوع:', fmt(data.paid) + ' ' + cur, false, null, '#15803d');
  drawSumRow('المتبقي للتحصيل:', fmt(data.balance) + ' ' + cur, true, (+data.balance > 0 ? '#fef2f2' : '#dcfce7'), (+data.balance > 0 ? '#b42318' : '#15803d'));

  // صندوق القواعد والتعليمات والاعتماد (يمين)
  const rightW = innerW - sumW - 28;
  const rightX = W - pad - rightW;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(rightX, y, rightW, 165);
  ctx.strokeStyle = '#e2e8f0';
  ctx.strokeRect(rightX, y, rightW, 165);

  ctx.textAlign = 'right';
  ctx.fillStyle = navy;
  ctx.font = font('700', 20);
  ctx.fillText('📋 القواعد والتعليمات (الاستبدال والاسترجاع):', rightX + rightW - 18, y + 36);
  ctx.fillStyle = '#475467';
  ctx.font = font('400', 16);
  const termLines = wrapCanvasText(ctx, data.terms || 'لا يمكن استرجاع أو استبدال البضائع بعد مرور 14 يوم من تاريخ الشراء إلا في حالة وجود عيب مصنعي.', rightW - 36).slice(0, 3);
  termLines.forEach((ln, idx) => {
    ctx.fillText(ln, rightX + rightW - 18, y + 68 + idx * 28);
  });

  // التذييل
  const footY = Math.max(sumY + 42, H - 40);
  ctx.fillStyle = navy;
  ctx.font = font('700', 21);
  ctx.textAlign = 'center';
  ctx.fillText(data.footer || 'مـــــع خـــــالص الشـــــكر 🌹', W / 2, footY);

  const jpegBytes = await canvasToJpegUint8(c, 0.92);
  return jpegBytesToPdfBlob(jpegBytes, W, H);
}

function isAndroidApkEnv() {
  return (typeof window !== 'undefined' && !!window.AndroidApp)
    || (typeof navigator !== 'undefined' && /MatjarkTasksAPK/i.test(navigator.userAgent || ''));
}

function hasNativeAndroidFileBridge() {
  return typeof window !== 'undefined'
    && !!window.AndroidApp
    && typeof window.AndroidApp.shareFileBase64 === 'function'
    && typeof window.AndroidApp.saveFileBase64 === 'function';
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    fr.onerror = () => reject(new Error('تعذّر تحويل الملف للإرسال'));
    fr.readAsDataURL(blob);
  });
}

function safeOpenExternal(url) {
  if (!url) return;
  if (typeof window !== 'undefined' && window.AndroidApp && typeof window.AndroidApp.openExternalUrl === 'function') {
    window.AndroidApp.openExternalUrl(url);
    return;
  }
  const isDirectScheme = /^(whatsapp:|tel:|mailto:|rawbt:|https?:\/\/(wa\.me|api\.whatsapp\.com))/i.test(url);
  if (isAndroidApkEnv() && isDirectScheme) {
    // في النسخة القديمة من APK، window.open('_blank') يتجاهله WebView بينما location.href يفعّل shouldOverrideUrlLoading
    window.location.href = url;
    return;
  }
  const w = window.open(url, '_blank', 'noopener');
  if (!w && isDirectScheme) {
    window.location.href = url;
  }
}

function waTextUrl(phone, text) {
  const ph = phone ? (typeof waPhone === 'function' ? waPhone(phone) : String(phone).replace(/\D/g, '')) : '';
  return 'https://wa.me/' + ph + '?text=' + encodeURIComponent(String(text || ''));
}

function safeInvoicePdfName(orderNo) {
  const clean = String(orderNo || 'order').replace(/[^a-zA-Z0-9_-]/g, '');
  return 'invoice-' + (clean || 'order') + '.pdf';
}

async function buildInvoicePdfFile(invoiceData) {
  const pdfBlob = await generateInvoicePdfBlob(invoiceData);
  const fileName = safeInvoicePdfName(invoiceData.orderNo);
  if (typeof File === 'function') {
    try {
      return new File([pdfBlob], fileName, { type: 'application/pdf' });
    } catch (e) {}
  }
  pdfBlob.name = fileName;
  return pdfBlob;
}

async function downloadFileBlob(fileOrBlob, fileName) {
  if (typeof window !== 'undefined' && window.AndroidApp && typeof window.AndroidApp.saveFileBase64 === 'function') {
    const b64 = await blobToBase64(fileOrBlob);
    window.AndroidApp.saveFileBase64(b64, fileName, fileOrBlob.type || 'application/pdf');
    return true;
  }
  if (isAndroidApkEnv()) {
    return false;
  }
  const url = URL.createObjectURL(fileOrBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try { a.remove(); } catch (e) {}
    try { URL.revokeObjectURL(url); } catch (e) {}
  }, 60000);
  return true;
}

function showOldApkPdfNotice(invoiceData, customerPhone, waHref) {
  if (typeof dlg === 'undefined' || !dlg) {
    safeOpenExternal(waHref);
    return;
  }
  const appUrl = location.origin + '/';
  const apkUrl = location.origin + '/apk';
  dlg.innerHTML = '<h2>📱 تنزيل وإرسال PDF داخل تطبيق أندرويد</h2>' +
    '<div style="padding:10px 12px;border-radius:10px;background:var(--soonsoft);color:var(--ink);border:1px solid var(--soon);margin-bottom:12px;font-size:13.5px;line-height:1.6">' +
      '<b>سبب المشكلة:</b> النسخة المثبّتة حالياً من تطبيق أندرويد (APK) لا تدعم تنزيل ملفات <code>blob:</code> أو مشاركة ملف PDF مباشرة من داخل WebView.<br>' +
      '<b>الحل الدائم:</b> ثبّت أحدث نسخة من التطبيق (<b>6.6.0</b>) أو افتح النظام في متصفح <b>Chrome</b>.' +
    '</div>' +
    '<div style="display:grid;gap:8px">' +
      '<button type="button" class="p" id="apk_wa_now" style="background:#0d9488;border-color:#0d9488;color:#fff;padding:12px">💬 إرسال الفاتورة النصية عبر واتساب الآن</button>' +
      '<button type="button" class="s" id="apk_cp_url" style="padding:10px">📋 نسخ رابط فتح التطبيق في Chrome</button>' +
      '<button type="button" class="s" id="apk_cp_dl" style="padding:10px">📋 نسخ رابط تنزيل أحدث APK</button>' +
    '</div>' +
    '<div class="row dact"><button type="button" class="s" id="apk_n_x">إغلاق</button></div>';

  $('apk_n_x').onclick = () => dlg.close();
  $('apk_wa_now').onclick = () => {
    dlg.close();
    safeOpenExternal(waHref);
  };
  $('apk_cp_url').onclick = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      if (typeof toast === 'function') toast('تم نسخ الرابط — افتحه في Chrome ✓');
    } catch (e) {
      alert(appUrl);
    }
  };
  $('apk_cp_dl').onclick = async () => {
    try {
      await navigator.clipboard.writeText(apkUrl);
      if (typeof toast === 'function') toast('تم نسخ رابط التحديث — افتحه في Chrome ✓');
    } catch (e) {
      alert(apkUrl);
    }
  };
  if (!dlg.open) dlg.showModal();
}

// إرسال فاتورة PDF مباشرة (مرفق فعلي عبر Android Bridge في APK أو Web Share API في المتصفح) مع بديل التنزيل + واتساب
async function shareOrSendInvoicePdf(invoiceData, customerPhone, btnEl, opts) {
  const options = opts || {};
  const fileName = safeInvoicePdfName(invoiceData.orderNo);
  const cleanPhone = customerPhone ? (typeof waPhone === 'function' ? waPhone(customerPhone) : String(customerPhone).replace(/\D/g, '')) : '';
  const caption = '🧾 فاتورة مبيعات #' + (invoiceData.orderNo || '') + ' — ' + (invoiceData.storeName || '') + '\n👤 العميل: ' + (invoiceData.customerName || '') + '\n💰 الإجمالي: ' + Number(invoiceData.total || 0).toLocaleString('en-US') + ' ' + (invoiceData.currency || 'ر.ي');
  const waHref = waTextUrl(customerPhone, caption + '\n📎 مرفق ملف الفاتورة الرسمي PDF (' + fileName + ')');

  // 0) في التطبيق المثبّت القديم (بدون جسر الملفات الأصلي)، نمنع الفشل الصامت ونوجّه المستخدم بوضوح
  if (isAndroidApkEnv() && !hasNativeAndroidFileBridge()) {
    showOldApkPdfNotice(invoiceData, customerPhone, waHref);
    return false;
  }

  // 1) في متصفح الجوال (Chrome/Safari): إذا تم تجهيز الملف مسبقاً قبل النقرة نطلق navigator.share متزامناً للحفاظ على User Activation
  let pdfFile = options.prebuiltFile || null;
  if (!hasNativeAndroidFileBridge() && pdfFile && options.mode !== 'download_wa' && navigator.share && (!navigator.canShare || navigator.canShare({ files: [pdfFile] }))) {
    try {
      await navigator.share({
        title: 'فاتورة #' + (invoiceData.orderNo || ''),
        text: caption,
        files: [pdfFile]
      });
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
    }
  }

  const origTxt = btnEl ? btnEl.innerHTML : '';
  if (!pdfFile && btnEl) {
    btnEl.disabled = true;
    btnEl.innerHTML = '⏳ تجهيز PDF...';
  }
  try {
    if (!pdfFile) {
      pdfFile = await buildInvoicePdfFile(invoiceData);
    }
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = origTxt;
    }

    // 2) داخل تطبيق أندرويد المحدّث (AndroidApk Bridge): حفظ حقيقي في التنزيلات أو إرفاق PDF مباشر في واتساب
    if (hasNativeAndroidFileBridge()) {
      const b64 = await blobToBase64(pdfFile);
      if (options.mode === 'download_wa') {
        window.AndroidApp.saveFileBase64(b64, fileName, 'application/pdf');
        if (typeof toast === 'function') toast('تم حفظ ' + fileName + ' في التنزيلات ✓');
        setTimeout(() => safeOpenExternal(waHref), 500);
        return true;
      }
      if (options.mode === 'download') {
        window.AndroidApp.saveFileBase64(b64, fileName, 'application/pdf');
        if (typeof toast === 'function') toast('تم حفظ ' + fileName + ' في التنزيلات ✓');
        return true;
      }
      window.AndroidApp.shareFileBase64(b64, fileName, 'application/pdf', caption, cleanPhone);
      return true;
    }

    // 3) في المتصفح العادي (Chrome / Safari): محاولة مشاركة الملف مباشرة عبر نظام الجوال
    const canFileShare = !!(options.mode !== 'download_wa' && navigator.share && (!navigator.canShare || navigator.canShare({ files: [pdfFile] })));
    if (canFileShare) {
      try {
        await navigator.share({
          title: 'فاتورة #' + (invoiceData.orderNo || ''),
          text: caption,
          files: [pdfFile]
        });
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') return false;
        if (typeof dlg !== 'undefined' && dlg) {
          dlg.innerHTML = '<h2>📄 إرسال فاتورة PDF مباشرة</h2>' +
            '<p class="m">تم تجهيز ملف الفاتورة <b>' + esc(fileName) + '</b> للعميل <b>' + esc(invoiceData.customerName || '') + '</b>. اضغط الزر الأخضر لاختيار تطبيق واتساب وإرسال الملف مرفقاً مباشرة:</p>' +
            '<div class="row dact" style="gap:8px;flex-wrap:wrap">' +
              '<button type="button" class="p" id="pdf_sh_now" style="background:#15803d;border-color:#15803d;color:#fff">📤 إرسال ملف PDF الآن</button>' +
              '<button type="button" class="s" id="pdf_dl_wa">⬇️ تنزيل PDF وفتح واتساب</button>' +
              '<button type="button" class="s" id="pdf_sh_x">إغلاق</button>' +
            '</div>';
          $('pdf_sh_x').onclick = () => dlg.close();
          $('pdf_sh_now').onclick = async () => {
            try {
              await navigator.share({
                title: 'فاتورة #' + (invoiceData.orderNo || ''),
                text: caption,
                files: [pdfFile]
              });
              dlg.close();
            } catch (err) {
              if (err && err.name === 'AbortError') return;
              await downloadFileBlob(pdfFile, fileName);
              dlg.close();
              safeOpenExternal(waHref);
              if (typeof toast === 'function') toast('تم تنزيل PDF وفتح واتساب — أرفق الملف في المحادثة ✓');
            }
          };
          $('pdf_dl_wa').onclick = async () => {
            await downloadFileBlob(pdfFile, fileName);
            dlg.close();
            safeOpenExternal(waHref);
            if (typeof toast === 'function') toast('تم تنزيل PDF (' + fileName + ') وفتح واتساب ✓');
          };
          if (!dlg.open) dlg.showModal();
          return true;
        }
      }
    }

    // 4) تنزيل الملف مباشرة وفتح واتساب
    await downloadFileBlob(pdfFile, fileName);
    if (options.mode !== 'download') {
      safeOpenExternal(waHref);
    }
    if (typeof toast === 'function') toast('تم تنزيل ملف PDF (' + fileName + ') بنجاح ✓');
    return true;
  } catch (err) {
    if (err && err.name !== 'AbortError') {
      alert('تعذّر تجهيز ملف الـ PDF: ' + (err.message || err));
    }
  }
  if (btnEl) {
    btnEl.disabled = false;
    btnEl.innerHTML = origTxt;
  }
  return false;
}

