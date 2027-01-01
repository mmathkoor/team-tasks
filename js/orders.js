// ===== إدارة الطلبات (للفريق): لوحة حالات + طلب ببنوده ودفعاته + تصنيف الطلبات + فاتورة PDF مباشرة + واتساب =====
const OST = { new: 'جديد', preparing: 'قيد التجهيز', delivered: 'تم التوصيل', cancelled: 'ملغي', returned: 'مرتجع' };
const OCOLS = [['new', 'جديد'], ['preparing', 'قيد التجهيز'], ['delivered', 'تم التوصيل'], ['closed', 'ملغي / مرتجع']];
const OCH = ['واتساب', 'تيك توك', 'سناب شات', 'انستغرام', 'فيسبوك', 'زيارة المتجر', 'أخرى'];
const OPAYM = ['نقداً', 'تحويل بنكي', 'محفظة إلكترونية', 'أخرى'];
const OCATS = {
  normal:    { label: 'عادي',              badge: '📦 عادي',         cls: '',     bg: '#f1f5f9', fg: '#475569', rank: 5 },
  urgent:    { label: 'مستعجل جداً',       badge: '🚨 مستعجل جداً',  cls: 'late', bg: '#fef2f2', fg: '#b91c1c', rank: 0 },
  vip:       { label: 'عميل VIP',          badge: '👑 عميل VIP',     cls: 'soon', bg: '#fef3c7', fg: '#b45309', rank: 1 },
  scheduled: { label: 'توصيل بوقت محدد',   badge: '⏰ بوقت محدد',    cls: 'all',  bg: '#eff6ff', fg: '#1d4ed8', rank: 2 },
  fragile:   { label: 'قابل للكسر',        badge: '⚠️ قابل للكسر',   cls: 'soon', bg: '#fff7ed', fg: '#c2410c', rank: 3 },
  gift:      { label: 'هدية / تغليف خاص', badge: '🎁 هدية',         cls: 'ok',   bg: '#f0fdf4', fg: '#15803d', rank: 4 }
};
function stripOrderMetaNotes(s) {
  return String(s || '')
    .replace(/\[شركة:\s*[^\]]+\]\n?/g, '')
    .replace(/\[تصنيف:\s*[^\]]+\]\n?/g, '')
    .trim();
}
function orderCatOf(o) {
  if (!o) return 'normal';
  if (o.order_category && OCATS[o.order_category]) return o.order_category;
  const m = String(o.notes || '').match(/\[تصنيف:\s*([^\]]+)\]/);
  if (m) {
    const k = m[1].trim();
    if (OCATS[k]) return k;
  }
  return 'normal';
}
function orderCatMeta(o) {
  return OCATS[orderCatOf(o)] || OCATS.normal;
}
const money = n => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const oOf = id => (S.orders || []).find(o => o.id === id);
const oItems = id => (S.oitems || []).filter(i => i.order_id === id).sort((a, b) => a.pos - b.pos);
const oPays = id => (S.opay || []).filter(p => p.order_id === id);
const repName = e => e ? (((S.reps || []).find(r => same(r.email, e)) || {}).name || e) : 'بدون مندوب';
const creatorName = e => (S.members || []).find(m => same(m.email, e))?.name || e || '';
const digits = p => String(p || '').replace(/\D/g, '');
function waPhone(p) {      // رقم يمني محلي ← صيغة دولية لواتساب
  let d = digits(p); if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 9 && d[0] === '7') d = BRAND.waCountry + d; else if (d.length === 10 && d[0] === '0') d = BRAND.waCountry + d.slice(1);
  return d;
}
// ذاكرة الصور وملفاتها الجاهزة للمشاركة الفورية مع النص بدون فقدان نقرة المستخدم (User Gesture)
const ORD_IMG_MEM = { urls: {}, files: {}, busy: {} };

async function preloadOrderFiles(o) {
  if (!o || !o.id) return [];
  const itsWithImg = oItems(o.id).filter(i => i.image_path);
  if (!itsWithImg.length) return [];
  if (ORD_IMG_MEM.files[o.id] && ORD_IMG_MEM.files[o.id].length === itsWithImg.length) {
    return ORD_IMG_MEM.files[o.id];
  }
  if (ORD_IMG_MEM.busy[o.id]) return ORD_IMG_MEM.busy[o.id];
  ORD_IMG_MEM.busy[o.id] = (async () => {
    const files = [];
    for (let idx = 0; idx < itsWithImg.length; idx++) {
      const it = itsWithImg[idx];
      const shortU = typeof shortImgUrl === 'function' ? shortImgUrl(it.id, it.image_path) : (location.origin + '/api/i?c=' + encodeURIComponent(it.image_path));
      let blob = null;
      // 1) الجلب المباشر من نفس النطاق (/i/xxxxxxxx) لتفادي أي مشاكل صلاحيات أو CORS
      try {
        const r = await fetch(shortU);
        if (r.ok) {
          const b = await r.blob();
          if (b && b.size > 100) blob = b;
        }
      } catch (e) {}
      // 2) احتياطي عبر التوقيع المباشر إن لزم
      if (!blob) {
        try {
          const map = await imgSign([it.image_path]);
          const u = map[it.image_path];
          if (u) {
            const r2 = await fetch(u);
            if (r2.ok) {
              const b2 = await r2.blob();
              if (b2 && b2.size > 100) blob = b2;
            }
          }
        } catch (e) {}
      }
      if (blob) {
        ORD_IMG_MEM.urls[it.image_path] = shortU;
        files.push(new File([blob], 'order-' + o.order_no + '-' + (idx + 1) + '.jpg', { type: 'image/jpeg' }));
      }
    }
    if (files.length) ORD_IMG_MEM.files[o.id] = files;
    delete ORD_IMG_MEM.busy[o.id];
    return files;
  })();
  return ORD_IMG_MEM.busy[o.id];
}

async function hydrateOrdersMedia() {
  const activeOrders = (S.orders || []).filter(o => o.status === 'new' || o.status === 'preparing').slice(0, 15);
  for (const o of activeOrders) {
    if (oItems(o.id).some(i => i.image_path)) {
      preloadOrderFiles(o).catch(() => {});
    }
  }
}

function orderMsg(o) {
  const cur = bcurr(o), stName = bn(o);
  const catKey = orderCatOf(o), catM = orderCatMeta(o);
  const its = oItems(o.id);
  const itemsSum = its.reduce((s, i) => s + ((+i.qty || 1) * (+i.price || 0)), 0);
  const sub = +o.subtotal > 0 ? +o.subtotal : itemsSum;
  const fee = +o.delivery_fee || 0;
  const disc = +o.discount || 0;
  const calcTot = Math.max(0, sub + fee - disc);
  const tot = (sub > 0 || fee > 0) ? calcTot : (+o.total || 0);
  const paid = +o.paid || oPays(o.id).reduce((s, p) => s + (+p.amount || 0), 0);
  const bal = (sub > 0 || fee > 0) ? Math.max(0, tot - paid) : Math.max(0, +o.balance || 0);
  const L = its.map(i => {
    const link = i.image_path ? (typeof shortImgUrl === 'function' ? shortImgUrl(i.id, i.image_path) : '') : '';
    const lineTot = (+i.qty || 1) * (+i.price || 0);
    return '▫️ *' + i.name + '* × ' + (+i.qty) +
      (lineTot > 0 ? ' (' + money(lineTot) + ' ' + cur + ')' : '') +
      (i.supplier ? '\n    🏪 التاجر: ' + i.supplier : '') +
      (link ? '\n    📷 صورة المنتج: ' + link : '');
  }).join('\n') || '—';
  const cleanNotes = stripOrderMetaNotes(o.notes);
  return ['مرحباً كابتن *' + (o.rep_email ? repName(o.rep_email) : '...') + '* 🛵',
    '📦 معك طلب جديد من *' + stName + '* (#' + o.order_no + ')' + (catKey !== 'normal' ? ' — *[' + catM.badge + ']*' : ''),
    '',
    catKey !== 'normal' ? '⚡ *تصنيف الطلب:* ' + catM.badge : '',
    '🧑‍💼 مسجل الطلب: ' + creatorName(o.created_by), '🙍 العميل: ' + o.customer_name, '📞 الهاتف: ' + (o.phone || '—'), '📍 العنوان: ' + (o.address || '—'),
    '📦 سعر الأصناف (بدون التوصيل): ' + money(sub) + ' ' + cur,
    '🚚 رسوم التوصيل: ' + (fee > 0 ? '+' + money(fee) + ' ' + cur : '0 ' + cur),
    disc > 0 ? '🏷️ الخصم: -' + money(disc) + ' ' + cur : '',
    '💰 *إجمالي السعر (شامل التوصيل): ' + money(tot) + ' ' + cur + '*',
    paid > 0 ? '✅ المدفوع مسبقاً: ' + money(paid) + ' ' + cur : '',
    '💵 *المطلوب تحصيله من العميل: ' + money(bal) + ' ' + cur + '*',
    '', '----------------', '📋 *قائمة التجهيز:*', L, '----------------']
    .filter(x => x !== '')
    .concat(cleanNotes ? ['⚠️ *ملاحظات هامة:* ' + cleanNotes] : [])
    .concat(['', '🌹 قل تم وشد الهمة']).join('\n');
}

// مشاركة الطلب للمندوب: إرسال الرسالة مع الصور معاً (نفس آلية تبويب النشر) + رابط مختصر شغال 100%
async function shareOrderToRep(o, btnEl, opts) {
  if (!o) return;
  const options = opts || {};
  const msg = orderMsg(o);
  const itsWithImg = oItems(o.id).filter(i => i.image_path);
  const rPhone = repPhone(o.rep_email) ? waPhone(repPhone(o.rep_email)) : '';

  // نسخ النص فوراً للحافظة عند نقرة المستخدم (قبل أي await للحفاظ على User Activation)
  try { navigator.clipboard.writeText(msg).catch(() => {}); } catch (e) {}

  // 1) إذا كانت ملفات الصور (Blobs/Files) جاهزة في الذاكرة، نطلق navigator.share في نفس اللحظة المتزامنة للنقرة
  const readyFiles = ORD_IMG_MEM.files[o.id];
  if (!options.directWa && itsWithImg.length && readyFiles && readyFiles.length && navigator.share && (!navigator.canShare || navigator.canShare({ files: readyFiles }))) {
    try {
      await navigator.share({
        title: 'طلب #' + o.order_no,
        text: msg,
        files: readyFiles
      });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }

  // 2) إذا لم تكن الصور محمّلة بعد في الذاكرة عند النقرة الأولى، نحمّلها الآن من /i/xxxxxxxx كـ Blob
  const origTxt = btnEl ? btnEl.textContent : '';
  let files = readyFiles || [];
  if (itsWithImg.length && !files.length) {
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ تجهيز الصور…'; }
    if (typeof toast === 'function') toast('⏳ جارٍ تجهيز صور المنتجات مع الرسالة…');
    files = await preloadOrderFiles(o);
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = origTxt; }
  }

  if (!options.directWa && files.length && navigator.share && (!navigator.canShare || navigator.canShare({ files }))) {
    try {
      await navigator.share({
        title: 'طلب #' + o.order_no,
        text: msg,
        files
      });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      // إذا رفض المتصفح فتح المشاركة بسبب انتظار التحميل الأولي، نفتح زر تأكيد فوري بضغطة واحدة (الصور الآن في الذاكرة 100%)
      if (typeof dlg !== 'undefined') {
        dlg.innerHTML = '<h2>📤 إرسال الرسالة مع الصور للمندوب</h2>' +
          '<p class="m">تم تجهيز صور المنتجات (' + files.length + ') مع رسالة الطلب #' + o.order_no + '. اضغط الزر الأخضر لإرسال الرسالة مع الصور معاً:</p>' +
          '<div class="row dact" style="gap:8px;flex-wrap:wrap">' +
            '<button class="p" id="sh_now_btn" style="background:#15803d;border-color:#15803d;color:#fff">📤 إرسال الرسالة مع الصور الآن</button>' +
            '<button class="s" id="sh_wa_btn">💬 فتح واتساب المندوب بالرابط المختصر</button>' +
            '<button class="s" id="sh_x_btn">إغلاق</button>' +
          '</div>';
        $('sh_x_btn').onclick = () => dlg.close();
        $('sh_now_btn').onclick = async () => {
          try {
            await navigator.share({ title: 'طلب #' + o.order_no, text: msg, files });
            dlg.close();
          } catch (err) {
            if (err && err.name === 'AbortError') return;
            dlg.close();
            window.open('https://wa.me/' + rPhone + '?text=' + encodeURIComponent(msg), '_blank');
          }
        };
        $('sh_wa_btn').onclick = () => {
          dlg.close();
          window.open('https://wa.me/' + rPhone + '?text=' + encodeURIComponent(msg), '_blank');
        };
        if (!dlg.open) dlg.showModal();
        return;
      }
    }
  }

  // 3) للأجهزة التي لا تدعم مشاركة الملفات (أو عند اختيار فتح واتساب المندوب مباشرة): تنزيل الصور + فتح محادثة المندوب بالرسالة والرابط المختصر الشغال
  if (files.length) {
    for (const f of files) {
      try {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(f);
        a.download = f.name;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      } catch (e) {}
    }
  }

  window.open('https://wa.me/' + rPhone + '?text=' + encodeURIComponent(msg), '_blank');
}
// فاتورة العميل: أسعار البيع فقط — بدون التاجر وبدون سعر الشراء — مع هوية وشعار الشركة الخاصة بالطلب
const bProf = o => typeof getCompanyProfile === 'function' ? getCompanyProfile(o ? orderCompany(o) : activeCompanyFilter() || 'متجرك') : { displayName: BRAND.name, phone: BRAND.phone, address: BRAND.address, currency: BRAND.currency, footer: 'شكراً لتعاملكم معنا 🌹', logo: '', staffCanCost: !!(S.ordSet && S.ordSet.staff_can_cost) };
const bn = o => bProf(o).displayName || (S.ordSet && S.ordSet.store_name) || BRAND.name;
const bphone = o => bProf(o).phone || (S.ordSet && S.ordSet.store_phone) || BRAND.phone;
const baddr = o => bProf(o).address || (S.ordSet && S.ordSet.store_address) || BRAND.address;
const bcurr = o => bProf(o).currency || BRAND.currency || 'ر.ي';
const INV_TEMPLATES = {
  navy: { id: 'navy', label: '📘 الكحلي الرسمي (إبداع)', accent: '#1e2f4d' },
  orange: { id: 'orange', label: '🧡 البرتقالي العصري (مبيعات)', accent: '#f28b30' },
  yellow: { id: 'yellow', label: '💛 الأصفر والأسود الهندسي', accent: '#facc15' },
  royal: { id: 'royal', label: '👑 الملكي الذهبي الفاخر', accent: '#c9a24e' }
};
function currentInvoiceTemplate(o, tplOpt) {
  if (tplOpt && INV_TEMPLATES[tplOpt]) return tplOpt;
  const p = bProf(o);
  if (p && p.invoiceTemplate && INV_TEMPLATES[p.invoiceTemplate]) return p.invoiceTemplate;
  try {
    const saved = localStorage.getItem('inv_tpl_v1');
    if (saved && INV_TEMPLATES[saved]) return saved;
  } catch (e) {}
  return 'navy';
}
function buildOrderPdfData(o, tplOpt) {
  const its = oItems(o.id), p = bProf(o), cur = bcurr(o), catM = orderCatMeta(o);
  const tpl = currentInvoiceTemplate(o, tplOpt);
  return {
    template: tpl,
    storeName: bn(o),
    slogan: p.slogan || '',
    storePhone: bphone(o) || '',
    storeAddress: baddr(o) || '',
    taxNo: p.taxNo || '',
    terms: p.terms || 'لا يمكن استرجاع أو استبدال البضائع بعد مرور 14 يوم من تاريخ الشراء إلا في حالة وجود عيب مصنعي.\nيجب إحضار الفاتورة الأصلية عند الاسترجاع أو الاستبدال.',
    accent: (INV_TEMPLATES[tpl] && INV_TEMPLATES[tpl].accent) || p.accent || '#c9a24e',
    currency: cur,
    footer: p.footer || 'شكراً لتعاملكم معنا 🌹',
    orderNo: o.order_no,
    orderDate: o.order_date,
    customerName: o.customer_name,
    customerPhone: o.phone || '',
    customerAddress: o.address || '',
    repName: o.rep_email ? repName(o.rep_email) : '',
    categoryLabel: catM.badge,
    categoryBg: catM.bg,
    categoryColor: catM.fg,
    items: its.map(i => ({ name: i.name, qty: +i.qty || 1, price: +i.price || 0, line_total: +i.line_total || ((+i.qty || 1) * (+i.price || 0)) })),
    subtotal: +o.subtotal || 0,
    deliveryFee: +o.delivery_fee || 0,
    discount: +o.discount || 0,
    total: +o.total || 0,
    paid: +o.paid || 0,
    balance: +o.balance || 0
  };
}
async function sendOrderInvoicePdf(o, btnEl, tplOpt, pdfOpts) {
  if (!o || typeof shareOrSendInvoicePdf !== 'function') return;
  await shareOrSendInvoicePdf(buildOrderPdfData(o, tplOpt), o.phone, btnEl, pdfOpts);
}
function invoiceSendChoiceDialog(o, tplOpt) {
  if (!o) return;
  const cur = bcurr(o);
  const pdfData = buildOrderPdfData(o, tplOpt);
  const txtInv = invoiceText(o);
  const waHref = typeof waTextUrl === 'function' ? waTextUrl(o.phone, txtInv) : ('https://wa.me/' + (o.phone ? waPhone(o.phone) : '') + '?text=' + encodeURIComponent(txtInv));
  let prebuiltPdf = null;

  dlg.innerHTML = '<h2>📤 إرسال الفاتورة للعميل #' + o.order_no + '</h2>' +
    '<div style="padding:10px 12px;border-radius:10px;background:var(--col);border:1px solid var(--line);margin-bottom:12px">' +
      '<div style="font-weight:700;font-size:15px">👤 ' + esc(o.customer_name) + (o.phone ? ' · <span dir="ltr">' + esc(o.phone) + '</span>' : '') + '</div>' +
      '<div class="m" style="margin-top:4px">💰 الإجمالي: <b>' + money(o.total) + ' ' + esc(cur) + '</b> · المتبقي: <b>' + money(o.balance) + ' ' + esc(cur) + '</b></div>' +
      '<div id="ich_st" class="m" style="margin-top:6px;font-size:12px">⏳ جارٍ تجهيز ملف PDF عالي الدقة للإرسال المباشر…</div>' +
    '</div>' +
    '<div style="display:grid;gap:8px">' +
      '<button type="button" class="p" id="ich_pdf" style="background:#15803d;border-color:#15803d;color:#fff;padding:12px;font-size:14.5px">📄 إرسال فاتورة PDF مباشرة (ملف مرفق)</button>' +
      '<button type="button" class="p" id="ich_txt" style="background:#0d9488;border-color:#0d9488;color:#fff;padding:12px;font-size:14.5px">💬 إرسال فاتورة نصية (واتساب)</button>' +
      '<button type="button" class="s" id="ich_dl" style="padding:10px">⬇️ تنزيل ملف PDF + فتح واتساب العميل</button>' +
      '<div class="row" style="gap:6px">' +
        '<button type="button" class="s" id="ich_prev" style="flex:1">🧾 معاينة وطباعة الفاتورة</button>' +
        '<button type="button" class="s" id="ich_cp" style="flex:1">📋 نسخ النص</button>' +
      '</div>' +
    '</div>' +
    '<div class="row dact"><button type="button" class="s" id="ich_x">إغلاق</button></div>';

  $('ich_x').onclick = () => dlg.close();
  $('ich_txt').onclick = () => {
    dlg.close();
    if (typeof safeOpenExternal === 'function') safeOpenExternal(waHref);
    else window.open(waHref, '_blank');
  };
  $('ich_pdf').onclick = () => sendOrderInvoicePdf(o, $('ich_pdf'), tplOpt, { prebuiltFile: prebuiltPdf });
  $('ich_dl').onclick = () => sendOrderInvoicePdf(o, $('ich_dl'), tplOpt, { prebuiltFile: prebuiltPdf, mode: 'download_wa' });
  $('ich_prev').onclick = () => invoiceDialog(o);
  $('ich_cp').onclick = async () => {
    try {
      await navigator.clipboard.writeText(txtInv);
      $('ich_cp').textContent = 'تم النسخ ✓';
      if (typeof toast === 'function') toast('تم نسخ نص الفاتورة ✓');
    } catch (e) { alert('تعذّر النسخ'); }
  };
  if (!dlg.open) dlg.showModal();

  if (typeof buildInvoicePdfFile === 'function') {
    buildInvoicePdfFile(pdfData).then(f => {
      prebuiltPdf = f;
      if ($('ich_st')) {
        $('ich_st').textContent = '✅ ملف PDF جاهز الآن للإرسال المباشر بضغطة واحدة';
        $('ich_st').style.color = 'var(--ok)';
      }
    }).catch(() => {
      if ($('ich_st')) $('ich_st').textContent = '💡 يمكنك اختيار الإرسال بصيغة PDF أو فاتورة نصية.';
    });
  }
}
function invoiceText(o) {
  const its = oItems(o.id), p = bProf(o), cur = bcurr(o), catKey = orderCatOf(o), catM = orderCatMeta(o);
  return ['🧾 *فاتورة مبيعات #' + o.order_no + '* — *' + bn(o) + '*']
    .concat(p.slogan ? ['_' + p.slogan + '_'] : [])
    .concat([
      '📅 التاريخ: ' + o.order_date,
      catKey !== 'normal' ? '⚡ التصنيف: ' + catM.badge : '',
      '👤 العميل: ' + o.customer_name + (o.phone ? ' (' + o.phone + ')' : ''),
      o.address ? '📍 العنوان: ' + o.address : '',
      '',
      '📦 *الأصناف:*'
    ].filter(x => x !== ''))
    .concat(its.map((i, idx) => (idx + 1) + '. *' + i.name + '* × ' + (+i.qty) + ' ← ' + money(i.line_total) + ' ' + cur)).concat(['────────────────'])
    .concat(['المجموع الفرعي: ' + money(o.subtotal) + ' ' + cur]).concat(+o.delivery_fee ? ['رسوم التوصيل: ' + money(o.delivery_fee) + ' ' + cur] : []).concat(+o.discount ? ['الخصم: -' + money(o.discount) + ' ' + cur] : [])
    .concat(['💰 *الإجمالي النهائي: ' + money(o.total) + ' ' + cur + '*', '✅ المدفوع: ' + money(o.paid) + ' ' + cur, '⏳ *المتبقي: ' + money(o.balance) + ' ' + cur + '*'])
    .concat(bphone(o) ? ['', '📞 للتواصل: ' + bphone(o)] : []).concat(baddr(o) ? ['📍 ' + baddr(o)] : []).concat(['', p.footer || 'شكراً لتعاملكم معنا 🌹']).join('\n');
}
const canCost = o => isAdmin() || (typeof memberPerms === 'function' && memberPerms(S.me).canCost) || !!bProf(o).staffCanCost;
const costOf = id => (S.ocost || {})[id] || 0;
const oCostTotal = o => oItems(o.id).reduce((a, i) => a + (+i.qty) * costOf(i.id), 0);
const oProfit = o => (+o.subtotal) - (+o.discount) - oCostTotal(o);
const repPhone = e => ((S.reps || []).find(r => same(r.email, e)) || {}).phone || '';
const sameDay = o => o.order_date === today();
function oKpis() {
  const O = S.orders || [], live = O.filter(o => o.status !== 'cancelled' && o.status !== 'returned'), m = today().slice(0, 7);
  const urg = O.filter(o => (o.status === 'new' || o.status === 'preparing') && orderCatOf(o) === 'urgent').length;
  return { today: O.filter(o => sameDay(o) && o.status !== 'cancelled').length, wait: O.filter(o => o.status === 'new').length, prep: O.filter(o => o.status === 'preparing').length, urg,
    sales: live.filter(o => String(o.order_date).slice(0, 7) === m).reduce((a, o) => a + +o.total, 0), due: O.filter(o => o.status === 'delivered').reduce((a, o) => a + Math.max(0, +o.balance), 0) };
}
function ordersFiltered() {
  const f = S.of || (S.of = { q: '', rep: '', cat: '', ch: '', pay: '', from: '', to: '', all: false }), q = (f.q || '').trim().toLowerCase();
  return (S.orders || []).filter(o =>
    (!f.rep || (f.rep === '_none' ? !o.rep_email : same(o.rep_email, f.rep))) &&
    (!f.cat || orderCatOf(o) === f.cat) &&
    (!f.ch || o.channel === f.ch) &&
    (!f.pay || (f.pay === 'unpaid' ? +o.balance > 0 : f.pay === 'paid' ? +o.balance <= 0 : true)) &&
    (!f.from || String(o.order_date || '') >= f.from) &&
    (!f.to || String(o.order_date || '') <= f.to) &&
    (!q || ('#' + o.order_no + ' ' + o.customer_name + ' ' + (o.phone || '') + ' ' + (o.address || '') + ' ' + orderCatMeta(o).label).toLowerCase().includes(q))
  );
}
function ocard(o) {
  const its = oItems(o.id), names = its.slice(0, 2).map(i => esc(i.name) + (+i.qty > 1 ? ' ×' + (+i.qty) : '')).join('، ') + (its.length > 2 ? ' +' + (its.length - 2) : '');
  const imgCount = its.filter(i => i.image_path).length;
  const bal = +o.balance, closed = o.status === 'cancelled' || o.status === 'returned', cur = bcurr(o);
  const showCoBadge = typeof isSuperAdmin === 'function' && isSuperAdmin() && !activeCompanyFilter();
  const oCo = orderCompany(o);
  const catKey = orderCatOf(o), catM = orderCatMeta(o);
  const A = {
    new: [['assign', '🛵 إسناد وتجهيز', 'p'], ['sendinv', '📤 فاتورة (نص / PDF)', ''], ['inv', '🧾']],
    preparing: [['wa', '📲 للمندوب'], ['sendinv', '📤 فاتورة (نص / PDF)', ''], ['eye', '👁'], ['deliver', '✅ تم التوصيل'], ['inv', '🧾'], ['cancel', '❌']],
    delivered: (bal > 0 ? [['pay', '💰 دفعة']] : []).concat([['sendinv', '📤 إرسال فاتورة (نص / PDF)', 'p'], ['inv', '🧾 فاتورة']]),
    cancelled: [['reopen', '↩ إعادة فتح']],
    returned: [['reopen', '↩ إعادة فتح']]
  }[o.status] || [];
  const urgStyle = (!closed && catKey === 'urgent') ? ' style="border-inline-start:4px solid var(--late);box-shadow:0 4px 14px rgba(185,28,28,.1)"' : (!closed && catKey === 'vip') ? ' style="border-inline-start:4px solid var(--gold)"' : '';
  return '<div class="oc ' + o.status + '" data-oid="' + o.id + '"' + urgStyle + '>' +
    '<div class="bar">' +
      '<div style="display:flex;align-items:center;gap:6px"><b>#' + o.order_no + '</b>' +
      (catKey !== 'normal' ? '<span class="chip ' + catM.cls + '" style="font-weight:700">' + esc(catM.badge) + '</span>' : '') +
      '</div>' +
      '<span class="m">' + esc(o.order_date) + '</span>' +
    '</div>' +
    '<div class="oc-n">' + esc(o.customer_name) + '</div>' +
    (o.phone ? '<div class="m" dir="ltr" style="text-align:start">' + esc(o.phone) + '</div>' : '') +
    (o.address ? '<div class="oc-a">📍 ' + esc(o.address) + '</div>' : '') +
    '<div class="oc-i">' + (names || '<span class="m">بدون بنود</span>') + '</div>' +
    '<div class="meta">' +
    (showCoBadge ? '<span class="chip">🏢 ' + esc(oCo) + '</span>' : '') +
    '<span class="chip all">' + money(o.total) + ' ' + esc(cur) + '</span>' +
    (!closed && bal > 0 ? '<span class="chip late">متبقي ' + money(bal) + '</span>' : !closed && +o.total > 0 ? '<span class="chip ok">مسدّد ✓</span>' : '') +
    (o.rep_email ? '<span class="chip">🛵 ' + esc(repName(o.rep_email)) + '</span>' : (!closed && o.status !== 'delivered' ? '<span class="chip soon">بدون مندوب</span>' : '')) +
    (imgCount ? '<span class="chip ok" title="صور المنتجات مرفقة وتظهر للمندوب">📷 ' + imgCount + (imgCount === 1 ? ' صورة للمندوب' : ' صور للمندوب') + '</span>' : '') +
    (o.channel ? '<span class="chip">' + esc(o.channel) + '</span>' : '') + (canCost(o) && !closed ? '<span class="chip ' + (oProfit(o) >= 0 ? 'ok' : 'late') + '">ربح ' + money(oProfit(o)) + '</span>' : '') + '</div>' +
    (closed && o.cancel_reason ? '<div class="dnote" style="background:var(--latesoft);color:var(--late)">السبب: ' + esc(o.cancel_reason) + '</div>' : '') +
    (A.length ? '<div class="acts">' + A.map(a => '<button class="' + (a[2] || '') + '" data-oa="' + a[0] + '" data-id="' + o.id + '">' + a[1] + '</button>').join('') + '</div>' : '') + '</div>';
}
function oBoardHtml() {
  const f = S.of, rows = ordersFiltered(), searching = !!((f.q || '').trim() || f.rep || f.cat || f.ch || f.pay || f.from || f.to);
  const col = k => {
    const list = rows.filter(o => k === 'closed' ? (o.status === 'cancelled' || o.status === 'returned') : o.status === k);
    if (k === 'new' || k === 'preparing') {
      return list.slice().sort((a, b) => (orderCatMeta(a).rank - orderCatMeta(b).rank) || ((b.order_no || 0) - (a.order_no || 0)));
    }
    return list;
  };
  return '<div class="ctabs">' + OCOLS.map(([k, l]) => '<button data-oc="' + k + '" class="' + (S.ocol === k ? 'on' : '') + '">' + l + ' (' + col(k).length + ')</button>').join('') + '</div>' +
    '<div class="board ob">' + OCOLS.map(([k, l]) => {
      let items = col(k), more = 0; if ((k === 'delivered' || k === 'closed') && !searching && !f.all && items.length > 20) { more = items.length - 20; items = items.slice(0, 20); }
      return '<div class="col ' + (S.ocol === k ? 'on' : '') + '" data-st="' + (k === 'closed' ? 'done' : k === 'new' ? 'todo' : k === 'preparing' ? 'doing' : 'done') + '"><div class="ch"><span>' + l + '</span><i>' + col(k).length + '</i></div>' +
        (items.length ? items.map(ocard).join('') : '<div class="empty">لا طلبات</div>') + (more ? '<button class="s" data-omore="1" style="width:100%">عرض ' + more + ' أخرى</button>' : '') + '</div>';
    }).join('') + '</div>';
}
function ordVizStripHtml() {
  const O = S.orders || [];
  if (!O.length && S.hideOrdViz) return '';
  const cur = bcurr();
  const nNew = O.filter(o => o.status === 'new').length;
  const nPrep = O.filter(o => o.status === 'preparing').length;
  const nDel = O.filter(o => o.status === 'delivered').length;
  const nClosed = O.filter(o => o.status === 'cancelled' || o.status === 'returned').length;
  const delRate = O.length ? Math.round(100 * nDel / O.length) : 0;

  const live = O.filter(o => o.status !== 'cancelled' && o.status !== 'returned');
  const totSales = live.reduce((a, o) => a + (+o.total || 0), 0);
  const totPaid = live.reduce((a, o) => a + (+o.paid || 0), 0);
  const totDue = live.reduce((a, o) => a + Math.max(0, +o.balance || 0), 0);
  const payPct = totSales > 0 ? Math.min(100, Math.round(100 * totPaid / totSales)) : 0;
  const cc = canCost();
  const totProfit = cc ? live.reduce((a, o) => a + oProfit(o), 0) : 0;

  // قناة الطلب (أعلى 4 قنوات)
  const chMap = {};
  live.forEach(o => { const c = o.channel || 'مباشر / غير محدد'; chMap[c] = (chMap[c] || 0) + (+o.total || 0); });
  const chList = Object.entries(chMap).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const maxCh = chList.length ? Math.max(1, chList[0][1]) : 1;

  const donutSvg = typeof svgDonut === 'function' ? svgDonut([
    { l: 'تم التوصيل', n: nDel, c: 'var(--c-done)' },
    { l: 'قيد التجهيز', n: nPrep, c: 'var(--c-doing)' },
    { l: 'جديد', n: nNew, c: 'var(--c-todo)' },
    { l: 'ملغي/مرتجع', n: nClosed, c: 'var(--c-late)' }
  ], delRate + '%', 'توصيل') : '';

  if (S.hideOrdViz) {
    return '<div class="bar" style="margin:6px 0 10px"><button class="s" id="ov_tog" type="button">📊 إظهار لوحة الرسوم البيانية للطلبات</button></div>';
  }

  return '<div class="ord-viz-wrap">' +
    '<div class="bar" style="margin-bottom:8px"><span style="font-weight:700;font-size:14px">📊 المؤشرات الرسومية والتحليل الفوري</span><div class="row s"><button class="s" id="ov_go_dash" type="button" style="font-size:12px">📈 لوحة الأرقام والتقارير ⬅</button><button class="s" id="ov_tog" type="button" style="font-size:12px">إخفاء ▲</button></div></div>' +
    '<div class="ord-viz-grid">' +
      '<div class="ord-vcard">' +
        '<div class="ov-title">توزيع حالات الطلبات (' + O.length + ')</div>' +
        '<div class="dsh-flex">' + donutSvg +
          '<div class="dsh-legend">' +
            '<div data-oc-jump="delivered" style="cursor:pointer"><i style="background:var(--c-done)"></i>تم التوصيل <b>' + nDel + '</b></div>' +
            '<div data-oc-jump="preparing" style="cursor:pointer"><i style="background:var(--c-doing)"></i>قيد التجهيز <b>' + nPrep + '</b></div>' +
            '<div data-oc-jump="new" style="cursor:pointer"><i style="background:var(--c-todo)"></i>جديد <b>' + nNew + '</b></div>' +
            '<div data-oc-jump="closed" style="cursor:pointer"><i style="background:var(--c-late)"></i>ملغي/مرتجع <b>' + nClosed + '</b></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ord-vcard">' +
        '<div class="ov-title">كفاءة التحصيل والسيولة المالية</div>' +
        '<div class="ov-fin-main"><span class="m">إجمالي المبيعات الفعّالة</span><b style="font-size:18px;font-variant-numeric:tabular-nums">' + money(totSales) + ' ' + esc(cur) + '</b></div>' +
        '<div class="ov-gauge"><i style="width:' + payPct + '%;background:var(--c-done)" title="محصّل ' + payPct + '%"></i></div>' +
        '<div class="bar" style="font-size:12.5px;margin-top:6px"><span style="color:var(--ok)">✓ المحصّل: <b style="font-variant-numeric:tabular-nums">' + money(totPaid) + '</b> (' + payPct + '%)</span><span style="color:var(--late)">⏳ المتبقي: <b style="font-variant-numeric:tabular-nums">' + money(totDue) + '</b></span></div>' +
        (cc ? '<div class="bar" style="font-size:12.5px;margin-top:8px;padding-top:6px;border-top:1px dashed var(--line)"><span>صافي ربح البضاعة</span><b style="color:' + (totProfit >= 0 ? 'var(--ok)' : 'var(--late)') + ';font-variant-numeric:tabular-nums">' + money(totProfit) + ' ' + esc(cur) + '</b></div>' : '') +
      '</div>' +
      '<div class="ord-vcard">' +
        '<div class="ov-title">أعلى قنوات المبيعات إيراداً</div>' +
        (chList.length ? '<div class="ov-bars">' + chList.map(([ch, val]) => {
          const w = Math.max(6, Math.round(100 * val / maxCh));
          return '<div class="ov-bar-row"><div class="bar" style="font-size:12.5px"><span>' + esc(ch) + '</span><b style="font-variant-numeric:tabular-nums">' + money(val) + ' ' + esc(cur) + '</b></div><div class="dsh-bar"><i style="width:' + w + '%;background:var(--acc)"></i></div></div>';
        }).join('') + '</div>' : '<div class="m" style="padding:14px 0;text-align:center">تظهر القنوات فور تسجيل الطلبات</div>') +
      '</div>' +
    '</div>' +
  '</div>';
}
function ordersView() {
  if (S.ordErr) return '<div class="card"><b>الطلبات غير مفعّلة بعد.</b><p class="m">شغّل ملفات SQL في Supabase ثم اضغط تحديث.</p></div>';
  S.of = S.of || { q: '', rep: '', cat: '', ch: '', pay: '', from: '', to: '', all: false }; S.ocol = S.ocol || 'new'; S.otab = S.otab || 'board';
  const subTabs = '<div class="seg" style="margin-bottom:12px"><button type="button" data-otab="board" class="' + (S.otab === 'board' ? 'on' : '') + '">📦 لوحة الطلبات</button><button type="button" data-otab="reports" class="' + (S.otab === 'reports' ? 'on' : '') + '">📊 تقارير وكشوفات الطلبات</button></div>';
  if (S.otab === 'reports' && typeof reportsView === 'function') {
    return subTabs + reportsView();
  }
  const cur = bcurr();
  const K = oKpis(), kc = (v, l, c) => '<div class="stat ' + (c || '') + '"><b>' + v + '</b><span>' + l + '</span></div>';
  const catOpts = '<option value="">⚡ كل التصنيفات</option>' + Object.entries(OCATS).map(([k, v]) => '<option value="' + k + '"' + (S.of.cat === k ? ' selected' : '') + '>' + v.badge + '</option>').join('');
  const channels = [...new Set([...OCH, ...(S.orders || []).map(o => o.channel).filter(Boolean)])];
  const chOpts = '<option value="">📡 كل القنوات</option>' + channels.map(c => '<option value="' + esc(c) + '"' + (S.of.ch === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
  return subTabs +
    '<div class="stats kpis">' + kc(K.today, 'طلبات اليوم') + kc(K.wait, 'بانتظار الإسناد', K.wait ? 'soon' : '') + kc(K.prep, 'قيد التوصيل') + (K.urg ? kc('🚨 ' + K.urg, 'طلبات مستعجلة', 'late') : '') + kc(money(K.sales), 'مبيعات الشهر (' + esc(cur) + ')', 'ok') + kc(money(K.due), 'ديون العملاء', K.due ? 'late' : '') + '</div>' +
    ordVizStripHtml() +
    '<div class="tools"><input id="o_q" type="search" placeholder="🔎 بحث: اسم، هاتف، رقم طلب، تصنيف…" value="' + esc(S.of.q) + '" style="flex:2 1 200px">' +
    '<select id="o_fcat" title="تصفية حسب تصنيف الطلب">' + catOpts + '</select>' +
    '<select id="o_fr"><option value="">كل المندوبين</option><option value="_none"' + (S.of.rep === '_none' ? ' selected' : '') + '>بدون مندوب</option>' + (S.reps || []).map(r => '<option value="' + esc(r.email) + '"' + (same(S.of.rep, r.email) ? ' selected' : '') + '>🛵 ' + esc(r.name) + '</option>').join('') + '</select>' +
    '<button class="s" id="o_adv_btn" title="فلاتر متقدمة للطلبات">🎛️ فلاتر متقدمة</button>' +
    '<button class="p" id="o_new">＋ طلب جديد</button></div>' +
    '<div id="o_adv_box" class="adv-filter-bar' + (S.showOrdAdv ? '' : ' hide') + '" style="margin-bottom:12px">' +
      '<div class="adv-filter-grid">' +
        '<select id="o_fch">' + chOpts + '</select>' +
        '<select id="o_fpay">' +
          '<option value="">💳 كل حالات السداد</option>' +
          '<option value="unpaid"' + (S.of.pay === 'unpaid' ? ' selected' : '') + '>⏳ متبقي عليه رصيد</option>' +
          '<option value="paid"' + (S.of.pay === 'paid' ? ' selected' : '') + '>✅ مسدّد بالكامل</option>' +
        '</select>' +
        '<input type="date" id="o_ffrom" value="' + esc(S.of.from || '') + '" title="من تاريخ">' +
        '<input type="date" id="o_fto" value="' + esc(S.of.to || '') + '" title="إلى تاريخ">' +
        '<button class="s" id="o_freset">↺ مسح الفلاتر</button>' +
      '</div>' +
    '</div>' +
    '<div id="o_board">' + oBoardHtml() + '</div><button class="fab" id="o_fab" aria-label="طلب جديد">＋</button>';
}
function bindOrders() {
  if (S.ordErr) return;
  document.querySelectorAll('[data-otab]').forEach(b => b.onclick = () => { S.otab = b.dataset.otab; render(); });
  if (S.otab === 'reports' && typeof bindReports === 'function') return bindReports();
  if ($('ov_tog')) $('ov_tog').onclick = () => { S.hideOrdViz = !S.hideOrdViz; render(); };
  if ($('ov_go_dash')) $('ov_go_dash').onclick = () => { S.view = 'dash'; render(); };
  document.querySelectorAll('[data-oc-jump]').forEach(b => b.onclick = () => { S.ocol = b.dataset.ocJump; drawOBoard(); });
  $('o_q').oninput = e => { S.of.q = e.target.value; drawOBoard(); };
  if ($('o_fcat')) $('o_fcat').onchange = e => { S.of.cat = e.target.value; drawOBoard(); };
  $('o_fr').onchange = e => { S.of.rep = e.target.value; drawOBoard(); };
  if ($('o_adv_btn')) $('o_adv_btn').onclick = () => { S.showOrdAdv = !S.showOrdAdv; $('o_adv_box')?.classList.toggle('hide', !S.showOrdAdv); };
  if ($('o_fch')) $('o_fch').onchange = e => { S.of.ch = e.target.value; drawOBoard(); };
  if ($('o_fpay')) $('o_fpay').onchange = e => { S.of.pay = e.target.value; drawOBoard(); };
  if ($('o_ffrom')) $('o_ffrom').onchange = e => { S.of.from = e.target.value; drawOBoard(); };
  if ($('o_fto')) $('o_fto').onchange = e => { S.of.to = e.target.value; drawOBoard(); };
  if ($('o_freset')) $('o_freset').onclick = () => {
    S.of = { q: '', rep: '', cat: '', ch: '', pay: '', from: '', to: '', all: false };
    render();
  };
  $('o_new').onclick = $('o_fab').onclick = () => orderDialog(null);
  bindOBoard();
}
function drawOBoard() { $('o_board').innerHTML = oBoardHtml(); bindOBoard(); }
function bindOBoard() {
  document.querySelectorAll('[data-oc]').forEach(b => b.onclick = () => { S.ocol = b.dataset.oc; drawOBoard(); });
  document.querySelectorAll('[data-omore]').forEach(b => b.onclick = () => { S.of.all = true; drawOBoard(); });
  document.querySelectorAll('.oc').forEach(el => el.onclick = e => { if (e.target.closest('[data-oa]')) return; orderDialog(oOf(el.dataset.oid)); });
  document.querySelectorAll('[data-oa]').forEach(b => b.onclick = e => { e.stopPropagation(); oAction(b.dataset.oa, b.dataset.id, b); });
  hydrateOrdersMedia().catch(() => {});
}

/* ---------- تحديث وإشعار ---------- */
async function oUpdate(id, patch) {
  const o = oOf(id); if (!o) return false;
  const { error } = await sb.from('ord_orders').update(patch).eq('id', id);
  if (error) { alert('تعذّر الحفظ: ' + error.message); return false; }
  if ('status' in patch || 'rep_email' in patch) apiPost('/api/order-push', JSON.stringify({ order_id: id })).catch(() => {});
  await load(); return true;
}
async function oAction(a, id, btnEl) {
  const o = oOf(id); if (!o) return;
  if (a === 'wa') {
    await shareOrderToRep(o, btnEl);
  }
  else if (a === 'sendinv') invoiceSendChoiceDialog(o);
  else if (a === 'pdf') await sendOrderInvoicePdf(o, btnEl);
  else if (a === 'eye') previewDialog(o);
  else if (a === 'assign') assignDialog(o);
  else if (a === 'deliver') deliverDialog(o);
  else if (a === 'cancel') cancelDialog(o);
  else if (a === 'pay') payDialog(o);
  else if (a === 'inv') invoiceDialog(o);
  else if (a === 'reopen') { if (confirm('إعادة الطلب #' + o.order_no + ' إلى «جديد»؟')) oUpdate(id, { status: 'new' }); }
}
async function previewDialog(o) {
  const its = oItems(o.id), imgItems = its.filter(i => i.image_path);
  if (imgItems.length) preloadOrderFiles(o).catch(() => {});
  const msg = orderMsg(o);
  const imgsHtml = imgItems.length ? (
    '<div class="obox" style="margin-bottom:10px">' +
      '<div class="bar" style="margin-bottom:6px"><b>📷 صور المنتجات المرفقة للمندوب (' + imgItems.length + ')</b><span class="chip ok">تُرسل كصورة فعلية مع النص</span></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
        imgItems.map(i => {
          const shortU = typeof shortImgUrl === 'function' ? shortImgUrl(i.id, i.image_path) : (location.origin + '/api/i?c=' + encodeURIComponent(i.image_path));
          return '<a href="' + esc(shortU) + '" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:8px;padding:6px 10px;border:1px solid var(--line);border-radius:10px;background:var(--card);text-decoration:none;color:var(--ink)">' +
            '<img src="' + esc(shortU) + '" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:8px;border:1px solid var(--line)">' +
            '<div><b style="font-size:12.5px;display:block">' + esc(i.name) + '</b><span class="m" style="font-size:11px" dir="ltr">' + esc(shortU) + '</span></div>' +
          '</a>';
        }).join('') +
      '</div>' +
    '</div>'
  ) : '<div class="m" style="margin-bottom:8px">💡 لا توجد صور مرفقة للأصناف في هذا الطلب (يمكنك إرفاق صورة لكل صنف من نافذة تعديل الطلب لتُرسل مع النص للمندوب).</div>';

  dlg.innerHTML = '<h2>👁 معاينة رسالة وصور المندوب</h2>' + imgsHtml + '<pre class="msgp">' + esc(msg) + '</pre>' +
    '<div class="row dact" style="flex-wrap:wrap;gap:6px">' +
      '<button class="p s" id="pv_wa">📤 إرسال الصورة مع النص للمندوب</button>' +
      (imgItems.length ? '<button class="s" id="pv_wa_direct">💬 واتساب المندوب (نص + رابط + تنزيل الصورة)</button>' : '') +
      '<button class="s" id="pv_cp">📋 نسخ الرسالة</button>' +
      '<button class="s" id="pv_x">إغلاق</button>' +
    '</div>';
  $('pv_x').onclick = () => dlg.close();
  $('pv_cp').onclick = async () => { try { await navigator.clipboard.writeText(msg); $('pv_cp').textContent = 'تم النسخ ✓'; if (typeof toast === 'function') toast('تم نسخ رسالة المندوب ✓'); } catch (e) { alert('تعذّر النسخ'); } };
  $('pv_wa').onclick = () => shareOrderToRep(o, $('pv_wa'));
  if ($('pv_wa_direct')) $('pv_wa_direct').onclick = () => shareOrderToRep(o, $('pv_wa_direct'), { directWa: true });
  dlg.showModal();
}
function assignDialog(o) {
  const reps = S.reps || [];
  if (oItems(o.id).some(i => i.image_path)) preloadOrderFiles(o).catch(() => {});
  dlg.innerHTML = '<h2>🛵 إسناد الطلب #' + o.order_no + '</h2><div class="m" style="margin-bottom:10px">' + esc(o.customer_name) + (o.address ? ' — ' + esc(o.address) : '') + '</div>' +
    (reps.length ? '<label>المندوب<select id="as_r">' + reps.map(r => '<option value="' + esc(r.email) + '"' + (same(o.rep_email, r.email) ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') + '</select></label><p class="m">سيصل المندوب إشعار فوراً، ويتحول الطلب إلى «قيد التجهيز».</p>' :
      '<div class="empty">لا يوجد مندوبون بعد.<br>أضف مندوباً من الإعدادات ← إدارة الأعضاء (الدور: مندوب توصيل).</div>') +
    '<div class="row dact" style="flex-wrap:wrap;gap:6px">' +
      (reps.length ? '<button class="p s" id="as_ok">إسناد وتجهيز</button><button class="s" id="as_wa" style="background:#0d9488;color:#fff;border-color:#0d9488;font-weight:700">📲 إسناد وإرسال الرسالة مع الصور للمندوب</button>' : '') +
      '<button class="s" id="as_x">إلغاء</button>' +
    '</div>';
  $('as_x').onclick = () => dlg.close();
  if (reps.length) {
    $('as_ok').onclick = async () => { const r = $('as_r').value; dlg.close(); await oUpdate(o.id, { rep_email: r, status: 'preparing' }); };
    $('as_wa').onclick = async () => {
      const r = $('as_r').value;
      o.rep_email = r;
      o.status = 'preparing';
      dlg.close();
      oUpdate(o.id, { rep_email: r, status: 'preparing' });
      await shareOrderToRep(o, null);
    };
  }
  dlg.showModal();
}
function deliverDialog(o) {
  const bal = +o.balance, cur = bcurr(o);
  dlg.innerHTML = '<h2>✅ تأكيد توصيل #' + o.order_no + '</h2><div style="font-weight:700;margin-bottom:8px">' + esc(o.customer_name) + '</div>' +
    (bal > 0 ? '<label class="chk"><input type="checkbox" id="dv_c" checked> تم تحصيل المتبقي (' + money(bal) + ' ' + esc(cur) + ') الآن</label>' : '<p class="m">الطلب مسدّد بالكامل.</p>') +
    '<div class="row dact"><button class="p s" id="dv_ok">تأكيد التوصيل</button><button class="s" id="dv_x">رجوع</button></div>';
  $('dv_x').onclick = () => dlg.close();
  $('dv_ok').onclick = async () => {
    const collect = bal > 0 && $('dv_c').checked; dlg.close();
    if (await oUpdate(o.id, { status: 'delivered' }) && collect) { const { error } = await sb.from('ord_payments').insert({ order_id: o.id, amount: bal, method: 'نقداً', note: 'تحصيل عند التوصيل', created_by: S.me.email }); if (error) alert('تعذّر تسجيل الدفعة: ' + error.message); load(); }
  };
  dlg.showModal();
}
function cancelDialog(o) {
  dlg.innerHTML = '<h2>❌ إلغاء الطلب #' + o.order_no + '</h2><label>سبب الإلغاء (إجباري)<textarea id="cn_r" rows="3" placeholder="مثال: العميل لا يرد"></textarea></label><div class="row dact"><button class="dng s" id="cn_ok" disabled>تأكيد الإلغاء</button><button class="s" id="cn_x">رجوع</button></div>';
  $('cn_x').onclick = () => dlg.close();
  $('cn_r').oninput = () => { $('cn_ok').disabled = $('cn_r').value.trim().length < 3; };
  $('cn_ok').onclick = async () => { const r = $('cn_r').value.trim(); dlg.close(); await oUpdate(o.id, { status: 'cancelled', cancel_reason: r }); };
  dlg.showModal(); $('cn_r').focus();
}
function payDialog(o) {
  const cur = bcurr(o);
  dlg.innerHTML = '<h2>💰 دفعة للطلب #' + o.order_no + '</h2><div class="m" style="margin-bottom:8px">المتبقي: <b>' + money(o.balance) + ' ' + esc(cur) + '</b></div><div class="row"><label>المبلغ<input id="pm_a" type="number" min="0" step="any" value="' + (+o.balance > 0 ? +o.balance : '') + '"></label><label>الطريقة<select id="pm_m">' + OPAYM.map(x => '<option>' + x + '</option>').join('') + '</select></label></div><label style="margin-top:8px">ملاحظة<input id="pm_n"></label><div class="row dact"><button class="p s" id="pm_ok">تسجيل الدفعة</button><button class="s" id="pm_x">إلغاء</button></div>';
  $('pm_x').onclick = () => dlg.close();
  $('pm_ok').onclick = async () => { const a = +$('pm_a').value; if (!(a > 0)) return $('pm_a').focus(); const { error } = await sb.from('ord_payments').insert({ order_id: o.id, amount: a, method: $('pm_m').value, note: $('pm_n').value.trim() || null, created_by: S.me.email }); if (error) return alert('تعذّر الحفظ: ' + error.message); dlg.close(); load(); };
  dlg.showModal(); $('pm_a').focus();
}
// ===== الفاتورة الاحترافية بـ 4 قوالب مصممة بدقة ومطابقة للنماذج المرفقة (بسعر البيع فقط) =====
function invoiceInner(o, tplOpt) {
  const its = oItems(o.id), pays = oPays(o.id), p = bProf(o), cur = bcurr(o);
  const tpl = currentInvoiceTemplate(o, tplOpt);
  const rawLogo = p.logo || BRAND.logo;
  const logo = rawLogo && rawLogo.startsWith('/') ? location.origin + rawLogo : rawLogo;
  const accent = p.accent || '#c9a24e';
  const bal = +o.balance;
  const totQty = its.reduce((a, i) => a + (+i.qty || 0), 0);
  const termsText = p.terms || 'لا يمكن استرجاع أو استبدال البضائع بعد مرور 14 يوم من تاريخ الشراء إلا في حالة وجود عيب مصنعي.\nيجب إحضار الفاتورة الأصلية عند الاسترجاع أو الاستبدال.';
  const stamp = bal <= 0 && +o.total > 0
    ? '<span class="inv-stamp ok">✓ مسدّدة بالكامل</span>'
    : (+o.paid > 0 ? '<span class="inv-stamp part">مدفوع جزئياً · متبقي ' + money(bal) + ' ' + esc(cur) + '</span>' : '<span class="inv-stamp due">⏳ مستحقة الدفع: ' + money(bal) + ' ' + esc(cur) + '</span>');

  // 1) القالب الكحلي الرسمي (مطابق للنموذج الأول: شريط كحلي علوي عريض "فــــاتورة" + شعار يمين + جدول كحلي + القواعد والتعليمات + مع خالص الشكر)
  if (tpl === 'navy') {
    const navy = '#1e2f4d';
    return '<div class="inv inv-tpl-navy" style="background:#fff;color:#0f172a;padding:0;overflow:hidden;border:1px solid #cbd5e1;border-radius:14px">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;padding:22px 24px 14px;gap:16px;flex-wrap:wrap">' +
        '<div style="background:' + navy + ';color:#fff;padding:14px 36px;border-radius:10px;min-width:240px;text-align:center;box-shadow:0 4px 14px rgba(30,47,77,.18)">' +
          '<div style="font-size:30px;font-weight:800;letter-spacing:2px;line-height:1.1">فــــــــاتورة</div>' +
          (p.slogan ? '<div style="font-size:12px;color:#cbd5e1;margin-top:4px">' + esc(p.slogan) + '</div>' : '') +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:12px;margin-inline-start:auto">' +
          '<div style="text-align:end">' +
            '<div style="font-size:24px;font-weight:800;color:' + navy + '">' + esc(bn(o)) + '</div>' +
            (p.taxNo ? '<div style="font-size:11.5px;color:#64748b">الرقم الضريبي: ' + esc(p.taxNo) + '</div>' : '') +
          '</div>' +
          '<img src="' + esc(logo) + '" alt="" width="64" height="64" style="object-fit:cover;border-radius:14px;border:2px solid ' + navy + '">' +
        '</div>' +
      '</div>' +

      '<div style="display:flex;justify-content:space-between;align-items:flex-start;padding:8px 24px 18px;gap:20px;flex-wrap:wrap">' +
        '<div style="flex:1 1 240px">' +
          '<div style="font-weight:800;font-size:15px;color:' + navy + ';margin-bottom:6px">فـــاتورة إلى:</div>' +
          '<div style="padding:4px 0;border-bottom:1px dashed #cbd5e1;font-weight:700;font-size:15px">' + esc(o.customer_name) + '</div>' +
          (o.address ? '<div style="padding:4px 0;border-bottom:1px dashed #cbd5e1;color:#334155;font-size:13px">📍 ' + esc(o.address) + '</div>' : '') +
          (o.phone ? '<div dir="ltr" style="padding:4px 0;border-bottom:1px dashed #cbd5e1;color:#334155;font-size:13.5px;text-align:right;font-variant-numeric:tabular-nums">📞 ' + esc(o.phone) + '</div>' : '') +
        '</div>' +
        '<div style="text-align:end;min-width:190px;padding-top:4px">' +
          '<div style="font-size:20px;font-weight:800;color:' + navy + ';font-variant-numeric:tabular-nums">#' + o.order_no + '</div>' +
          '<div style="font-size:13.5px;color:#334155;margin-top:4px;font-weight:700">' + esc(o.order_date) + '</div>' +
          (o.channel ? '<div style="font-size:12px;color:#64748b;margin-top:2px">القناة: ' + esc(o.channel) + '</div>' : '') +
          '<div style="margin-top:8px">' + stamp + '</div>' +
        '</div>' +
      '</div>' +

      '<div style="padding:0 24px">' +
        '<table style="width:100%;border-collapse:collapse;border:1px solid #cbd5e1">' +
          '<thead><tr style="background:' + navy + ';color:#fff;font-size:13px">' +
            '<th style="width:46px;padding:10px 8px;text-align:center;border-left:1px solid rgba(255,255,255,.2)">NO</th>' +
            '<th style="padding:10px 12px;text-align:center;border-left:1px solid rgba(255,255,255,.2)">اسم الصنف</th>' +
            '<th style="width:110px;padding:10px 8px;text-align:center;border-left:1px solid rgba(255,255,255,.2)">سعر القطعة</th>' +
            '<th style="width:76px;padding:10px 8px;text-align:center;border-left:1px solid rgba(255,255,255,.2)">العدد</th>' +
            '<th style="width:125px;padding:10px 10px;text-align:center">المجموع (' + esc(cur) + ')</th>' +
          '</tr></thead><tbody>' +
          its.map((i, idx) =>
            '<tr style="border-bottom:1px solid #cbd5e1;background:' + (idx % 2 === 1 ? '#f8fafc' : '#fff') + '">' +
              '<td style="padding:9px 8px;text-align:center;border-left:1px solid #cbd5e1;font-weight:700;color:' + navy + '">' + (idx + 1) + '</td>' +
              '<td style="padding:9px 12px;text-align:center;border-left:1px solid #cbd5e1;font-weight:700">' + esc(i.name) + '</td>' +
              '<td style="padding:9px 8px;text-align:center;border-left:1px solid #cbd5e1;font-variant-numeric:tabular-nums">' + money(i.price) + '</td>' +
              '<td style="padding:9px 8px;text-align:center;border-left:1px solid #cbd5e1;font-weight:700;font-variant-numeric:tabular-nums">' + (+i.qty) + '</td>' +
              '<td style="padding:9px 10px;text-align:center;font-weight:800;font-variant-numeric:tabular-nums">' + money(i.line_total) + '</td>' +
            '</tr>'
          ).join('') +
        '</tbody></table>' +
      '</div>' +

      '<div style="display:flex;justify-content:space-between;align-items:stretch;padding:16px 24px;gap:18px;flex-wrap:wrap">' +
        '<div style="flex:1 1 250px;padding:10px 14px;background:#f8fafc;border-radius:10px;border:1px solid #e2e8f0">' +
          '<div style="font-weight:800;color:' + navy + ';font-size:13.5px;margin-bottom:4px">القــــــــواعد والتعــــــــليمات:</div>' +
          '<div style="font-size:12px;color:#334155;line-height:1.7;white-space:pre-line">' + esc(termsText) + '</div>' +
          (pays.length ? '<div style="margin-top:8px;padding-top:6px;border-top:1px dashed #cbd5e1;font-size:12px"><b>الدفعات المسجلة:</b> ' + pays.map(py => esc(py.method || 'نقداً') + ': ' + money(py.amount) + ' ' + esc(cur)).join(' | ') + '</div>' : '') +
        '</div>' +
        '<div style="width:280px;max-width:100%;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden">' +
          '<div style="display:flex;justify-content:space-between;padding:8px 14px;border-bottom:1px solid #cbd5e1;font-size:13px"><b>المجموع الفرعي (' + totQty + ' قطعة)</b><span style="font-variant-numeric:tabular-nums">' + money(o.subtotal) + ' ' + esc(cur) + '</span></div>' +
          (+o.delivery_fee ? '<div style="display:flex;justify-content:space-between;padding:8px 14px;border-bottom:1px solid #cbd5e1;font-size:13px"><b>رسوم التوصيل</b><span style="font-variant-numeric:tabular-nums">+' + money(o.delivery_fee) + ' ' + esc(cur) + '</span></div>' : '') +
          (+o.discount ? '<div style="display:flex;justify-content:space-between;padding:8px 14px;border-bottom:1px solid #cbd5e1;font-size:13px;color:#b42318"><b>الخصم</b><span style="font-variant-numeric:tabular-nums">-' + money(o.discount) + ' ' + esc(cur) + '</span></div>' : '') +
          '<div style="display:flex;justify-content:space-between;padding:10px 14px;background:' + navy + ';color:#fff;font-weight:800;font-size:15.5px"><span>المجمــــوع النهائي</span><span style="font-variant-numeric:tabular-nums">' + money(o.total) + ' ' + esc(cur) + '</span></div>' +
          '<div style="display:flex;justify-content:space-between;padding:7px 14px;background:#f8fafc;font-size:12.5px"><span>المدفوع: <b style="color:#15803d">' + money(o.paid) + '</b></span><span>المتبقي: <b style="color:' + (bal > 0 ? '#b42318' : '#15803d') + '">' + money(o.balance) + ' ' + esc(cur) + '</b></span></div>' +
        '</div>' +
      '</div>' +

      '<div style="text-align:center;font-size:18px;font-weight:800;color:' + navy + ';padding:8px 20px 14px;letter-spacing:1px">مــــــــع خــــــــالص الشــــــــكر</div>' +
      '<div style="background:' + navy + ';color:#fff;padding:10px 24px;display:flex;justify-content:space-around;align-items:center;flex-wrap:wrap;gap:10px;font-size:12.5px">' +
        (bphone(o) ? '<span dir="ltr">📞 ' + esc(bphone(o)) + '</span>' : '') +
        (baddr(o) ? '<span>📍 ' + esc(baddr(o)) + '</span>' : '') +
        '<span>' + esc(p.footer || 'شكراً لتعاملكم معنا 🌹') + '</span>' +
      '</div>' +
    '</div>';
  }

  // 2) القالب البرتقالي العصري (مطابق للنموذج الثاني: فاتورة مبيعات بالمنتصف + جدول برتقالي #f28b30 + صندوق إجمالي برتقالي + ملاحظات نقاط + شريط سفلي برتقالي)
  if (tpl === 'orange') {
    const org = '#f28b30', dark = '#2e2550';
    return '<div class="inv inv-tpl-orange" style="background:#fcfcfd;color:#1e293b;padding:0;overflow:hidden;border:1px solid #fed7aa;border-radius:16px;position:relative">' +
      '<div style="background:linear-gradient(90deg,' + dark + ' 0%,' + org + ' 100%);height:8px"></div>' +
      '<div style="padding:20px 24px 10px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">' +
        '<div style="display:flex;align-items:center;gap:10px">' +
          '<img src="' + esc(logo) + '" alt="" width="56" height="56" style="object-fit:cover;border-radius:14px;border:2px solid ' + org + '">' +
          '<div><div style="font-size:19px;font-weight:800;color:' + dark + '">' + esc(bn(o)) + '</div>' +
          (p.slogan ? '<div style="font-size:12px;color:' + org + ';font-weight:700">' + esc(p.slogan) + '</div>' : '') + '</div>' +
        '</div>' +
        '<div>' + stamp + '</div>' +
      '</div>' +
      '<div style="text-align:center;margin:4px 0 16px"><span style="font-size:30px;font-weight:800;color:' + dark + ';border-bottom:3px solid ' + org + ';padding-bottom:4px">فاتورة مبيعات</span></div>' +

      '<div style="display:flex;justify-content:space-between;padding:0 26px 16px;gap:16px;flex-wrap:wrap;font-size:14px">' +
        '<div style="flex:1 1 220px">' +
          '<div style="margin-bottom:6px"><b style="color:' + dark + '">فــــاتورة إلى:</b> &nbsp;<span>' + esc(o.customer_name) + '</span></div>' +
          (o.address ? '<div style="margin-bottom:4px"><b style="color:' + dark + '">العنــــوان:</b> &nbsp;<span style="color:#475467">' + esc(o.address) + '</span></div>' : '') +
          (o.phone ? '<div><b style="color:' + dark + '">الهــــاتف:</b> &nbsp;<span dir="ltr" style="color:#475467;font-variant-numeric:tabular-nums">' + esc(o.phone) + '</span></div>' : '') +
        '</div>' +
        '<div style="min-width:190px;text-align:end">' +
          '<div style="margin-bottom:6px"><b style="color:' + dark + '">رقم الفاتورة:</b> &nbsp;<span style="font-weight:800;font-variant-numeric:tabular-nums">#' + o.order_no + '</span></div>' +
          '<div><b style="color:' + dark + '">التــــاريخ:</b> &nbsp;<span style="font-variant-numeric:tabular-nums">' + esc(o.order_date) + '</span></div>' +
        '</div>' +
      '</div>' +

      '<div style="padding:0 24px">' +
        '<table style="width:100%;border-collapse:collapse">' +
          '<thead><tr style="background:' + org + ';color:#1e1b4b;font-size:13.5px;font-weight:800">' +
            '<th style="width:45px;padding:10px;text-align:center">م</th>' +
            '<th style="padding:10px 14px;text-align:center">الصنــــــــــــــــــــف</th>' +
            '<th style="width:85px;padding:10px;text-align:center">الكمية</th>' +
            '<th style="width:110px;padding:10px;text-align:center">السعر</th>' +
            '<th style="width:125px;padding:10px;text-align:center">الإجمالي (' + esc(cur) + ')</th>' +
          '</tr></thead><tbody>' +
          its.map((i, idx) =>
            '<tr style="border-bottom:1px solid #fed7aa">' +
              '<td style="padding:9px;text-align:center;font-weight:700">' + (idx + 1) + '</td>' +
              '<td style="padding:9px 14px;text-align:center;font-weight:700">' + esc(i.name) + '</td>' +
              '<td style="padding:9px;text-align:center;font-variant-numeric:tabular-nums">' + (+i.qty) + '</td>' +
              '<td style="padding:9px;text-align:center;font-variant-numeric:tabular-nums">' + money(i.price) + '</td>' +
              '<td style="padding:9px;text-align:center;font-weight:800;font-variant-numeric:tabular-nums">' + money(i.line_total) + '</td>' +
            '</tr>'
          ).join('') +
        '</tbody></table>' +
        '<div style="border-top:2px solid ' + org + ';margin-top:4px"></div>' +
      '</div>' +

      '<div style="display:flex;justify-content:space-between;align-items:flex-start;padding:16px 24px;gap:20px;flex-wrap:wrap">' +
        '<div style="width:250px;max-width:100%;margin-inline-end:auto">' +
          '<div style="display:flex;justify-content:space-between;padding:5px 10px;font-weight:700"><span>السعر الفرعي</span><span style="font-variant-numeric:tabular-nums">' + money(o.subtotal) + '</span></div>' +
          (+o.delivery_fee ? '<div style="display:flex;justify-content:space-between;padding:5px 10px;font-weight:700"><span>التوصيل</span><span style="font-variant-numeric:tabular-nums">+' + money(o.delivery_fee) + '</span></div>' : '') +
          (+o.discount ? '<div style="display:flex;justify-content:space-between;padding:5px 10px;font-weight:700;color:#b42318"><span>الخصم</span><span style="font-variant-numeric:tabular-nums">-' + money(o.discount) + '</span></div>' : '') +
          '<div style="display:flex;justify-content:space-between;padding:10px 14px;background:' + org + ';color:#1e1b4b;font-weight:800;font-size:16px;border-radius:6px;margin-top:4px"><span>الإجمــــالي</span><span style="font-variant-numeric:tabular-nums">' + money(o.total) + ' ' + esc(cur) + '</span></div>' +
          '<div style="display:flex;justify-content:space-between;padding:6px 10px;font-size:12.5px"><span>المدفوع: <b style="color:#15803d">' + money(o.paid) + '</b></span><span>المتبقي: <b style="color:' + (bal > 0 ? '#b42318' : '#15803d') + '">' + money(o.balance) + '</b></span></div>' +
        '</div>' +
        '<div style="flex:1 1 250px;text-align:right">' +
          '<div style="font-weight:800;color:' + dark + ';font-size:14.5px;margin-bottom:4px">ملاحظات:</div>' +
          '<div style="font-size:12.5px;color:#475467;line-height:1.75;white-space:pre-line">' + esc(termsText) + '</div>' +
          (bphone(o) || baddr(o) ? '<div style="margin-top:8px;font-size:12px;color:#64748b">' + [bphone(o) ? '📞 ' + esc(bphone(o)) : '', baddr(o) ? '📍 ' + esc(baddr(o)) : ''].filter(Boolean).join(' · ') + '</div>' : '') +
        '</div>' +
      '</div>' +

      '<div style="text-align:center;font-size:20px;font-weight:800;color:' + dark + ';padding:8px 0 16px">شكراً لكم...</div>' +
      '<div style="background:' + org + ';height:16px"></div>' +
    '</div>';
  }

  // 3) القالب الأصفر والأسود الهندسي (مطابق للنموذج الثالث: شريط هندسي أصفر وأسود + رؤوس سوداء منفصلة + عمود أرقام أسود + شريط أصفر للإجمالي + Amount Due)
  if (tpl === 'yellow') {
    const yel = '#facc15', blk = '#111827';
    return '<div class="inv inv-tpl-yellow" style="background:#fff;color:#111827;padding:0;overflow:hidden;border:1px solid #e5e7eb;border-radius:14px">' +
      '<div style="display:flex;height:18px"><div style="width:42%;background:' + blk + ';clip-path:polygon(0 0,100% 0,92% 100%,0 100%)"></div><div style="flex:1;background:' + yel + ';margin-right:-16px"></div></div>' +
      '<div style="background:#f9fafb;padding:22px 26px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;border-bottom:1px solid #e5e7eb">' +
        '<div>' +
          '<div style="font-size:32px;font-weight:800;color:#374151;line-height:1.1">فاتورة مبيعات</div>' +
          '<div style="font-size:13px;color:#6b7280;margin-top:4px">رقم الفاتورة: <b>#' + o.order_no + '</b> &nbsp;|&nbsp; التاريخ: <b>' + esc(o.order_date) + '</b></div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:12px">' +
          '<div style="text-align:end">' +
            '<div style="font-size:20px;font-weight:800;color:' + blk + '">' + esc(bn(o)) + '</div>' +
            (p.slogan ? '<div style="font-size:12px;color:#6b7280">' + esc(p.slogan) + '</div>' : '') +
          '</div>' +
          '<div style="background:' + yel + ';padding:6px;border-radius:14px;box-shadow:0 4px 10px rgba(0,0,0,.08)"><img src="' + esc(logo) + '" alt="" width="54" height="54" style="object-fit:cover;border-radius:10px;display:block"></div>' +
        '</div>' +
      '</div>' +

      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px 24px;padding:16px 26px;font-size:13.5px">' +
        '<div><b>اسم العميل :</b> &nbsp;' + esc(o.customer_name) + '</div>' +
        '<div><b>العنوان :</b> &nbsp;' + esc(o.address || '—') + '</div>' +
        '<div><b>رقم الهاتف :</b> &nbsp;<span dir="ltr" style="font-variant-numeric:tabular-nums">' + esc(o.phone || '—') + '</span></div>' +
        '<div><b>حالة الدفع :</b> &nbsp;' + stamp + '</div>' +
      '</div>' +

      '<div style="padding:0 24px">' +
        '<table style="width:100%;border-collapse:separate;border-spacing:4px 4px">' +
          '<thead><tr style="background:' + blk + ';color:#fff;font-size:13px">' +
            '<th style="width:52px;padding:10px 6px;text-align:center;background:' + blk + '">الرقم</th>' +
            '<th style="padding:10px 12px;text-align:right;background:' + blk + '">أسم المنتج</th>' +
            '<th style="width:105px;padding:10px 8px;text-align:center;background:' + blk + '">السعر</th>' +
            '<th style="width:78px;padding:10px 8px;text-align:center;background:' + blk + '">الكمية</th>' +
            '<th style="width:120px;padding:10px 8px;text-align:center;background:' + blk + '">إجمالي</th>' +
          '</tr></thead><tbody>' +
          its.map((i, idx) =>
            '<tr>' +
              '<td style="padding:9px 6px;text-align:center;background:' + blk + ';color:#fff;font-weight:800">' + (idx + 1) + '</td>' +
              '<td style="padding:9px 12px;background:' + (idx % 2 === 0 ? '#f3f4f6' : '#fff') + ';font-weight:700">' + esc(i.name) + '</td>' +
              '<td style="padding:9px 8px;text-align:center;background:' + (idx % 2 === 0 ? '#f3f4f6' : '#fff') + ';font-variant-numeric:tabular-nums">' + money(i.price) + '</td>' +
              '<td style="padding:9px 8px;text-align:center;background:' + (idx % 2 === 0 ? '#f3f4f6' : '#fff') + ';font-weight:700;font-variant-numeric:tabular-nums">' + (+i.qty) + '</td>' +
              '<td style="padding:9px 8px;text-align:center;background:' + (idx % 2 === 0 ? '#f3f4f6' : '#fff') + ';font-weight:800;font-variant-numeric:tabular-nums">' + money(i.line_total) + '</td>' +
            '</tr>'
          ).join('') +
        '</tbody></table>' +
      '</div>' +

      '<div style="display:flex;justify-content:space-between;align-items:flex-start;padding:18px 26px;gap:24px;flex-wrap:wrap">' +
        '<div style="flex:1 1 250px">' +
          '<div style="font-weight:800;font-size:14px;margin-bottom:6px">الاستبدال و الاسترجاع :</div>' +
          '<div style="font-size:12.5px;color:#4b5563;line-height:1.7;white-space:pre-line">' + esc(termsText) + '</div>' +
          '<div style="margin-top:20px;display:inline-block;text-align:center;min-width:160px">' +
            '<div style="font-weight:800;font-size:14.5px;margin-bottom:14px">توقيع البائع / الختم</div>' +
            '<div style="border-bottom:2px solid ' + blk + ';width:160px"></div>' +
            '<div style="font-size:11.5px;color:#6b7280;margin-top:4px">' + esc(bn(o)) + (bphone(o) ? ' · ' + esc(bphone(o)) : '') + '</div>' +
          '</div>' +
        '</div>' +

        '<div style="width:270px;max-width:100%">' +
          '<div style="display:flex;justify-content:space-between;padding:5px 8px;font-weight:700"><span>الإجمالي الفرعي</span><span style="font-variant-numeric:tabular-nums">' + money(o.subtotal) + ' ' + esc(cur) + '</span></div>' +
          (+o.delivery_fee ? '<div style="display:flex;justify-content:space-between;padding:5px 8px;font-weight:700"><span>رسوم التوصيل</span><span style="font-variant-numeric:tabular-nums">+' + money(o.delivery_fee) + ' ' + esc(cur) + '</span></div>' : '') +
          (+o.discount ? '<div style="display:flex;justify-content:space-between;padding:5px 8px;font-weight:700;color:#b42318"><span>الخصم</span><span style="font-variant-numeric:tabular-nums">-' + money(o.discount) + ' ' + esc(cur) + '</span></div>' : '') +
          '<div style="display:flex;justify-content:space-between;padding:10px 14px;background:' + yel + ';color:' + blk + ';font-weight:800;font-size:16px;margin:8px 0"><span>الإجمالي النهائي</span><span style="font-variant-numeric:tabular-nums">' + money(o.total) + ' ' + esc(cur) + '</span></div>' +
          '<div style="margin-top:10px;text-align:left" dir="ltr">' +
            '<div style="font-size:13.5px;color:#4b5563">Amount Due (المتبقي) :</div>' +
            '<div style="font-size:26px;font-weight:900;color:' + blk + ';font-variant-numeric:tabular-nums">' + money(o.balance) + ' <span style="font-size:15px">' + esc(cur) + '</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex;height:18px;margin-top:6px"><div style="flex:1;background:' + yel + '"></div><div style="width:42%;background:' + blk + ';clip-path:polygon(8% 0,100% 0,100% 100%,0 100%);margin-right:-16px"></div></div>' +
    '</div>';
  }

  // 4) القالب الملكي الذهبي الفاخر (royal)
  return '<div class="inv inv-tpl-royal" style="--inv-acc:' + esc(accent) + '">' +
    '<div class="inv-ribbon" style="background:linear-gradient(90deg, #0b1426 0%, ' + esc(accent) + ' 100%);height:6px;border-radius:12px 12px 0 0;margin:-22px -22px 18px -22px"></div>' +
    '<div class="inv-h" style="border-bottom:2px solid ' + esc(accent) + ';padding-bottom:16px;margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">' +
      '<div style="display:flex;align-items:center;gap:14px">' +
        '<img src="' + esc(logo) + '" alt="" width="68" height="68" style="object-fit:cover;border-radius:16px;border:2px solid ' + esc(accent) + ';box-shadow:0 4px 12px rgba(0,0,0,.08)">' +
        '<div>' +
          '<h2 style="margin:0;font-size:23px;color:#0b1426;letter-spacing:-.3px">' + esc(bn(o)) + '</h2>' +
          (p.slogan ? '<div style="font-weight:700;color:' + esc(accent) + ';font-size:13px;margin-top:2px">' + esc(p.slogan) + '</div>' : '') +
          '<div class="m" style="margin-top:4px;font-size:12.5px;color:#475467">' +
            [bphone(o) ? '📞 <span dir="ltr">' + esc(bphone(o)) + '</span>' : '', baddr(o) ? '📍 ' + esc(baddr(o)) : '', p.taxNo ? '🏛 الرقم الضريبي/التجاري: ' + esc(p.taxNo) : ''].filter(Boolean).join(' &nbsp;·&nbsp; ') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="inv-no" style="background:#f8fafc;border:1px solid #e2e8f0;border-right:4px solid ' + esc(accent) + ';padding:10px 16px;border-radius:12px;text-align:start;min-width:210px">' +
        '<div style="font-size:11.5px;color:#64748b;font-weight:700">فاتورة مبيعات رسمية</div>' +
        '<b style="font-size:20px;color:#0b1426;font-variant-numeric:tabular-nums">#' + o.order_no + '</b>' +
        '<div class="m" style="font-size:12px;margin-top:2px">📅 التاريخ: <b>' + esc(o.order_date) + '</b></div>' +
        '<div style="margin-top:6px">' + stamp + '</div>' +
      '</div>' +
    '</div>' +

    '<div class="inv-c" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-bottom:16px;padding:12px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px">' +
      '<div><span style="font-size:11.5px;color:#64748b;display:block">👤 بيانات العميل</span><b style="font-size:14.5px;color:#0f172a">' + esc(o.customer_name) + '</b></div>' +
      (o.phone ? '<div><span style="font-size:11.5px;color:#64748b;display:block">📞 رقم الهاتف</span><b dir="ltr" style="font-size:14px;color:#0f172a;font-variant-numeric:tabular-nums">' + esc(o.phone) + '</b></div>' : '') +
      (o.address ? '<div><span style="font-size:11.5px;color:#64748b;display:block">📍 عنوان التوصيل</span><b style="font-size:13.5px;color:#0f172a">' + esc(o.address) + '</b></div>' : '') +
      '<div><span style="font-size:11.5px;color:#64748b;display:block">📦 حالة الطلب / القناة</span><b style="font-size:13px;color:#0f172a">' + esc(OST[o.status] || o.status) + (o.channel ? ' · ' + esc(o.channel) : '') + '</b></div>' +
    '</div>' +

    '<table class="inv-t" style="width:100%;border-collapse:separate;border-spacing:0;margin-bottom:16px;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">' +
      '<thead><tr style="background:#0b1426;color:#fff">' +
        '<th style="width:42px;padding:10px;text-align:center;color:#f6e3a8">#</th>' +
        '<th style="padding:10px 12px;text-align:start">الصنف / البيان</th>' +
        '<th style="width:85px;padding:10px;text-align:center">الكمية</th>' +
        '<th style="width:120px;padding:10px;text-align:center">سعر الوحدة</th>' +
        '<th style="width:135px;padding:10px 12px;text-align:end">الإجمالي (' + esc(cur) + ')</th>' +
      '</tr></thead><tbody>' +
      its.map((i, idx) =>
        '<tr style="background:' + (idx % 2 === 1 ? '#f8fafc' : '#fff') + '">' +
          '<td style="padding:9px 10px;text-align:center;border-top:1px solid #e2e8f0;color:#64748b;font-weight:700">' + (idx + 1) + '</td>' +
          '<td style="padding:9px 12px;border-top:1px solid #e2e8f0"><b>' + esc(i.name) + '</b></td>' +
          '<td style="padding:9px 10px;text-align:center;border-top:1px solid #e2e8f0;font-weight:700;font-variant-numeric:tabular-nums">' + (+i.qty) + '</td>' +
          '<td style="padding:9px 10px;text-align:center;border-top:1px solid #e2e8f0;font-variant-numeric:tabular-nums">' + money(i.price) + '</td>' +
          '<td style="padding:9px 12px;text-align:end;border-top:1px solid #e2e8f0;font-weight:700;font-variant-numeric:tabular-nums">' + money(i.line_total) + '</td>' +
        '</tr>'
      ).join('') +
      '<tr style="background:#f1f5f9;font-size:12.5px;color:#475467">' +
        '<td colspan="2" style="padding:8px 12px;border-top:1px solid #cbd5e1"><b>إجمالي عدد الأصناف:</b> ' + its.length + ' صنف</td>' +
        '<td style="padding:8px 10px;text-align:center;border-top:1px solid #cbd5e1"><b>' + totQty + ' قطعة</b></td>' +
        '<td colspan="2" style="padding:8px 12px;text-align:end;border-top:1px solid #cbd5e1">المجموع الفرعي: <b>' + money(o.subtotal) + ' ' + esc(cur) + '</b></td>' +
      '</tr>' +
    '</tbody></table>' +

    '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:18px;flex-wrap:wrap">' +
      '<div style="flex:1 1 250px">' +
        (pays.length ? '<div style="padding:10px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:10px;font-size:12.5px"><b style="display:block;margin-bottom:4px;color:#0f172a">💳 سجل الدفعات المسجّلة:</b>' + pays.map(py => '<div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px dashed #e2e8f0"><span>✓ ' + esc(py.method || 'نقداً') + ' (' + esc(py.paid_on) + ')</span><b style="color:#15803d">' + money(py.amount) + ' ' + esc(cur) + '</b></div>').join('') + '</div>' : '') +
        '<div style="padding:10px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;color:#475467;font-size:12px;line-height:1.7">' +
          '<div style="font-weight:700;color:#0f172a;margin-bottom:2px">🛡️ القواعد والتعليمات</div>' +
          '<div style="white-space:pre-line">' + esc(termsText) + '</div>' +
        '</div>' +
      '</div>' +

      '<div class="inv-s" style="width:320px;max-width:100%;background:#f8fafc;padding:12px 16px;border-radius:12px;border:1px solid #cbd5e1;margin-inline-start:auto">' +
        '<div style="display:flex;justify-content:space-between;padding:4px 0"><span>المجموع الفرعي</span><b style="font-variant-numeric:tabular-nums">' + money(o.subtotal) + ' ' + esc(cur) + '</b></div>' +
        (+o.delivery_fee ? '<div style="display:flex;justify-content:space-between;padding:4px 0"><span>رسوم التوصيل</span><b style="font-variant-numeric:tabular-nums">+' + money(o.delivery_fee) + ' ' + esc(cur) + '</b></div>' : '') +
        (+o.discount ? '<div style="display:flex;justify-content:space-between;padding:4px 0;color:#b42318"><span>الخصم الممنوح</span><b style="font-variant-numeric:tabular-nums">-' + money(o.discount) + ' ' + esc(cur) + '</b></div>' : '') +
        '<div class="tt" style="display:flex;justify-content:space-between;padding:8px 10px;margin:6px -6px;background:#0b1426;color:#fff;border-radius:8px;font-weight:700;font-size:15.5px"><span>الإجمالي النهائي</span><b style="color:#f6e3a8;font-variant-numeric:tabular-nums">' + money(o.total) + ' ' + esc(cur) + '</b></div>' +
        '<div style="display:flex;justify-content:space-between;padding:4px 0"><span>المبلغ المدفوع</span><b style="color:#15803d;font-variant-numeric:tabular-nums">' + money(o.paid) + ' ' + esc(cur) + '</b></div>' +
        '<div style="display:flex;justify-content:space-between;padding:6px 0 2px;border-top:1px dashed #cbd5e1;font-weight:700;font-size:15px"><span>المتبقي للتحصيل</span><b style="color:' + (bal > 0 ? '#b42318' : '#15803d') + ';font-variant-numeric:tabular-nums">' + money(o.balance) + ' ' + esc(cur) + '</b></div>' +
      '</div>' +
    '</div>' +

    '<p class="inv-f" style="text-align:center;color:#475467;font-weight:700;margin:18px 0 0;padding-top:12px;border-top:1px solid #e2e8f0;font-size:13.5px">' + esc(p.footer || 'شكراً لتعاملكم معنا 🌹') + '</p>' +
  '</div>';
}
// صفحة مستقلة تماماً للطباعة (لا تتأثر بتنسيقات التطبيق) — تعمل مع «حفظ كـ PDF» في المتصفح
function invoiceDoc(o, toolbar, tplOpt) {
  const O = location.origin, F = (f, w, r) => "@font-face{font-family:'IBM Plex Sans Arabic';font-weight:" + w + ";src:url(" + O + "/fonts/ibm-plex-sans-arabic-" + f + "-" + w + "-normal.woff2) format('woff2');unicode-range:" + r + "}";
  const AR = 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC';
  const LA = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212,U+FEFF,U+FFFD';
  const css = F('arabic', 400, AR) + F('arabic', 700, AR) + F('latin', 400, LA) + F('latin', 700, LA) +
    "@page{size:A4;margin:10mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;background:#fff}body{font-family:'IBM Plex Sans Arabic',Tahoma,Arial,sans-serif;color:#0f172a;font-size:13.5px;line-height:1.65;padding:14px;direction:rtl}" +
    ".inv{max-width:800px;margin:0 auto;border:1px solid #cbd5e1;border-radius:14px;padding:22px;background:#fff;box-shadow:0 6px 24px rgba(15,23,42,.06)}.inv-tpl-navy,.inv-tpl-orange,.inv-tpl-yellow{padding:0}.m{color:#475467;font-size:12.5px}" +
    ".inv-stamp{display:inline-block;padding:3px 10px;border-radius:99px;font-size:11.5px;font-weight:700}.inv-stamp.ok{background:#dcfce7;color:#15803d}.inv-stamp.part{background:#fef3c7;color:#b45309}.inv-stamp.due{background:#fee2e2;color:#b91c1c}" +
    ".tb{position:sticky;top:0;background:rgba(255,255,255,.95);backdrop-filter:blur(6px);padding:10px 0 14px;text-align:center;border-bottom:1px solid #e2e8f0;margin-bottom:14px;z-index:9}.tb button{font:inherit;font-weight:700;padding:10px 22px;border-radius:10px;border:0;background:#0b1426;color:#f6e3a8;cursor:pointer;margin:0 4px}@media print{.tb{display:none}.inv{border:1px solid #cbd5e1;box-shadow:none}}";
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فاتورة #' + o.order_no + ' - ' + esc(bn(o)) + '</title><style>' + css + '</style></head><body>' +
    (toolbar ? '<div class="tb"><button onclick="window.print()">🖨 طباعة / حفظ PDF</button><button onclick="window.close()" style="background:#e2e8f0;color:#0f172a">إغلاق</button></div>' : '') + invoiceInner(o, tplOpt) + '</body></html>';
}
function printInvoice(o, tplOpt) {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const w = f.contentWindow, d = w.document;
  d.open(); d.write(invoiceDoc(o, false, tplOpt)); d.close();
  const ready = Promise.all([(d.fonts && d.fonts.ready) || Promise.resolve()].concat([...d.images].map(im => im.complete ? 1 : new Promise(r => { im.onload = im.onerror = r; }))));
  Promise.race([ready, new Promise(r => setTimeout(r, 2500))]).then(() => setTimeout(() => {
    try { w.focus(); w.print(); } catch (e) { f.remove(); return openInvoice(o, tplOpt); }
    setTimeout(() => f.remove(), 120000);
  }, 200));
}
function openInvoice(o, tplOpt) {   // بديل: صفحة فاتورة في نافذة جديدة فيها زر الطباعة
  const w = window.open('', '_blank');
  if (!w) return alert('اسمح بالنوافذ المنبثقة لهذا الموقع ثم أعد المحاولة');
  w.document.open(); w.document.write(invoiceDoc(o, true, tplOpt)); w.document.close();
}
function invoiceDialog(o) {
  let activeTpl = currentInvoiceTemplate(o);
  let prebuiltPdf = null;
  const renderDlg = () => {
    prebuiltPdf = null;
    const tplBar = '<div class="no-print" style="margin-bottom:12px;padding:10px 12px;background:var(--col);border:1px solid var(--line);border-radius:12px">' +
      '<div class="bar" style="margin-bottom:6px;gap:8px"><b style="font-size:13px">🎨 اختر تصميم وتنسيق الفاتورة (٤ قوالب احترافية):</b><span class="m" style="font-size:11.5px">يُحفظ اختيارك تلقائياً للمتجر</span></div>' +
      '<div class="row s" style="gap:6px;flex-wrap:wrap">' +
        Object.values(INV_TEMPLATES).map(t =>
          '<button type="button" class="s' + (activeTpl === t.id ? ' p' : '') + '" data-inv-tpl="' + t.id + '" style="font-size:12px;padding:6px 12px;border-radius:8px">' + t.label + '</button>'
        ).join('') +
      '</div>' +
    '</div>';

    dlg.innerHTML = tplBar +
      '<div id="iv_preview_wrap" style="overflow-x:auto">' + invoiceInner(o, activeTpl) + '</div>' +
      '<div class="row dact no-print" style="flex-wrap:wrap;gap:6px">' +
        '<button class="p s" id="iv_pdf_wa" style="background:#15803d;border-color:#15803d;color:#fff">📄 إرسال فاتورة PDF مباشرة</button>' +
        '<button class="p s" id="iv_w" style="background:#0d9488;border-color:#0d9488;color:#fff">💬 إرسال فاتورة نصية (واتساب)</button>' +
        '<button class="s" id="iv_pdf_dl">⬇️ تنزيل PDF</button>' +
        '<button class="s" id="iv_p">🖨 طباعة / حفظ PDF</button>' +
        '<button class="s" id="iv_o">↗ فتح في نافذة</button>' +
        '<button class="s" id="iv_cp">📋 نسخ النص</button>' +
        '<button class="s" id="iv_x">إغلاق</button>' +
      '</div>';

    dlg.querySelectorAll('[data-inv-tpl]').forEach(btn => {
      btn.onclick = async () => {
        activeTpl = btn.dataset.invTpl;
        try { localStorage.setItem('inv_tpl_v1', activeTpl); } catch (e) {}
        if (typeof saveCompanyProfile === 'function') {
          const coName = orderCompany(o) || activeCompanyFilter() || 'متجرك';
          saveCompanyProfile(coName, { invoiceTemplate: activeTpl }).catch(() => {});
        }
        renderDlg();
      };
    });
    $('iv_x').onclick = () => dlg.close();
    $('iv_pdf_wa').onclick = () => sendOrderInvoicePdf(o, $('iv_pdf_wa'), activeTpl, { prebuiltFile: prebuiltPdf });
    $('iv_pdf_dl').onclick = () => sendOrderInvoicePdf(o, $('iv_pdf_dl'), activeTpl, { prebuiltFile: prebuiltPdf, mode: 'download_wa' });
    $('iv_p').onclick = () => printInvoice(o, activeTpl);
    $('iv_o').onclick = () => openInvoice(o, activeTpl);
    $('iv_cp').onclick = async () => { try { await navigator.clipboard.writeText(invoiceText(o)); $('iv_cp').textContent = 'تم النسخ ✓'; if (typeof toast === 'function') toast('تم نسخ نص الفاتورة ✓'); } catch (e) { alert('تعذّر النسخ'); } };
    $('iv_w').onclick = () => {
      const txt = invoiceText(o);
      const u = typeof waTextUrl === 'function' ? waTextUrl(o.phone, txt) : ('https://wa.me/' + (o.phone ? waPhone(o.phone) : '') + '?text=' + encodeURIComponent(txt));
      if (typeof safeOpenExternal === 'function') safeOpenExternal(u);
      else window.open(u, '_blank');
    };
    if (typeof buildInvoicePdfFile === 'function') {
      buildInvoicePdfFile(buildOrderPdfData(o, activeTpl)).then(f => { prebuiltPdf = f; }).catch(() => {});
    }
  };
  renderDlg();
  dlg.showModal();
}
/* ---------- نافذة الطلب (إنشاء / تعديل) ---------- */
function orderDialog(o) {
  if (o && S.me && S.me.role !== 'admin' && typeof canMemberViewOtherOrders === 'function' && !canMemberViewOtherOrders(S.me)) {
    if (!same(o.created_by, S.me.email) && !same(o.rep_email, S.me.email)) {
      alert('ليس لديك صلاحية لعرض هذا الطلب (مسموح لك بعرض ومتابعة طلباتك الخاصة فقط).');
      return;
    }
  }
  const edit = !!o, x = o || {}, cc = canCost(o);
  const cos = typeof companiesList === 'function' ? companiesList() : ['متجرك'];
  const initCo = edit ? orderCompany(o) : (activeCompanyFilter() || 'متجرك');
  const cur = getCompanyProfile(initCo).currency || BRAND.currency || 'ر.ي';
  let selCat = edit ? orderCatOf(o) : 'normal';
  const blank = () => ({ id: crypto.randomUUID(), name: '', supplier: '', qty: 1, price: '', cost: '', costTouched: false, hadCost: false, img: '', blob: null, url: '', rmImg: false });
  let items = edit ? oItems(o.id).map(i => {
    const cRaw = S.ocost && Object.prototype.hasOwnProperty.call(S.ocost, i.id) ? +S.ocost[i.id] : null;
    const hasC = cc && cRaw !== null && cRaw > 0;
    return { id: i.id, name: i.name, supplier: i.supplier || '', qty: +i.qty, price: +i.price, cost: hasC ? cRaw : '', costTouched: false, hadCost: hasC, img: i.image_path || '', blob: null, url: '', rmImg: false };
  }) : [blank()];
  const origIds = items.map(i => i.id), origImgs = items.map(i => i.img).filter(Boolean);
  let urls = {};
  const names = [...new Set((S.orders || []).map(r => r.customer_name))].slice(0, 80), pnames = [...new Set((S.oitems || []).map(i => i.name))].slice(0, 120), sups = [...new Set((S.oitems || []).map(i => i.supplier).filter(Boolean))].slice(0, 80);
  const lastOf = n => { const L = (S.oitems || []).filter(i => i.name === n); return L.length ? L[L.length - 1] : null; };
  const cleanNotesVal = stripOrderMetaNotes(x.notes);
  const coSelectHtml = isSuperAdmin() ? (
    '<label>🏢 المتجر / الشركة<select id="o_co">' + cos.map(c => '<option value="' + esc(c) + '"' + (same(initCo, c) ? ' selected' : '') + '>🏢 ' + esc(getCompanyProfile(c).displayName || c) + '</option>').join('') + '</select></label>'
  ) : '<input type="hidden" id="o_co" value="' + esc(initCo) + '">';

  const catBtnsHtml = '<div style="margin:6px 0 10px;padding:10px 12px;background:var(--col);border:1px solid var(--line);border-radius:12px">' +
    '<div class="bar" style="margin-bottom:6px"><b style="font-size:13px">⚡ تصنيف الطلب (مستعجل / أولوية التجهيز):</b><span class="m" style="font-size:11.5px">يظهر للمندوب وفي الفاتورة ويتصدر القائمة</span></div>' +
    '<div class="row s" id="o_cat_btns" style="gap:6px;flex-wrap:wrap">' +
      Object.entries(OCATS).map(([k, v]) =>
        '<button type="button" class="s' + (selCat === k ? ' p' : '') + '" data-ocat-pick="' + k + '" style="font-size:12.5px;padding:6px 11px;border-radius:8px;' + (selCat === k && k === 'urgent' ? 'background:var(--late);border-color:var(--late);color:#fff' : '') + '">' + v.badge + '</button>'
      ).join('') +
    '</div>' +
  '</div>';

  dlg.innerHTML = '<h2>' + (edit ? 'طلب #' + o.order_no : '🛒 طلب جديد') + '</h2><div id="o_info" class="m"></div>' +
    (isSuperAdmin() ? '<div class="row" style="margin-bottom:8px">' + coSelectHtml + '</div>' : coSelectHtml) +
    catBtnsHtml +
    '<div class="row"><label>اسم العميل<input id="o_nm" list="o_names" value="' + esc(x.customer_name || '') + '"></label><label>رقم الهاتف<input id="o_ph" dir="ltr" inputmode="tel" value="' + esc(x.phone || '') + '"></label></div>' +
    '<datalist id="o_names">' + names.map(n => '<option value="' + esc(n) + '">').join('') + '</datalist><datalist id="o_pn">' + pnames.map(n => '<option value="' + esc(n) + '">').join('') + '</datalist><datalist id="o_sup">' + sups.map(n => '<option value="' + esc(n) + '">').join('') + '</datalist>' +
    '<label style="margin-top:8px">العنوان<input id="o_ad" value="' + esc(x.address || '') + '"></label>' +
    '<div class="row" style="margin-top:8px"><label>قناة الطلب<select id="o_ch"><option value="">—</option>' + OCH.map(c => '<option' + (x.channel === c ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></label><label>تاريخ الطلب<input id="o_dt" type="date" value="' + esc(x.order_date || today()) + '"></label></div>' +
    '<h3 class="oh">📋 الأصناف</h3><div id="o_items"></div><button class="s" id="o_addi" type="button">＋ إضافة صنف</button>' +
    '<div class="row" style="margin-top:10px"><label>رسوم التوصيل<input id="o_fee" type="number" min="0" step="any" value="' + (+x.delivery_fee || '') + '"></label><label>خصم<input id="o_dc" type="number" min="0" step="any" value="' + (+x.discount || '') + '"></label></div>' +
    '<div class="otot" id="o_tot"></div>' +
    '<div class="row" style="margin-top:10px"><label>المندوب<select id="o_rep"><option value="">بدون مندوب</option>' + (S.reps || []).map(r => '<option value="' + esc(r.email) + '"' + (same(x.rep_email, r.email) ? ' selected' : '') + '>🛵 ' + esc(r.name) + '</option>').join('') + '</select></label><label>الحالة<select id="o_st">' + Object.entries(OST).map(([k, v]) => '<option value="' + k + '"' + ((x.status || 'new') === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label></div>' +
    '<label id="o_rsw" style="margin-top:8px;display:none">سبب الإلغاء (إجباري)<input id="o_rs" value="' + esc(x.cancel_reason || '') + '"></label>' +
    '<label style="margin-top:8px">ملاحظات (تصل للمندوب)<textarea id="o_nt" rows="2">' + esc(cleanNotesVal) + '</textarea></label>' +
    (edit ? '<div id="o_pays" class="obox"></div><div id="o_ev" class="obox m"></div>' : '') +
    '<div class="row dact" style="flex-wrap:wrap"><button class="p" id="o_sv">حفظ</button>' + (edit ? '<button class="s" id="o_pdf_btn" style="background:#15803d;color:#fff;border-color:#15803d">📤 إرسال الفاتورة (نص / PDF)</button><button class="s" id="o_iv">🧾 فاتورة</button>' : '') + (edit && isAdmin() ? '<button class="dng s" id="o_dl">حذف</button>' : '') + '<button class="s" id="o_cx">إلغاء</button></div>';

  dlg.querySelectorAll('[data-ocat-pick]').forEach(b => {
    b.onclick = () => {
      selCat = b.dataset.ocatPick;
      dlg._dirty = true;
      dlg.querySelectorAll('[data-ocat-pick]').forEach(btn => {
        const k = btn.dataset.ocatPick;
        const active = k === selCat;
        btn.classList.toggle('p', active);
        btn.style.background = (active && k === 'urgent') ? 'var(--late)' : '';
        btn.style.borderColor = (active && k === 'urgent') ? 'var(--late)' : '';
        btn.style.color = (active && k === 'urgent') ? '#fff' : '';
      });
    };
  });

  const calc = () => {
    const selCo = ($('o_co') && $('o_co').value) || initCo;
    const cCurr = getCompanyProfile(selCo).currency || cur;
    const sub = items.reduce((a, i) => a + (+i.qty || 0) * (+i.price || 0), 0), fee = +$('o_fee').value || 0, dc = +$('o_dc').value || 0, tot = sub + fee - dc;
    const paid = edit ? oPays(o.id).reduce((a, p) => a + +p.amount, 0) : 0, cost = cc ? items.reduce((a, i) => a + (+i.qty || 0) * (+i.cost || 0), 0) : 0;
    $('o_tot').innerHTML = '<div><span>المجموع</span><b>' + money(sub) + '</b></div><div class="tt"><span>الإجمالي</span><b>' + money(tot) + ' ' + esc(cCurr) + '</b></div>' + (edit ? '<div><span>المدفوع</span><b>' + money(paid) + '</b></div><div class="tt"><span>المتبقي</span><b>' + money(tot - paid) + '</b></div>' : '') +
      (cc ? '<div class="prof"><span>تكلفة الشراء</span><b>' + money(cost) + '</b></div><div class="prof"><span>ربح البضاعة</span><b>' + money(sub - dc - cost) + '</b></div>' : '');
  };
  if ($('o_co') && $('o_co').tagName === 'SELECT') $('o_co').onchange = calc;
  const drawItems = () => {
    $('o_items').innerHTML = items.map((it, k) => {
      const src = it.url || (it.img && !it.rmImg ? urls[it.img] : '');
      return '<div class="irow2"><div class="ir-top"><input class="in" data-k="' + k + '" list="o_pn" placeholder="اسم الصنف" value="' + esc(it.name) + '"><button class="s" type="button" data-rm="' + k + '" aria-label="حذف الصنف">✕</button></div>' +
        '<div class="ir-grid"><input class="isup" data-k="' + k + '" list="o_sup" placeholder="🏪 التاجر (من أين يُشترى)" value="' + esc(it.supplier) + '"><input class="iq" data-k="' + k + '" type="number" min="0" step="any" value="' + (it.qty === '' ? '' : it.qty) + '" aria-label="الكمية" placeholder="الكمية"><input class="ip" data-k="' + k + '" type="number" min="0" step="any" placeholder="سعر البيع" value="' + (it.price === '' ? '' : it.price) + '" aria-label="سعر البيع">' +
        (cc ? '<input class="ic" data-k="' + k + '" type="number" min="0" step="any" placeholder="سعر الشراء" value="' + (it.cost === '' ? '' : it.cost) + '" aria-label="سعر الشراء">' : '') + '</div>' +
        '<div class="ir-img">' + (src ? '<img class="thumb" src="' + esc(src) + '" alt="صورة الصنف" data-big="' + k + '">' : '') + '<label class="imgbtn">📷 ' + (src ? 'تغيير الصورة' : 'صورة توضيحية للمندوب') + '<input class="ifile" data-k="' + k + '" type="file" accept="image/*" hidden></label>' + (src ? '<button class="s" type="button" data-rmi="' + k + '">حذف الصورة</button>' : '') + '</div></div>';
    }).join('');
    const E = q => $('o_items').querySelectorAll(q);
    E('.in').forEach(e => { e.oninput = () => { items[e.dataset.k].name = e.value; }; e.onchange = () => { const it = items[e.dataset.k], l = lastOf(e.value); if (l) { let ch = false; if (it.price === '') { it.price = +l.price; ch = true; } if (!it.supplier && l.supplier) { it.supplier = l.supplier; ch = true; } if (cc && it.cost === '' && costOf(l.id)) { it.cost = costOf(l.id); it.costTouched = true; ch = true; } if (ch) { drawItems(); calc(); } } }; });
    E('.isup').forEach(e => e.oninput = () => { items[e.dataset.k].supplier = e.value; });
    E('.iq').forEach(e => e.oninput = () => { items[e.dataset.k].qty = e.value; calc(); });
    E('.ip').forEach(e => e.oninput = () => { items[e.dataset.k].price = e.value; calc(); });
    E('.ic').forEach(e => {
      const syncC = () => {
        const it = items[e.dataset.k];
        if (!it) return;
        it.cost = e.value;
        it.costTouched = true;
        calc();
      };
      e.oninput = syncC;
      e.onchange = syncC;
    });
    E('[data-rm]').forEach(b => b.onclick = () => { items.splice(+b.dataset.rm, 1); if (!items.length) items.push(blank()); drawItems(); calc(); });
    E('[data-rmi]').forEach(b => b.onclick = () => { const it = items[b.dataset.rmi]; it.blob = null; it.url = ''; if (it.img) it.rmImg = true; drawItems(); });
    E('[data-big]').forEach(im => im.onclick = () => window.open(im.src, '_blank'));
    E('.ifile').forEach(f => f.onchange = async () => {
      const file = f.files && f.files[0]; if (!file) return;
      try { const b = await compressImage(file), it = items[f.dataset.k]; it.blob = b; it.url = URL.createObjectURL(b); it.rmImg = false; drawItems(); } catch (e) { alert(e.message); }
    });
  };
  const syncSt = () => { $('o_rsw').style.display = $('o_st').value === 'cancelled' ? '' : 'none'; };
  drawItems(); calc(); syncSt();
  if (origImgs.length) imgSign(origImgs).then(m => { urls = m; if ($('o_items')) drawItems(); });
  if (edit && cc && navigator.onLine && typeof apiPost === 'function') {
    apiPost('/api/rep-admin', JSON.stringify({ action: 'get_item_costs' })).then(r => r.ok ? r.json() : null).then(j => {
      if (!j || !j.ok || !j.costs || !dlg.open || !$('o_items')) return;
      let changed = false;
      Object.keys(j.costs).forEach(k => { if (!S.ocost) S.ocost = {}; S.ocost[k] = +j.costs[k] || 0; });
      items.forEach(it => {
        const dbVal = +j.costs[it.id];
        if (!it.costTouched && it.cost === '' && dbVal > 0) {
          it.cost = dbVal;
          it.hadCost = true;
          changed = true;
        }
      });
      if (changed) { drawItems(); calc(); }
    }).catch(() => {});
  }
  $('o_addi').onclick = () => { items.push(blank()); drawItems(); calc(); const r = $('o_items').querySelectorAll('.in'); r[r.length - 1].focus(); };
  $('o_fee').oninput = $('o_dc').oninput = calc;
  $('o_st').onchange = syncSt;
  $('o_rep').onchange = () => { if ($('o_rep').value && $('o_st').value === 'new') $('o_st').value = 'preparing'; };
  const autoFillCustomer = byField => {   // عميل سابق: تعبئة تلقائية ثنائية الاتجاه (بالرقم أو بالاسم) + مديونيته
    const phRaw = $('o_ph').value.trim(), d = digits(phRaw), nmVal = $('o_nm').value.trim();
    let prev = [];
    if (byField === 'phone' || (d.length >= 6 && !byField)) {
      if (d.length >= 6) prev = (S.orders || []).filter(r => { const rd = digits(r.phone); return rd && (rd === d || rd.endsWith(d) || d.endsWith(rd)) && (!edit || r.id !== o.id); });
    }
    if (!prev.length && nmVal.length >= 2 && (byField === 'name' || !byField)) {
      const nl = nmVal.toLowerCase();
      prev = (S.orders || []).filter(r => String(r.customer_name || '').trim().toLowerCase() === nl && (!edit || r.id !== o.id));
    }
    if (!prev.length) { if (d.length < 6 && nmVal.length < 2) $('o_info').textContent = ''; return; }
    const live = prev.filter(r => r.status !== 'cancelled');
    const last = prev[0], debt = live.reduce((a, r) => a + Math.max(0, +r.balance), 0);
    if (byField === 'phone' && !$('o_nm').value.trim() && last.customer_name) $('o_nm').value = last.customer_name;
    if (byField === 'name' && !$('o_ph').value.trim() && last.phone) $('o_ph').value = last.phone;
    if (!$('o_ad').value.trim() && last.address) $('o_ad').value = last.address;
    if (!$('o_ch').value && last.channel) $('o_ch').value = last.channel;
    if (!edit && !$('o_fee').value && +last.delivery_fee > 0) { $('o_fee').value = +last.delivery_fee; calc(); }
    if (!edit && !$('o_rep').value && last.rep_email && (S.reps || []).some(r => same(r.email, last.rep_email))) {
      $('o_rep').value = last.rep_email;
      if ($('o_st').value === 'new') $('o_st').value = 'preparing';
    }
    $('o_info').innerHTML = '👤 عميل سابق (' + esc(last.customer_name) + '): <b>' + live.length + '</b> طلبات' + (debt > 0 ? ' · <span style="color:var(--late)">عليه مديونية ' + money(debt) + ' ' + esc(cur) + '</span>' : ' · لا مديونية ✓');
  };
  $('o_ph').oninput = () => { if (digits($('o_ph').value).length >= 7) autoFillCustomer('phone'); };
  $('o_ph').onchange = () => autoFillCustomer('phone');
  $('o_nm').oninput = () => autoFillCustomer('name');
  $('o_nm').onchange = () => autoFillCustomer('name');
  if (edit) { autoFillCustomer(); }
  const drawPays = () => {
    const P = oPays(o.id), bal = +(oOf(o.id) || o).balance;
    $('o_pays').innerHTML = '<h3 class="oh">💰 الدفعات</h3>' + (P.length ? P.map(p => '<div class="bar pr-r"><span>' + money(p.amount) + ' ' + esc(cur) + ' <span class="m">· ' + esc(p.method || '') + ' · ' + esc(p.paid_on) + (p.note ? ' · ' + esc(p.note) : '') + '</span></span>' + (isAdmin() || same(p.created_by, S.me.email) ? '<button class="s" data-dp="' + p.id + '" aria-label="حذف الدفعة">✕</button>' : '') + '</div>').join('') : '<div class="m">لا توجد دفعات.</div>') +
      '<div class="row" style="margin-top:8px"><input id="op_a" type="number" min="0" step="any" placeholder="مبلغ الدفعة" value="' + (bal > 0 ? bal : '') + '"><select id="op_m">' + OPAYM.map(m => '<option>' + m + '</option>').join('') + '</select><button class="s" id="op_add" type="button">＋ تسجيل</button></div>';
    $('o_pays').querySelectorAll('[data-dp]').forEach(b => b.onclick = async () => { if (!confirm('حذف هذه الدفعة؟')) return; await sb.from('ord_payments').delete().eq('id', b.dataset.dp); await load(); drawPays(); calc(); });
    $('op_add').onclick = async () => { const a = +$('op_a').value; if (!(a > 0)) return $('op_a').focus(); const { error } = await sb.from('ord_payments').insert({ order_id: o.id, amount: a, method: $('op_m').value, created_by: S.me.email }); if (error) return alert('تعذّر الحفظ: ' + error.message); await load(); drawPays(); calc(); };
  };
  if (edit) {
    drawPays();
    sb.from('ord_events').select('*').eq('order_id', o.id).order('at', { ascending: true }).then(r => {
      const t = e => { const d = e.detail || {}; return e.kind === 'created' ? 'أنشأ الطلب' : e.kind === 'status' ? 'غيّر الحالة: ' + (OST[d.from] || d.from) + ' ← ' + (OST[d.to] || d.to) + (d.reason ? ' (' + d.reason + ')' : '') : e.kind === 'assigned' ? 'أسند إلى ' + repName(d.to) : e.kind === 'payment' ? 'سجّل دفعة ' + money(d.amount) : e.kind; };
      if ($('o_ev')) $('o_ev').innerHTML = '<h3 class="oh">🕘 سجل الطلب</h3>' + ((r.data || []).length ? r.data.map(e => '<div>• ' + ago(e.at) + ' — ' + esc(creatorName(e.actor) || e.actor || 'النظام') + ': ' + esc(t(e)) + '</div>').join('') : '<div>—</div>');
    });
  }
  $('o_cx').onclick = () => dlg.close();
  if (edit) {
    $('o_iv').onclick = () => invoiceDialog(oOf(o.id) || o);
    if ($('o_pdf_btn')) $('o_pdf_btn').onclick = () => invoiceSendChoiceDialog(oOf(o.id) || o);
  }
  if ($('o_dl')) $('o_dl').onclick = async () => { if (confirm('حذف الطلب #' + o.order_no + ' نهائياً مع أصنافه ودفعاته وصوره؟')) { dlg.close(); await imgRemove(oItems(o.id).map(i => i.image_path)); await sb.from('ord_orders').delete().eq('id', o.id); load(); } };
  $('o_sv').onclick = async () => {
    const name = $('o_nm').value.trim(); if (!name) return $('o_nm').focus();
    // مزامنة قيم الحقول مباشرة قبل الحفظ لضمان عدم فقدان آخر تعديل في سعر الشراء أو البيع
    if ($('o_items')) {
      $('o_items').querySelectorAll('.ic').forEach(inp => {
        const it = items[inp.dataset.k];
        if (it && String(inp.value) !== String(it.cost === '' ? '' : it.cost)) {
          it.cost = inp.value;
          it.costTouched = true;
        }
      });
    }
    const its = items.filter(i => String(i.name).trim()); if (!its.length) return alert('أضف صنفاً واحداً على الأقل');
    const st = $('o_st').value, rep = $('o_rep').value || null, rs = $('o_rs').value.trim();
    if (st === 'cancelled' && rs.length < 3) { $('o_rsw').style.display = ''; return $('o_rs').focus(); }
    if (st === 'preparing' && !rep) return alert('اختر المندوب قبل تحويل الطلب إلى «قيد التجهيز»');
    const chosenCo = ($('o_co') && $('o_co').value) || initCo || 'متجرك';
    const cleanNotes = stripOrderMetaNotes($('o_nt').value);
    const catTag = selCat && selCat !== 'normal' ? '[تصنيف: ' + selCat + ']' : '';
    const notesWithCat = [cleanNotes, catTag].filter(Boolean).join('\n');
    const fallbackNotes = [notesWithCat, '[شركة: ' + chosenCo + ']'].filter(Boolean).join('\n');
    const useExplicitCol = S.hasExplicitOrderCo !== false;
    const row = { customer_name: name, phone: $('o_ph').value.trim() || null, address: $('o_ad').value.trim() || null, channel: $('o_ch').value || null, order_date: $('o_dt').value || today(), delivery_fee: +$('o_fee').value || 0, discount: +$('o_dc').value || 0, status: st, rep_email: rep, notes: (useExplicitCol ? notesWithCat : fallbackNotes) || null, cancel_reason: st === 'cancelled' ? rs : null };
    if (useExplicitCol) row.company_id = chosenCo;
    $('o_sv').disabled = true; $('o_sv').textContent = 'جارٍ الحفظ…';
    const id = edit ? o.id : crypto.randomUUID();
    if (!edit) { row.id = id; row.created_by = S.me.email; }
    let { error } = edit ? await sb.from('ord_orders').update(row).eq('id', id) : await sb.from('ord_orders').insert(row);
    if (error && /company_id/i.test(error.message)) {
      S.hasExplicitOrderCo = false;
      delete row.company_id; row.notes = fallbackNotes || null;
      ({ error } = edit ? await sb.from('ord_orders').update(row).eq('id', id) : await sb.from('ord_orders').insert(row));
    } else if (!error && useExplicitCol) S.hasExplicitOrderCo = true;
    if (!error) {
      const keep = its.map(i => i.id), gone = origIds.filter(i => !keep.includes(i));
      const toRemove = [];
      if (gone.length) { oItems(id).filter(i => gone.includes(i.id) && i.image_path).forEach(i => toRemove.push(i.image_path)); await sb.from('ord_items').delete().in('id', gone); }
      for (const it of its) {   // رفع الصور الجديدة (مضغوطة) وحذف المستبدلة
        if (it.blob) { const path = id + '/' + it.id + '.jpg', e2 = await imgUpload(path, it.blob); if (e2) { error = { message: 'تعذّر رفع صورة «' + it.name + '»: ' + e2 }; break; } it.newPath = path; }
        else if (it.rmImg && it.img) { toRemove.push(it.img); it.newPath = null; } else it.newPath = it.img || null;
      }
      if (!error) {
        ({ error } = await sb.from('ord_items').upsert(its.map((i, k) => ({ id: i.id, order_id: id, pos: k, name: String(i.name).trim(), supplier: String(i.supplier).trim() || null, qty: +i.qty > 0 ? +i.qty : 1, price: +i.price || 0, image_path: i.newPath }))));
        if (!error && cc) {
          // لا نكتب cost=0 أبداً لصنف لم يلمسه المستخدم ولم يكن فارغاً عن قصد — نحفظ فقط البنود المدخلة أو المعدّلة
          const costItems = its.filter(i => (i.cost !== '' && i.cost !== null && i.cost !== undefined) || (i.costTouched && i.hadCost));
          if (costItems.length) {
            const costRows = costItems.map(i => ({ item_id: i.id, cost: Math.max(0, +i.cost || 0) }));
            let costSaved = false;
            let costErrMsg = '';
            if (navigator.onLine && typeof apiPost === 'function') {
              try {
                const rr = await apiPost('/api/rep-admin', JSON.stringify({ action: 'save_item_costs', items: costRows }));
                const j = await rr.json().catch(() => ({}));
                if (rr.ok && j && j.ok) costSaved = true;
                else if (j && j.error) costErrMsg = j.error;
              } catch (e) {}
            }
            if (!costSaved) {
              const costRes = await sb.from('ord_item_costs').upsert(costRows);
              if (costRes && !costRes.error) costSaved = true;
              else if (costRes && costRes.error) costErrMsg = costRes.error.message || costErrMsg;
            }
            if (typeof saveCloudItemCostsFallback === 'function') {
              await saveCloudItemCostsFallback(costRows);
            }
            if (!costSaved && navigator.onLine) {
              if (typeof toast === 'function') toast('⚠️ تم حفظ الطلب، لكن تعذّر مزامنة سعر الشراء سحابياً: ' + (costErrMsg || 'خطأ صلاحيات'));
            }
          }
        }
      }
      if (!error) await imgRemove(toRemove);
    }
    if (error) { alert('تعذّر الحفظ: ' + error.message); $('o_sv').disabled = false; $('o_sv').textContent = 'حفظ'; return; }
    if (!edit || row.status !== o.status || !same(row.rep_email, o.rep_email)) apiPost('/api/order-push', JSON.stringify({ order_id: id })).catch(() => {});
    dlg.close(); load();
  };
  dlg.showModal(); if (!edit) $('o_nm').focus();
}
