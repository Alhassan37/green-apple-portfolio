/* Green Apple trials showcase — single-page app (vanilla JS + Supabase) */
(() => {
'use strict';
const CFG = window.SC_CONFIG;
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');

const ROLE_LABEL = { admin: 'أدمن', team: 'فريق البحث والدعم الفني', viewer: 'مشاهد', pending: 'في انتظار الموافقة' };
const KIND_LABEL = { before: 'قبل', after: 'بعد', control: 'كنترول', treated: 'معاملة', product: 'المركب', general: 'عام' };

const S = { session: null, profile: null, cat: null, urls: new Map() };

/* ---------- helpers ---------- */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = v => esc(v).replace(/\n/g, '<br>');
const num = v => v == null || v === '' ? '—' : Number(v).toLocaleString('ar-EG', { maximumFractionDigits: 2 });
const num1 = v => Number(v).toLocaleString('ar-EG', { maximumFractionDigits: 1 });
const stars = n => n ? `<span class="stars" aria-label="${n} من 5">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>` : '';
const fmtDate = d => d ? new Date(d).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }
const role = () => S.profile?.role || 'anon';
const isAdmin = () => role() === 'admin';
const isEditor = () => role() === 'admin' || role() === 'team';
const canView = () => ['admin', 'team', 'viewer'].includes(role());
const canEditTrial = t => isAdmin() || (role() === 'team' && t.created_by === S.session?.user.id);
const byId = (arr, id) => arr.find(x => x.id === id);
function pct(t, c) { if (c == null || t == null || Number(c) === 0) return null; return (Number(t) - Number(c)) / Math.abs(Number(c)) * 100; }
function fail(e) { console.error(e); toast('حصل خطأ: ' + (e?.message || e)); }

/* ---------- discourage downloading ---------- */
document.addEventListener('contextmenu', e => { if (!isEditor() || e.target.closest('.pimg')) e.preventDefault(); });
document.addEventListener('dragstart', e => e.preventDefault());
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u'].includes(k)) { e.preventDefault(); toast('التحميل والطباعة غير متاحين'); }
});

/* ---------- images (private bucket, short-lived signed URLs) ---------- */
async function signPaths(paths) {
  const need = [...new Set(paths.filter(p => p && !isUrl(p) && !S.urls.has(p)))];
  if (!need.length) return;
  const { data, error } = await sb.storage.from(CFG.bucket).createSignedUrls(need, 60 * 30);
  if (error) { console.warn(error); return; }
  data.forEach(d => d.signedUrl && S.urls.set(d.path, d.signedUrl));
}
const isUrl = p => /^https?:\/\//.test(p);
const srcOf = p => p ? (isUrl(p) ? p : S.urls.get(p)) : null;
function pimg(path, cls = '', icon = '🌱') {
  const u = srcOf(path);
  if (!u) return `<div class="pimg placeholder ${cls}"><span class="ph-ico">${icon}</span></div>`;
  return `<div class="pimg ${cls}" data-wm="${esc(CFG.brand)}" style="background-image:url('${u.replace(/'/g, '%27')}')" role="img"></div>`;
}
async function compressImage(file, max = 1800) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/webp', 0.85));
}
async function uploadImage(file, folder) {
  const blob = await compressImage(file);
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webp`;
  const { error } = await sb.storage.from(CFG.bucket).upload(path, blob, { contentType: 'image/webp' });
  if (error) throw error;
  return path;
}

/* ---------- data ---------- */
async function loadCatalog(force = false) {
  if (S.cat && !force) return S.cat;
  const [c, st, p, r] = await Promise.all([
    sb.from('sc_crops').select('*').order('sort').order('id'),
    sb.from('sc_stages').select('*').order('sort').order('id'),
    sb.from('sc_products').select('*').order('sort').order('id'),
    sb.from('sc_regions').select('*').order('sort').order('id'),
  ]);
  for (const x of [c, st, p, r]) if (x.error) throw x.error;
  S.cat = { crops: c.data, stages: st.data, products: p.data, regions: r.data };
  await signPaths([...c.data, ...p.data].map(x => x.image_path));
  return S.cat;
}
async function loadTrials() {
  const { data, error } = await sb.from('sc_trials').select('*, sc_trial_metrics(*), sc_trial_photos(path,kind,sort)').order('created_at', { ascending: false });
  if (error) throw error;
  data.forEach(t => { const ps = (t.sc_trial_photos || []).sort((a, b) => a.sort - b.sort); t._thumb = t.cover_path || (ps.find(p => p.kind === 'after' || p.kind === 'treated') || ps[0])?.path || null; });
  await signPaths(data.map(t => t._thumb));
  return data;
}

/* ---------- theme ---------- */
try { const th = localStorage.getItem('sc-theme'); if (th) document.documentElement.dataset.theme = th; } catch (e) {}
const isDark = () => document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;

/* ---------- auth ---------- */
async function loadProfile() {
  S.profile = null;
  if (!S.session) return;
  const { data } = await sb.from('sc_profiles').select('*').eq('id', S.session.user.id).maybeSingle();
  S.profile = data;
}
// Never await Supabase calls inside this callback (it holds the auth lock); defer instead.
sb.auth.onAuthStateChange((ev, session) => {
  const changed = (S.session?.user.id || null) !== (session?.user.id || null);
  S.session = session;
  if (changed && ev !== 'INITIAL_SESSION') setTimeout(async () => { await loadProfile(); S.cat = null; S.urls.clear(); route(); }, 0);
});

function renderChrome() {
  const links = [];
  if (canView()) links.push(['#/', 'التجارب'], ['#/matrix', 'مصفوفة النتائج'], ['#/catalog', 'المحاصيل والمركبات']);
  if (isEditor()) links.push(['#/new', '+ تجربة جديدة']);
  if (isAdmin()) links.push(['#/admin', 'الإدارة']);
  const h = location.hash || '#/';
  $('#nav').innerHTML = links.map(([href, t]) => `<a href="${href}" class="${h === href || (href !== '#/' && h.startsWith(href)) ? 'active' : ''}">${t}</a>`).join('');
  $('#userbox').innerHTML = S.session
    ? `<span class="uname">${esc(S.profile?.full_name || S.session.user.email)}</span><span class="role-tag">${ROLE_LABEL[role()] || ''}</span><button class="btn sm" id="logout">خروج</button>`
    : '';
  $('#userbox').insertAdjacentHTML('afterbegin', `<button class="theme-btn" id="themeBtn" aria-label="الوضع الفاتح والداكن">${isDark() ? '☀️' : '🌙'}</button>`);
  $('#themeBtn').onclick = () => { const d = !isDark(); document.documentElement.dataset.theme = d ? 'dark' : 'light'; try { localStorage.setItem('sc-theme', d ? 'dark' : 'light'); } catch (e) {} renderChrome(); };
  $('#logout')?.addEventListener('click', () => sb.auth.signOut());
}

function viewLogin() {
  app.innerHTML = `
  <div class="auth card">
    <img class="auth-logo" src="assets/logo-mark.svg" alt="Green Apple" style="width:84px">
    <h1 style="text-align:center">أهلاً بيك في تجارب جرين ابل</h1>
    <p class="muted" style="text-align:center">سجّل دخول علشان تشوف نتائج التجارب.</p>
    <div class="tabs"><button class="on" data-m="in">تسجيل الدخول</button><button data-m="up">حساب جديد</button></div>
    <form id="authf" class="grid">
      <div class="up-only hidden"><label for="fn">الاسم</label><input id="fn" autocomplete="name"></div>
      <div><label for="em">الإيميل</label><input id="em" type="email" required autocomplete="email" dir="ltr"></div>
      <div><label for="pw">كلمة السر</label><input id="pw" type="password" required minlength="6" autocomplete="current-password" dir="ltr"></div>
      <button class="btn primary" type="submit">دخول</button>
      <p class="muted up-only hidden" style="margin:0;font-size:14px">الحساب الجديد بيستنى موافقة الأدمن قبل ما يقدر يشوف التجارب.</p>
    </form>
  </div>`;
  let mode = 'in';
  $$('.tabs button').forEach(b => b.onclick = () => {
    mode = b.dataset.m; $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    $$('.up-only').forEach(x => x.classList.toggle('hidden', mode !== 'up'));
    $('#authf button[type=submit]').textContent = mode === 'up' ? 'إنشاء الحساب' : 'دخول';
  });
  $('#authf').onsubmit = async e => {
    e.preventDefault();
    const email = $('#em').value.trim(), password = $('#pw').value;
    const btn = $('#authf button[type=submit]'); btn.disabled = true;
    try {
      if (mode === 'up') {
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name: $('#fn').value.trim() }, emailRedirectTo: location.href.split('#')[0] } });
        if (error) throw error;
        if (!data.session) toast('اتبعتلك رسالة تأكيد على الإيميل، افتحها وبعدين سجّل دخول');
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) { toast(err.message === 'Invalid login credentials' ? 'الإيميل أو كلمة السر غلط' : err.message); }
    finally { btn.disabled = false; }
  };
}
function viewPending() {
  app.innerHTML = `<div class="auth card"><h1>حسابك مستني الموافقة</h1><p>اتعمل حسابك بنجاح. الأدمن لازم يوافق ويحدد صلاحيتك قبل ما تقدر تشوف التجارب.</p><button class="btn" onclick="location.reload()">تحديث</button></div>`;
}

/* ---------- home ---------- */
function trialCard(t, cat) {
  const crop = byId(cat.crops, t.crop_id), prod = byId(cat.products, t.product_id), reg = byId(cat.regions, t.region_id), st = byId(cat.stages, t.stage_id);
  return `<a class="tcard" href="#/trial/${t.id}">
    <div class="cover">${pimg(t._thumb || prod?.image_path || crop?.image_path, t._thumb ? '' : 'contain', '🍃')}${t.status === 'draft' ? '<span class="badge-draft">مسودة</span>' : ''}</div>
    <div class="body">
      <h3>${esc(t.title)}</h3>
      <div class="row">${crop ? `<span class="chip"><span class="dot" style="background:${esc(crop.color || '#48a23f')}"></span>${esc(crop.name)}</span>` : ''}${prod ? `<span class="chip">🧪 ${esc(prod.name)}</span>` : ''}</div>
      <div class="row muted" style="font-size:14px">${reg ? '📍 ' + esc(reg.name) : ''} ${st ? ' · 🌿 ' + esc(st.name) : ''}</div>
      ${t.objective ? `<p class="desc">${esc(t.objective)}</p>` : ''}
      <div class="row spread" style="margin-top:auto">${t.highlight ? `<span class="hl">${esc(t.highlight)}</span>` : '<span></span>'}${stars(t.rating)}</div>
    </div></a>`;
}
async function viewHome(params) {
  const [cat, trials] = await Promise.all([loadCatalog(), loadTrials()]);
  const f = { crop: params.get('crop') || '', product: params.get('product') || '', region: params.get('region') || '', stage: params.get('stage') || '', q: params.get('q') || '' };
  const opt = (arr, sel, lbl) => `<option value="">${lbl}</option>` + arr.map(x => `<option value="${x.id}" ${String(x.id) === sel ? 'selected' : ''}>${esc(x.name)}${x.crop_id ? ' — ' + esc(byId(cat.crops, x.crop_id)?.name || '') : ''}</option>`).join('');
  const stagesForCrop = f.crop ? cat.stages.filter(s => String(s.crop_id) === f.crop || !s.crop_id) : cat.stages;
  app.innerHTML = `
  <section class="hero">
    <div class="eyebrow"><img src="assets/logo-mark.svg" alt="">GREEN APPLE · FIELD TRIALS</div>
    <h1>تجارب <em>جرين ابل</em> في الحقل</h1>
    <p>نتائج حقيقية من الأرض: كل مركب، على كل محصول، في كل مرحلة.</p>
    <div class="stats">
      <div class="stat"><b>${trials.length}</b><span>تجربة</span></div>
      <div class="stat"><b>${cat.crops.length}</b><span>محصول</span></div>
      <div class="stat"><b>${cat.products.length}</b><span>مركب</span></div>
      <div class="stat"><b>${cat.regions.length}</b><span>منطقة</span></div>
    </div>
  </section>
  <div class="filters" role="search">
    <input id="fq" type="search" placeholder="ابحث باسم التجربة…" value="${esc(f.q)}">
    <select id="fcrop" aria-label="المحصول">${opt(cat.crops, f.crop, 'كل المحاصيل')}</select>
    <select id="fproduct" aria-label="المركب">${opt(cat.products, f.product, 'كل المركبات')}</select>
    <select id="fstage" aria-label="المرحلة">${opt(stagesForCrop, f.stage, 'كل المراحل')}</select>
    <select id="fregion" aria-label="المنطقة">${opt(cat.regions, f.region, 'كل المناطق')}</select>
  </div>
  <div id="list"></div>`;
  const apply = () => {
    const q = $('#fq').value.trim(), c = $('#fcrop').value, p = $('#fproduct').value, s = $('#fstage').value, r = $('#fregion').value;
    const sp = new URLSearchParams(); if (q) sp.set('q', q); if (c) sp.set('crop', c); if (p) sp.set('product', p); if (s) sp.set('stage', s); if (r) sp.set('region', r);
    history.replaceState(null, '', '#/' + (sp.toString() ? '?' + sp : ''));
    const list = trials.filter(t => (!q || t.title.includes(q)) && (!c || String(t.crop_id) === c) && (!p || String(t.product_id) === p) && (!r || String(t.region_id) === r)
      && (!s || String(t.stage_id) === s || t.sc_trial_metrics.some(m => String(m.stage_id) === s)));
    $('#list').innerHTML = `<div class="section-title"><h2>التجارب <span class="muted" style="font-size:16px">(${list.length})</span></h2></div>` +
      (list.length ? `<div class="cards">${list.map(t => trialCard(t, cat)).join('')}</div>` : `<div class="card muted">مفيش تجارب بالفلتر ده.</div>`);
  };
  $$('.filters select').forEach(x => x.onchange = () => { if (x.id === 'fcrop') { $('#fstage').value = ''; } apply(); });
  $('#fq').oninput = apply;
  apply();
}

/* ---------- matrix: product × crop ---------- */
async function viewMatrix() {
  const [cat, trials] = await Promise.all([loadCatalog(), loadTrials()]);
  const cell = (p, c) => {
    const ts = trials.filter(t => t.product_id === p.id && t.crop_id === c.id);
    if (!ts.length) return `<td class="empty">—</td>`;
    const ds = ts.flatMap(t => t.sc_trial_metrics.map(m => { const d = pct(m.treated_value, m.control_value); return d == null ? null : (m.higher_is_better ? d : -d); })).filter(d => d != null);
    const avg = ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : null;
    const r = ts.filter(t => t.rating).map(t => t.rating); const ar = r.length ? Math.round(r.reduce((a, b) => a + b, 0) / r.length) : 0;
    const a = avg == null ? Math.min(1, ts.length / 3) * .6 : Math.max(0, Math.min(1, avg / 30));
    return `<td style="background:color-mix(in srgb,var(--brand) ${Math.round(12 + a * 50)}%,var(--surface-2))" data-go="#/?crop=${c.id}&product=${p.id}" title="${ts.length} تجربة">
      ${avg == null ? '✓' : (avg >= 0 ? '+' : '') + num1(avg) + '%'}<small>${ts.length} تجربة ${ar ? '· ' + '★'.repeat(ar) : ''}</small></td>`;
  };
  app.innerHTML = `
  <div class="section-title"><h2>مصفوفة النتائج: المركب × المحصول</h2></div>
  <p class="muted">الرقم هو متوسط التحسن في كل القياسات مقارنة بالكنترول. اضغط على أي خانة علشان تشوف التجارب بتاعتها.</p>
  <div class="card matrix-wrap"><table class="matrix">
    <thead><tr><th class="rowh">المركب</th>${cat.crops.map(c => `<th>${esc(c.name)}</th>`).join('')}</tr></thead>
    <tbody>${cat.products.map(p => `<tr><th class="rowh">${esc(p.name)}</th>${cat.crops.map(c => cell(p, c)).join('')}</tr>`).join('')}</tbody>
  </table></div>
  <div class="section-title"><h2>حسب المرحلة الفسيولوجية</h2></div>
  <div class="grid g2">${cat.crops.map(c => {
    const st = cat.stages.filter(s => s.crop_id === c.id);
    return `<div class="card"><h3>${esc(c.name)}</h3>${st.map(s => {
      const ms = trials.filter(t => t.crop_id === c.id).flatMap(t => t.sc_trial_metrics.filter(m => (m.stage_id ?? t.stage_id) === s.id).map(m => ({ m, t })));
      const prods = [...new Set(ms.map(x => x.t.product_id))].map(id => byId(cat.products, id)?.name).filter(Boolean);
      return `<div class="row spread" style="padding:8px 0;border-bottom:1px solid var(--line)"><span>🌿 ${esc(s.name)}</span><span class="muted" style="font-size:14px">${prods.length ? prods.map(esc).join('، ') : 'لا توجد تجارب'}</span></div>`;
    }).join('') || '<p class="muted">لم تُضف مراحل بعد.</p>'}</div>`;
  }).join('')}</div>`;
  $$('[data-go]').forEach(td => td.onclick = () => location.hash = td.dataset.go);
}

/* ---------- catalog ---------- */
async function viewCatalog() {
  const cat = await loadCatalog();
  app.innerHTML = `
  <div class="section-title"><h2>المحاصيل</h2></div>
  <div class="grid g2">${cat.crops.map(c => `<a class="card ccard" style="text-decoration:none" href="#/?crop=${c.id}">${pimg(c.image_path, '', '🌾')}<div><h3>${esc(c.name)} <span class="muted" style="font-size:14px">${esc(c.name_en || '')}</span></h3><p class="muted" style="margin:0">${esc(c.description || '')}</p>
    <div class="row" style="margin-top:8px">${cat.stages.filter(s => s.crop_id === c.id).map(s => `<span class="chip">${esc(s.name)}</span>`).join('')}</div></div></a>`).join('')}</div>
  <div class="section-title"><h2>المركبات</h2></div>
  <div class="grid g2">${cat.products.map(p => `<a class="card ccard" style="text-decoration:none" href="#/?product=${p.id}">${pimg(p.image_path, '', '🧪')}<div><h3>${esc(p.name)} <span class="muted" style="font-size:14px">${esc(p.name_en || '')}</span></h3>
    ${p.category ? `<span class="chip">${esc(p.category)}</span>` : ''}<p style="margin:6px 0 0">${esc(p.description || '')}</p>
    ${p.composition ? `<p class="muted" style="margin:4px 0 0;font-size:14px">التركيب: ${esc(p.composition)}</p>` : ''}${p.dose ? `<p class="muted" style="margin:0;font-size:14px">المعدل: ${esc(p.dose)}</p>` : ''}</div></a>`).join('')}</div>`;
}

/* ---------- presentation ---------- */
const isB = k => k === 'before' || k === 'control', isA = k => k === 'after' || k === 'treated';
// Group photos into ordered before/after (or control/treated) pairs; the rest are extras.
function pairPhotos(photos) {
  const gal = photos.filter(p => p.kind !== 'product');
  const pairs = [], used = new Set();
  const byPair = new Map();
  gal.filter(p => p.pair != null).forEach(p => { if (!byPair.has(p.pair)) byPair.set(p.pair, []); byPair.get(p.pair).push(p); });
  [...byPair.keys()].sort((a, b) => a - b).forEach(k => {
    const g = byPair.get(k), b = g.find(p => isB(p.kind)), a = g.find(p => isA(p.kind));
    if (b && a) { pairs.push({ b, a, cap: a.caption || b.caption || '' }); used.add(b.id ?? b.path); used.add(a.id ?? a.path); }
  });
  if (!pairs.length) {
    for (const [bk, ak] of [['before', 'after'], ['control', 'treated']]) {
      const bs = gal.filter(p => p.kind === bk && p.pair == null), as = gal.filter(p => p.kind === ak && p.pair == null);
      for (let i = 0; i < Math.min(bs.length, as.length); i++) { pairs.push({ b: bs[i], a: as[i], cap: as[i].caption && !/^بعد/.test(as[i].caption) ? as[i].caption : '' }); used.add(bs[i].id ?? bs[i].path); used.add(as[i].id ?? as[i].path); }
    }
  }
  return { pairs, extras: gal.filter(p => !used.has(p.id ?? p.path)) };
}
const tagOf = k => `<span class="tag ${isB(k) ? 'tb' : isA(k) ? 'ta' : ''}">${esc(KIND_LABEL[k] || '')}</span>`;

async function viewTrial(id) {
  const cat = await loadCatalog();
  const [{ data: t, error }, ph, ev] = await Promise.all([
    sb.from('sc_trials').select('*, sc_trial_metrics(*)').eq('id', id).maybeSingle(),
    sb.from('sc_trial_photos').select('*').eq('trial_id', id).order('sort').order('id'),
    sb.from('sc_trial_evaluations').select('*').eq('trial_id', id).order('created_at'),
  ]);
  if (error) throw error;
  if (!t) { app.innerHTML = `<div class="card">التجربة دي مش موجودة أو مش متاحة ليك.</div>`; return; }
  const photos = ph.data || [], evals = ev.data || [];
  await signPaths([t.cover_path, ...photos.map(p => p.path)]);
  const crop = byId(cat.crops, t.crop_id), prod = byId(cat.products, t.product_id), prod2 = byId(cat.products, t.product2_id), reg = byId(cat.regions, t.region_id), st = byId(cat.stages, t.stage_id);
  const prods = [prod, prod2].filter(Boolean), pname = prods.map(p => p.name).join(' + ') || 'المركب';
  const stName = sid => byId(cat.stages, sid)?.name, regName = rid => byId(cat.regions, rid)?.name;
  const { pairs, extras } = pairPhotos(photos);
  const slides = [];
  const chips = `<div class="chips">${crop ? `<span class="chip">🌾 ${esc(crop.name)}</span>` : ''}${st ? `<span class="chip">🌿 ${esc(st.name)}</span>` : ''}${reg ? `<span class="chip">📍 ${esc(reg.name)}</span>` : ''}${t.season ? `<span class="chip">📅 ${esc(t.season)}</span>` : ''}</div>`;

  // 1. product first: image + effect
  if (prods.length) {
    slides.push(`<section class="slide prod-slide">
      <div class="prod-grid">
        <div class="prod-info">
          <div class="kicker">تجربة حقلية · المركب المستخدم</div>
          <h1>${prods.map(p => esc(p.name)).join(' <span class="plus">+</span> ')}</h1>
          ${prods.map(p => p.name_en).filter(Boolean).length ? `<div class="en">${prods.map(p => esc(p.name_en || '')).join(' + ')}</div>` : ''}
          <div class="eff-h">تأثير المركب ودوره</div>
          <ul class="effects">${prods.flatMap(p => (p.effects?.length ? p.effects : [p.description]).filter(Boolean).slice(0, prods.length > 1 ? 3 : 4)).map(e => `<li>${esc(e)}</li>`).join('')}</ul>
          ${prods.map(p => p.composition ? `<div class="comp"><b>${prods.length > 1 ? esc(p.name) + ': ' : 'التركيب: '}</b>${esc(p.composition)}</div>` : '').join('')}
        </div>
        <div class="prod-pics n${prods.length}">${prods.map(p => `<div class="prod-pic" data-path="${esc(p.image_path || '')}" data-cap="${esc(p.name)}">${pimg(p.image_path, 'contain', '🧪')}</div>`).join('')}</div>
      </div>
      <div class="prod-foot"><h2>${esc(t.title)}</h2>${chips}${t.highlight ? `<div class="big-hl"><small>أبرز نتيجة</small>${esc(t.highlight)}</div>` : ''}</div>
    </section>`);
  } else {
    const cover = t.cover_path || pairs[0]?.a.path || photos[0]?.path, coverUrl = srcOf(cover);
    slides.push(`<section class="slide cover-slide" ${coverUrl ? `style="background-image:url('${coverUrl}')"` : 'style="background:linear-gradient(135deg,#123a22,#1f7a3f)"'}>
      <div class="kicker">تجربة حقلية · ${esc(t.season || '')}</div><h1>${esc(t.title)}</h1>${chips}
      ${t.highlight ? `<div class="big-hl"><small>أبرز نتيجة</small>${esc(t.highlight)}</div>` : ''}</section>`);
  }

  // 2. the trial: objective, details, conditions
  const conds = Array.isArray(t.conditions) ? t.conditions : [];
  const details = [['المحصول', crop?.name], ['المزرعة', t.farmer], ['المكان', t.location], ['المساحة', t.area], ['الفترة', t.start_date ? fmtDate(t.start_date) + (t.end_date ? ' ← ' + fmtDate(t.end_date) : '') : null]].filter(x => x[1]);
  if (t.objective || details.length || conds.length || t.treatment) slides.push(`<section class="slide"><div class="kicker">فكرة التجربة وظروفها</div><h2>${esc(t.objective || t.title)}</h2>
    ${details.length ? `<dl class="kv" style="margin-bottom:18px">${details.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
    ${conds.length ? `<div class="cond-grid">${conds.map(([k, v]) => `<div class="cond"><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}</div>` : ''}
    ${t.control_desc || t.treatment ? `<div class="vs"><div class="panel ctrl"><h4>قبل / الكنترول</h4><p style="margin:0">${nl(t.control_desc || '—')}</p></div><div class="panel treat"><h4>المعاملة بـ ${esc(pname)}</h4><p style="margin:0">${nl(t.treatment || '—')}</p></div></div>` : ''}
  </section>`);

  // 3. the differences, in order, one per slide
  pairs.forEach((p, i) => slides.push(`<section class="slide pair-slide"><div class="row spread"><div class="kicker">الفرق ${i + 1} من ${pairs.length}</div><button class="btn sm cmp-toggle" type="button">⇆ قارن بالسحب</button></div>
    <h2>${esc(p.cap || (isB(p.b.kind) && p.b.kind === 'control' ? 'الكنترول مقابل المعاملة' : 'قبل وبعد المعاملة'))}</h2>
    <div class="pair">
      <figure data-path="${esc(p.b.path)}" data-cap="${esc(p.b.caption || '')}">${pimg(p.b.path, 'fit')}<figcaption>${tagOf(p.b.kind)}${p.b.kind === 'control' ? 'بدون المركب' : 'قبل المعاملة'}</figcaption></figure>
      <div class="arrow" aria-hidden="true">←</div>
      <figure data-path="${esc(p.a.path)}" data-cap="${esc(p.a.caption || '')}">${pimg(p.a.path, 'fit')}<figcaption>${tagOf(p.a.kind)}${p.a.kind === 'treated' ? 'معاملة بـ ' + esc(pname) : 'بعد المعاملة بـ ' + esc(pname)}</figcaption></figure>
    </div>
    <div class="compare hidden">${pimg(p.b.path, 'fit')}${pimg(p.a.path, 'fit after')}<span class="lbl r">${esc(KIND_LABEL[p.b.kind])}</span><span class="lbl l">${esc(KIND_LABEL[p.a.kind])}</span><div class="handle"></div></div>
  </section>`));

  // 4. numbers
  const ms = [...t.sc_trial_metrics].sort((a, b) => a.sort - b.sort || a.id - b.id);
  if (ms.length) {
    const metricCard = m => {
      const c = Number(m.control_value), v = Number(m.treated_value), max = Math.max(c || 0, v || 0) || 1;
      const d = pct(v, c), good = d == null ? null : (m.higher_is_better ? d >= 0 : d <= 0);
      return `<div class="metric"><div class="mh"><b>${esc(m.metric)}${m.unit ? ` <span style="opacity:.6;font-weight:400">(${esc(m.unit)})</span>` : ''}</b>
        ${d == null ? '' : `<span class="delta ${good ? 'good' : 'bad'}">${d >= 0 ? '▲' : '▼'} ${d >= 0 ? '+' : ''}${num1(d)}%</span>`}</div>
        <div class="bar-row"><span>${esc(m.control_label || 'كنترول')}</span><div class="bar-track"><div class="bar c" data-w="${(c / max) * 100}"></div></div><span class="v">${num(m.control_value)}</span></div>
        <div class="bar-row"><span>${esc(m.treated_label || 'معاملة')}</span><div class="bar-track"><div class="bar t" data-w="${(v / max) * 100}"></div></div><span class="v">${num(m.treated_value)}</span></div>
        ${m.note ? `<div class="note">${esc(m.note)}</div>` : ''}${!m.higher_is_better ? '<div class="note">القيمة الأقل أفضل</div>' : ''}</div>`;
    };
    const kp = ms.filter(m => pct(m.treated_value, m.control_value) != null).slice(0, 4);
    slides.push(`<section class="slide"><div class="kicker">النتائج بالأرقام</div><h2>الفرق بالأرقام</h2>
      ${kp.length ? `<div class="kpis">${kp.map(m => { const d = pct(m.treated_value, m.control_value); return `<div class="kpi ${d >= 0 === (m.higher_is_better !== false) ? 'good' : 'bad'}"><b>${d >= 0 ? '+' : ''}${num1(d)}%</b><span>${esc(m.metric)}</span><small>${esc(m.treated_label || 'معاملة')} مقابل ${esc(m.control_label || 'الكنترول')}</small></div>`; }).join('')}</div>` : ''}
      <div class="metrics">${ms.map(metricCard).join('')}</div></section>`);
  }

  // 5. results in words
  if (t.results || t.points?.length) slides.push(`<section class="slide"><div class="kicker">النتيجة</div><h2>إيه اللي حصل في الحقل</h2>
    ${t.results ? `<p class="lead">${nl(t.results)}</p>` : ''}${t.points?.length ? `<ul class="points">${t.points.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</section>`);

  // 6. more photos
  if (extras.length) {
    const regs = [...new Set(extras.map(p => p.region_id).filter(Boolean))];
    const kinds = [...new Set(extras.map(p => p.kind))];
    slides.push(`<section class="slide" id="phslide"><div class="kicker">صور إضافية من الحقل</div><h2>كل الصور</h2>
      ${kinds.length > 1 ? `<div class="ph-filters" data-f="kind"><button class="on" data-v="">الكل</button>${kinds.map(k => `<button data-v="${k}">${esc(KIND_LABEL[k])}</button>`).join('')}</div>` : ''}
      ${regs.length ? `<div class="ph-filters" data-f="region"><button class="on" data-v="">كل المناطق</button>${regs.map(r => `<button data-v="${r}">📍 ${esc(regName(r))}</button>`).join('')}</div>` : ''}
      <div class="gallery">${extras.map(p => `<figure data-kind="${p.kind}" data-region="${p.region_id || ''}" data-path="${esc(p.path)}" data-cap="${esc(p.caption || '')}">${pimg(p.path)}<figcaption>${tagOf(p.kind)}${p.caption ? esc(p.caption) : ''}${p.region_id ? ' · ' + esc(regName(p.region_id)) : ''}${p.stage_id ? ' · ' + esc(stName(p.stage_id)) : ''}</figcaption></figure>`).join('')}</div>
    </section>`);
  }

  // 7. video
  if (t.video_url) slides.push(`<section class="slide"><div class="kicker">من الحقل بالفيديو</div><h2>شهادة من الأرض</h2><div class="video-wrap"><video src="${esc(t.video_url)}" controls preload="metadata" playsinline controlslist="nodownload noplaybackrate" disablepictureinpicture></video></div></section>`);

  if (evals.length) slides.push(`<section class="slide"><div class="kicker">التقييمات</div><h2>رأي فريق البحث والدعم الفني</h2><div class="evals">
    ${evals.map(e => `<div class="eval"><div class="row spread">${stars(e.rating)}<span class="meta">${esc(e.author_name || '')} · ${fmtDate(e.created_at)}</span></div>
      <div class="meta">${e.stage_id ? '🌿 ' + esc(stName(e.stage_id)) : ''} ${e.region_id ? ' 📍 ' + esc(regName(e.region_id)) : ''}</div><p>${nl(e.body)}</p></div>`).join('')}</div></section>`);

  // 8. recommendations + summary
  slides.push(`<section class="slide summary-slide"><div class="kicker">الخلاصة والتوصيات</div>${stars(t.rating)}
    ${prods[0]?.image_path ? `<div class="sum-prod">${pimg(prods[0].image_path, 'contain', '🧪')}</div>` : ''}
    <h2 style="margin-top:8px">${esc(t.highlight || t.title)}</h2>${t.summary && t.summary !== t.highlight ? `<p>${nl(t.summary)}</p>` : ''}
    ${t.recommendations?.length ? `<ul class="recs">${t.recommendations.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="row" style="justify-content:center;margin-top:20px">${canEditTrial(t) ? `<a class="btn primary" href="#/edit/${t.id}">تعديل التجربة</a>` : ''}${isEditor() ? `<a class="btn" href="#/edit/${t.id}?tab=eval">+ إضافة تقييم</a>` : ''}<a class="btn" href="#/">كل التجارب</a></div></section>`);

  app.innerHTML = `<div class="deck" id="deck" tabindex="-1">
    <div class="deck-top"><a class="btn sm" href="#/" aria-label="رجوع">✕</a><img class="deck-logo" src="assets/logo-mark.svg" alt="Green Apple"><span class="title">${esc(t.title)}</span>
      ${canEditTrial(t) ? `<a class="btn sm" href="#/edit/${t.id}">تعديل</a>` : ''}<button class="btn sm" id="fs">ملء الشاشة</button></div>
    <div class="deck-stage">${slides.join('')}</div>
    <div class="deck-bottom"><button class="btn sm" id="prev" aria-label="السابق">→</button><div class="dots">${slides.map((_, i) => `<button aria-label="شريحة ${i + 1}" data-i="${i}"></button>`).join('')}</div><span class="counter" id="ctr"></span><button class="btn sm primary" id="next" aria-label="التالي">←</button></div>
  </div>`;
  const deck = $('#deck'), ss = $$('.slide', deck), dots = $$('.dots button', deck);
  let cur = 0;
  const go = i => {
    cur = Math.max(0, Math.min(ss.length - 1, i));
    ss.forEach((s, j) => { s.classList.toggle('on', j === cur); s.classList.toggle('prev', j < cur); });
    dots.forEach((d, j) => d.classList.toggle('on', j === cur));
    $('#ctr').textContent = `${cur + 1} / ${ss.length}`;
    $$('.bar', ss[cur]).forEach(b => requestAnimationFrame(() => b.style.width = b.dataset.w + '%'));
    $$('video', deck).forEach(v => { if (!v.closest('.slide.on')) v.pause(); });
  };
  $('#next').onclick = () => go(cur + 1); $('#prev').onclick = () => go(cur - 1);
  dots.forEach(d => d.onclick = () => go(+d.dataset.i));
  $('#fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : deck.requestFullscreen?.();
  const onKey = e => {
    if (!document.body.contains(deck) || !$('#lightbox').hidden) return;
    if (e.key === 'ArrowLeft' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); go(cur + 1); }
    if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); go(cur - 1); }
    if (e.key === 'Escape' && !document.fullscreenElement) location.hash = '#/';
  };
  document.addEventListener('keydown', onKey); S.cleanup = () => document.removeEventListener('keydown', onKey);
  let sx = null;
  deck.addEventListener('touchstart', e => { if (!e.target.closest('.compare:not(.hidden)')) sx = e.touches[0].clientX; }, { passive: true });
  deck.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) go(cur + (dx > 0 ? 1 : -1)); sx = null; });
  // zoom any photo
  $$('.pair figure, .gallery figure, .prod-pic', deck).forEach(f => f.onclick = () => f.dataset.path && openLightbox(f.dataset.path, f.dataset.cap));
  // before/after slider per difference
  $$('.pair-slide', deck).forEach(sl => {
    const cmp = $('.compare', sl), pr = $('.pair', sl), btn = $('.cmp-toggle', sl);
    btn.onclick = () => { const on = cmp.classList.toggle('hidden'); pr.classList.toggle('hidden', !on); btn.textContent = on ? '⇆ قارن بالسحب' : '▦ جنب بعض'; };
    const set = x => { const r = cmp.getBoundingClientRect(); const p = Math.max(0, Math.min(100, (x - r.left) / r.width * 100)); $('.after', cmp).style.clipPath = `inset(0 ${100 - p}% 0 0)`; $('.handle', cmp).style.left = p + '%'; };
    let drag = false;
    cmp.addEventListener('pointerdown', e => { drag = true; cmp.setPointerCapture(e.pointerId); set(e.clientX); });
    cmp.addEventListener('pointermove', e => drag && set(e.clientX));
    cmp.addEventListener('pointerup', () => drag = false);
  });
  const ps = $('#phslide');
  if (ps) {
    const fv = { region: '', kind: '' };
    $$('.ph-filters', ps).forEach(g => $$('button', g).forEach(b => b.onclick = () => {
      $$('button', g).forEach(x => x.classList.toggle('on', x === b)); fv[g.dataset.f] = b.dataset.v;
      $$('.gallery figure', ps).forEach(f => f.classList.toggle('hidden', (fv.region && f.dataset.region !== fv.region) || (fv.kind && f.dataset.kind !== fv.kind)));
    }));
  }
  go(0); deck.focus();
}
function openLightbox(path, cap) {
  const lb = $('#lightbox');
  lb.innerHTML = `<button class="btn x" aria-label="إغلاق">✕</button>${pimg(path)}<div class="cap">${esc(cap || '')}</div>`;
  lb.hidden = false;
  const close = () => { lb.hidden = true; lb.innerHTML = ''; document.removeEventListener('keydown', k); };
  const k = e => e.key === 'Escape' && close();
  lb.onclick = e => { if (e.target === lb || e.target.closest('.x')) close(); };
  document.addEventListener('keydown', k);
}

/* ---------- trial editor ---------- */
const sel = (arr, v, empty = '—', lbl = x => x.name) => `<option value="">${empty}</option>` + arr.map(x => `<option value="${x.id}" ${x.id === v ? 'selected' : ''}>${esc(lbl(x))}</option>`).join('');
async function viewEdit(id, params) {
  if (!isEditor()) { app.innerHTML = '<div class="card">ليس لديك صلاحية التعديل.</div>'; return; }
  const cat = await loadCatalog();
  let t = { status: 'published', sc_trial_metrics: [] }, photos = [], evals = [];
  if (id) {
    const [a, b, c] = await Promise.all([
      sb.from('sc_trials').select('*, sc_trial_metrics(*)').eq('id', id).maybeSingle(),
      sb.from('sc_trial_photos').select('*').eq('trial_id', id).order('sort').order('id'),
      sb.from('sc_trial_evaluations').select('*').eq('trial_id', id).order('created_at'),
    ]);
    if (a.error) throw a.error; if (!a.data) { app.innerHTML = '<div class="card">التجربة غير موجودة.</div>'; return; }
    t = a.data; photos = b.data || []; evals = c.data || [];
    await signPaths([t.cover_path, ...photos.map(p => p.path)]);
  }
  const editable = !id || canEditTrial(t);
  const stageLbl = s => s.name + (s.crop_id ? ' — ' + (byId(cat.crops, s.crop_id)?.name || '') : '');
  const stagesOf = cid => cat.stages.filter(s => !cid || s.crop_id === cid || !s.crop_id);
  const field = (k, label, type = 'text', extra = '') => `<div><label for="f_${k}">${label}</label>${type === 'textarea' ? `<textarea id="f_${k}" ${extra}>${esc(t[k])}</textarea>` : `<input id="f_${k}" type="${type}" value="${esc(t[k])}" ${extra}>`}</div>`;

  app.innerHTML = `
  <div class="row spread"><h1 style="margin:0">${id ? 'تعديل: ' + esc(t.title) : 'تجربة جديدة'}</h1>${id ? `<a class="btn" href="#/trial/${id}">▶ عرض البريزنتيشن</a>` : ''}</div>
  ${!editable ? `<div class="notice" style="margin-top:12px">التجربة دي اتعملت بواسطة عضو تاني، فتقدر تضيف تقييمات وصور بس.</div>` : ''}
  <form id="tf" class="card editor-section ${editable ? '' : 'hidden'}">
    <h3>بيانات التجربة</h3>
    <div class="grid g2">
      ${field('title', 'عنوان التجربة *', 'text', 'required')}
      <div><label for="f_crop">المحصول</label><select id="f_crop">${sel(cat.crops, t.crop_id)}</select></div>
      <div><label for="f_product">المركب</label><select id="f_product">${sel(cat.products, t.product_id)}</select></div>
      <div><label for="f_product2">مركب تاني مع نفس المعاملة (اختياري)</label><select id="f_product2">${sel(cat.products, t.product2_id)}</select></div>
      <div><label for="f_stage">المرحلة الفسيولوجية</label><select id="f_stage">${sel(stagesOf(t.crop_id), t.stage_id, '—', stageLbl)}</select></div>
      <div><label for="f_region">المنطقة</label><select id="f_region">${sel(cat.regions, t.region_id)}</select></div>
      ${field('season', 'الموسم')}${field('location', 'المكان بالتفصيل')}${field('farmer', 'المزرعة / المزارع')}${field('area', 'المساحة')}
      ${field('start_date', 'تاريخ البداية', 'date')}${field('end_date', 'تاريخ النهاية', 'date')}
      <div><label for="f_rating">التقييم العام</label><select id="f_rating"><option value="">—</option>${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${t.rating === n ? 'selected' : ''}>${'★'.repeat(n)}</option>`).join('')}</select></div>
      <div><label for="f_status">الحالة</label><select id="f_status"><option value="published" ${t.status === 'published' ? 'selected' : ''}>منشورة</option><option value="draft" ${t.status === 'draft' ? 'selected' : ''}>مسودة (للفريق بس)</option></select></div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      ${field('objective', 'الهدف', 'textarea')}${field('treatment', 'المعاملة (المركب والمعدل والمواعيد)', 'textarea')}
      ${field('control_desc', 'الكنترول', 'textarea')}${field('summary', 'الخلاصة', 'textarea')}
      ${field('highlight', 'أبرز نتيجة (تظهر كبيرة، مثلاً: +22% عدد أزهار)')}
      <div><label for="f_points">أهم النقاط (كل نقطة في سطر)</label><textarea id="f_points">${esc((t.points || []).join('\n'))}</textarea></div>
      ${field('results', 'النتيجة بالتفصيل', 'textarea')}
      <div><label for="f_recs">التوصيات (كل توصية في سطر)</label><textarea id="f_recs">${esc((t.recommendations || []).join('\n'))}</textarea></div>
      <div><label for="f_conds">ظروف التطبيق (كل سطر: البند: القيمة)</label><textarea id="f_conds" placeholder="نوع التربة: رملية">${esc((Array.isArray(t.conditions) ? t.conditions : []).map(([k, x]) => k + ': ' + x).join('\n'))}</textarea></div>
      ${field('video_url', 'رابط فيديو (اختياري)', 'url', 'dir="ltr"')}
      <div><label>صورة الغلاف</label><div class="row">${t.cover_path ? pimg(t.cover_path, 'thumb') : ''}<input id="f_cover" type="file" accept="image/*" style="flex:1"></div></div>
    </div>
    <div class="editor-section"><div class="row spread"><h3 style="margin:0">القياسات (كنترول × معاملة)</h3><button type="button" class="btn sm" id="addm">+ قياس</button></div>
      <p class="muted" style="font-size:14px">كل قياس ممكن يكون في مرحلة مختلفة، علشان توضح الفرق في كل مرحلة فسيولوجية.</p>
      <div id="mlist"></div></div>
    <div class="row" style="margin-top:20px"><button class="btn primary" type="submit">حفظ</button>${id ? `<button type="button" class="btn danger" id="del">حذف التجربة</button>` : ''}</div>
  </form>
  ${id ? `
  <section class="card editor-section" id="photos">
    <h3>الصور</h3>
    <div class="grid g3">
      <div><label for="p_files">اختار صور</label><input id="p_files" type="file" accept="image/*" multiple></div>
      <div><label for="p_kind">النوع</label><select id="p_kind">${Object.entries(KIND_LABEL).map(([k, v]) => `<option value="${k}" ${k === 'treated' ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label for="p_region">المنطقة</label><select id="p_region">${sel(cat.regions, t.region_id)}</select></div>
      <div><label for="p_stage">المرحلة</label><select id="p_stage">${sel(stagesOf(t.crop_id), t.stage_id, '—', stageLbl)}</select></div>
      <div><label for="p_cap">وصف</label><input id="p_cap"></div>
      <div><label for="p_pair">رقم المقارنة (صورة قبل + صورة بعد بنفس الرقم)</label><input id="p_pair" type="number" min="1"></div>
      <div style="align-self:end"><button class="btn primary" id="p_up" type="button">رفع</button></div>
    </div>
    <div class="photo-grid" style="margin-top:16px">${photos.map(p => `<div class="photo-item">${pimg(p.path)}<div class="pi-body"><b>${KIND_LABEL[p.kind]}${p.pair ? ' · مقارنة ' + p.pair : ''}</b> ${p.region_id ? '· ' + esc(byId(cat.regions, p.region_id)?.name) : ''} ${p.stage_id ? '· ' + esc(byId(cat.stages, p.stage_id)?.name) : ''}<div class="muted">${esc(p.caption || '')}</div>
      ${isAdmin() || p.created_by === S.session.user.id ? `<button class="btn sm danger" data-delp="${p.id}" data-path="${esc(p.path)}">حذف</button>` : ''}</div></div>`).join('') || '<p class="muted">لسه مفيش صور.</p>'}</div>
  </section>
  <section class="card editor-section" id="evals">
    <h3>التقييمات</h3>
    ${evals.map(e => `<div style="border-bottom:1px solid var(--line);padding:10px 0"><div class="row spread">${stars(e.rating)}<span class="muted" style="font-size:13px">${esc(e.author_name || '')} · ${fmtDate(e.created_at)} ${e.stage_id ? '· ' + esc(byId(cat.stages, e.stage_id)?.name) : ''} ${e.region_id ? '· ' + esc(byId(cat.regions, e.region_id)?.name) : ''}</span></div><p style="margin:4px 0">${nl(e.body)}</p>
      ${isAdmin() || e.author_id === S.session.user.id ? `<button class="btn sm danger" data-dele="${e.id}">حذف</button>` : ''}</div>`).join('')}
    <form id="ef" class="grid g3" style="margin-top:12px">
      <div><label for="e_rating">التقييم</label><select id="e_rating">${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${'★'.repeat(n)}</option>`).join('')}</select></div>
      <div><label for="e_stage">المرحلة</label><select id="e_stage">${sel(stagesOf(t.crop_id), t.stage_id, '—', stageLbl)}</select></div>
      <div><label for="e_region">المنطقة</label><select id="e_region">${sel(cat.regions, t.region_id)}</select></div>
      <div style="grid-column:1/-1"><label for="e_body">التقييم بالتفصيل *</label><textarea id="e_body" required></textarea></div>
      <div><button class="btn primary" type="submit">إضافة التقييم</button></div>
    </form>
  </section>` : '<p class="muted" style="margin-top:12px">بعد الحفظ هتقدر تضيف الصور والتقييمات.</p>'}`;

  // metrics editor
  const mrow = (m = {}) => `<div class="metric-edit" data-id="${m.id || ''}">
    <div><label>القياس</label><input class="m_metric" value="${esc(m.metric)}" placeholder="مثلاً: عدد الأزهار"></div>
    <div><label>الوحدة</label><input class="m_unit" value="${esc(m.unit)}"></div>
    <div><label>كنترول / قبل</label><input class="m_c" type="number" step="any" value="${m.control_value ?? ''}"></div>
    <div><label>معاملة</label><input class="m_t" type="number" step="any" value="${m.treated_value ?? ''}"></div>
    <div><label>المرحلة</label><select class="m_stage">${sel(stagesOf(t.crop_id), m.stage_id, 'نفس مرحلة التجربة', stageLbl)}</select></div>
    <div><label>اسم المقارنة</label><input class="m_cl" value="${esc(m.control_label)}" placeholder="الكنترول"></div>
    <div><label>اسم المعاملة</label><input class="m_tl" value="${esc(m.treated_label)}" placeholder="المعاملة"></div>
    <div><label>الأفضل</label><select class="m_hib"><option value="1">الأعلى</option><option value="0" ${m.higher_is_better === false ? 'selected' : ''}>الأقل</option></select></div>
    <button type="button" class="btn sm danger m_del" aria-label="حذف القياس">✕</button></div>`;
  const mlist = $('#mlist');
  if (mlist) {
    mlist.innerHTML = [...t.sc_trial_metrics].sort((a, b) => a.sort - b.sort || a.id - b.id).map(mrow).join('');
    $('#addm').onclick = () => mlist.insertAdjacentHTML('beforeend', mrow());
    mlist.onclick = e => { if (e.target.closest('.m_del')) e.target.closest('.metric-edit').remove(); };
    $('#f_crop').onchange = () => { const cid = +$('#f_crop').value || null; $('#f_stage').innerHTML = sel(stagesOf(cid), null, '—', stageLbl); };
  }
  const v = k => $('#f_' + k).value.trim() || null;
  $('#tf').onsubmit = async e => {
    e.preventDefault();
    const btn = $('#tf button[type=submit]'); btn.disabled = true;
    try {
      const row = { title: v('title'), crop_id: +v('crop') || null, product_id: +v('product') || null, stage_id: +v('stage') || null, region_id: +v('region') || null,
        season: v('season'), location: v('location'), farmer: v('farmer'), area: v('area'), start_date: v('start_date'), end_date: v('end_date'),
        rating: +v('rating') || null, status: v('status'), objective: v('objective'), treatment: v('treatment'), control_desc: v('control_desc'), summary: v('summary'), highlight: v('highlight'), video_url: v('video_url'),
        points: ($('#f_points').value || '').split('\n').map(x => x.trim()).filter(Boolean), results: v('results'), product2_id: +v('product2') || null,
        recommendations: ($('#f_recs').value || '').split('\n').map(x => x.trim()).filter(Boolean),
        conditions: ($('#f_conds').value || '').split('\n').map(x => x.trim()).filter(Boolean).map(x => { const i = x.indexOf(':'); return i > 0 ? [x.slice(0, i).trim(), x.slice(i + 1).trim()] : [x, '']; }) };
      const f = $('#f_cover').files[0];
      if (f) row.cover_path = await uploadImage(f, 'covers');
      let tid = id;
      if (id) { const { error } = await sb.from('sc_trials').update(row).eq('id', id); if (error) throw error; }
      else { const { data, error } = await sb.from('sc_trials').insert(row).select('id').single(); if (error) throw error; tid = data.id; }
      // metrics: replace set
      const rows = $$('.metric-edit', mlist).map((r, i) => ({ trial_id: tid, metric: $('.m_metric', r).value.trim(), unit: $('.m_unit', r).value.trim() || null,
        control_value: $('.m_c', r).value === '' ? null : +$('.m_c', r).value, treated_value: $('.m_t', r).value === '' ? null : +$('.m_t', r).value,
        stage_id: +$('.m_stage', r).value || null, control_label: $('.m_cl', r).value.trim() || null, treated_label: $('.m_tl', r).value.trim() || null, higher_is_better: $('.m_hib', r).value === '1', sort: i })).filter(r => r.metric);
      const del = await sb.from('sc_trial_metrics').delete().eq('trial_id', tid); if (del.error) throw del.error;
      if (rows.length) { const { error } = await sb.from('sc_trial_metrics').insert(rows); if (error) throw error; }
      toast('اتحفظت ✓');
      if (!id) location.hash = `#/edit/${tid}`; else route();
    } catch (err) { fail(err); } finally { btn.disabled = false; }
  };
  $('#del')?.addEventListener('click', async () => {
    if (!confirm('متأكد إنك عاوز تحذف التجربة دي بكل صورها وتقييماتها؟')) return;
    const paths = photos.map(p => p.path).concat(t.cover_path ? [t.cover_path] : []);
    const { error } = await sb.from('sc_trials').delete().eq('id', id); if (error) return fail(error);
    if (paths.length) await sb.storage.from(CFG.bucket).remove(paths);
    toast('اتحذفت'); location.hash = '#/';
  });
  if (!id) return;
  $('#p_up').onclick = async () => {
    const files = [...$('#p_files').files]; if (!files.length) return toast('اختار صور الأول');
    const b = $('#p_up'); b.disabled = true;
    try {
      for (const [i, f] of files.entries()) {
        b.textContent = `جاري الرفع ${i + 1}/${files.length}…`;
        const path = await uploadImage(f, `trials/${id}`);
        const { error } = await sb.from('sc_trial_photos').insert({ trial_id: id, path, kind: $('#p_kind').value, region_id: +$('#p_region').value || null, stage_id: +$('#p_stage').value || null, caption: $('#p_cap').value.trim() || null, pair: +$('#p_pair').value || null, sort: photos.length + i });
        if (error) throw error;
      }
      toast('الصور اترفعت ✓'); route();
    } catch (err) { fail(err); } finally { b.disabled = false; b.textContent = 'رفع'; }
  };
  $$('[data-delp]').forEach(b => b.onclick = async () => {
    if (!confirm('حذف الصورة؟')) return;
    const { error } = await sb.from('sc_trial_photos').delete().eq('id', b.dataset.delp); if (error) return fail(error);
    await sb.storage.from(CFG.bucket).remove([b.dataset.path]); route();
  });
  $$('[data-dele]').forEach(b => b.onclick = async () => {
    if (!confirm('حذف التقييم؟')) return;
    const { error } = await sb.from('sc_trial_evaluations').delete().eq('id', b.dataset.dele); if (error) return fail(error); route();
  });
  $('#ef').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.from('sc_trial_evaluations').insert({ trial_id: id, rating: +$('#e_rating').value, stage_id: +$('#e_stage').value || null, region_id: +$('#e_region').value || null, body: $('#e_body').value.trim(), author_name: S.profile?.full_name || S.session.user.email });
    if (error) return fail(error); toast('التقييم اتضاف ✓'); route();
  };
  if (params.get('tab') === 'eval') $('#evals')?.scrollIntoView({ behavior: 'smooth' });
}

/* ---------- admin ---------- */
const ADMIN = {
  crops: { title: 'المحاصيل', table: 'sc_crops', img: true, cols: [['name', 'الاسم *'], ['name_en', 'الاسم بالإنجليزي'], ['color', 'اللون', 'color'], ['sort', 'الترتيب', 'number'], ['description', 'الوصف', 'textarea']] },
  stages: { title: 'المراحل الفسيولوجية', table: 'sc_stages', cols: [['crop_id', 'المحصول', 'crop'], ['name', 'اسم المرحلة *'], ['sort', 'الترتيب', 'number'], ['description', 'الوصف', 'textarea']] },
  products: { title: 'المركبات', table: 'sc_products', img: true, cols: [['name', 'الاسم *'], ['name_en', 'الاسم بالإنجليزي'], ['category', 'النوع'], ['dose', 'المعدل'], ['sort', 'الترتيب', 'number'], ['composition', 'التركيب', 'textarea'], ['description', 'الوصف', 'textarea']] },
  regions: { title: 'المناطق', table: 'sc_regions', cols: [['name', 'المنطقة *'], ['governorate', 'المحافظة'], ['sort', 'الترتيب', 'number']] },
};
async function viewAdmin(tab = 'trials', params) {
  if (!isAdmin()) { app.innerHTML = '<div class="card">الصفحة دي للأدمن بس.</div>'; return; }
  const tabs = [['trials', 'التجارب'], ['crops', 'المحاصيل'], ['stages', 'المراحل'], ['products', 'المركبات'], ['regions', 'المناطق'], ['users', 'المستخدمين'], ['import', 'استيراد']];
  const head = `<h1>لوحة الإدارة</h1><div class="admin-tabs">${tabs.map(([k, l]) => `<a href="#/admin/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>`;
  if (tab === 'users') return adminUsers(head);
  if (tab === 'import') return adminImport(head);
  if (tab === 'trials') {
    const [cat, trials] = await Promise.all([loadCatalog(), loadTrials()]);
    app.innerHTML = head + `<div class="row spread" style="margin-bottom:12px"><span class="muted">${trials.length} تجربة</span><a class="btn primary" href="#/new">+ تجربة جديدة</a></div>
    <div class="table-wrap"><table class="list"><thead><tr><th>التجربة</th><th>المحصول</th><th>المركب</th><th>المنطقة</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${trials.map(t => `<tr><td><b>${esc(t.title)}</b></td><td>${esc(byId(cat.crops, t.crop_id)?.name || '')}</td><td>${esc(byId(cat.products, t.product_id)?.name || '')}</td><td>${esc(byId(cat.regions, t.region_id)?.name || '')}</td>
      <td>${t.status === 'draft' ? 'مسودة' : 'منشورة'}</td><td class="row"><a class="btn sm" href="#/trial/${t.id}">عرض</a><a class="btn sm" href="#/edit/${t.id}">تعديل</a></td></tr>`).join('')}</tbody></table></div>`;
    return;
  }
  const def = ADMIN[tab]; if (!def) return viewAdmin('trials');
  const cat = await loadCatalog(true);
  const { data: rows, error } = await sb.from(def.table).select('*').order('sort').order('id'); if (error) throw error;
  const editId = +params.get('id') || null, cur = rows.find(r => r.id === editId) || {};
  const input = ([k, l, type]) => {
    const val = cur[k] ?? (type === 'color' ? '#48a23f' : '');
    if (type === 'textarea') return `<div style="grid-column:1/-1"><label for="a_${k}">${l}</label><textarea id="a_${k}">${esc(val)}</textarea></div>`;
    if (type === 'crop') return `<div><label for="a_${k}">${l}</label><select id="a_${k}">${sel(cat.crops, cur[k], 'كل المحاصيل')}</select></div>`;
    return `<div><label for="a_${k}">${l}</label><input id="a_${k}" type="${type || 'text'}" value="${esc(val)}"></div>`;
  };
  app.innerHTML = head + `
  <form id="af" class="card"><h3>${editId ? 'تعديل' : 'إضافة'} — ${def.title}</h3><div class="grid g2">${def.cols.map(input).join('')}
    ${def.img ? `<div><label for="a_img">الصورة</label><div class="row">${cur.image_path ? pimg(cur.image_path, 'thumb') : ''}<input id="a_img" type="file" accept="image/*" style="flex:1"></div></div>` : ''}</div>
    <div class="row" style="margin-top:14px"><button class="btn primary" type="submit">${editId ? 'حفظ التعديل' : 'إضافة'}</button>${editId ? `<a class="btn" href="#/admin/${tab}">إلغاء</a>` : ''}</div></form>
  <div class="table-wrap" style="margin-top:18px"><table class="list"><thead><tr>${def.img ? '<th></th>' : ''}${def.cols.filter(c => c[2] !== 'textarea').map(c => `<th>${c[1].replace(' *', '')}</th>`).join('')}<th></th></tr></thead><tbody>
  ${rows.map(r => `<tr>${def.img ? `<td>${pimg(r.image_path, 'thumb')}</td>` : ''}${def.cols.filter(c => c[2] !== 'textarea').map(([k, , type]) => `<td>${type === 'color' ? `<span class="chip"><span class="dot" style="background:${esc(r[k])}"></span>${esc(r[k])}</span>` : type === 'crop' ? esc(byId(cat.crops, r[k])?.name || 'الكل') : esc(r[k])}</td>`).join('')}
    <td class="row"><a class="btn sm" href="#/admin/${tab}?id=${r.id}">تعديل</a><button class="btn sm danger" data-del="${r.id}">حذف</button></td></tr>`).join('')}</tbody></table></div>`;
  $('#af').onsubmit = async e => {
    e.preventDefault();
    const row = {};
    def.cols.forEach(([k, , type]) => { const x = $('#a_' + k).value.trim(); row[k] = type === 'number' ? (+x || 0) : type === 'crop' ? (+x || null) : (x || null); });
    if (!row.name) return toast('الاسم مطلوب');
    try {
      const f = def.img && $('#a_img').files[0]; if (f) row.image_path = await uploadImage(f, tab);
      const q = editId ? sb.from(def.table).update(row).eq('id', editId) : sb.from(def.table).insert(row);
      const { error } = await q; if (error) throw error;
      S.cat = null; toast('اتحفظ ✓'); location.hash = `#/admin/${tab}`; if (!editId) route();
    } catch (err) { fail(err); }
  };
  $$('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('متأكد من الحذف؟ التجارب المرتبطة هتفضل موجودة بس من غير الربط ده.')) return;
    const { error } = await sb.from(def.table).delete().eq('id', b.dataset.del); if (error) return fail(error);
    S.cat = null; route();
  });
}
async function adminImport(head) {
  app.innerHTML = head + `<div class="card">
    <h3>استيراد تجارب من فولدر</h3>
    <p class="muted">اختار فولدر <b>trials-import</b> اللي فيه ملف manifest.json وفولدر الصور. الاستيراد بيحدّث التجارب الموجودة بنفس الكود من غير ما يكررها، وبيرفع الصور بشكل خاص (مش عامة).</p>
    <input id="imp_dir" type="file" webkitdirectory directory multiple>
    <div class="row" style="margin-top:12px"><button class="btn primary" id="imp_go" type="button">ابدأ الاستيراد</button></div>
    <pre id="imp_log" class="imp-log" aria-live="polite"></pre></div>`;
  const log = m => { const el = $('#imp_log'); el.textContent += m + '\n'; el.scrollTop = el.scrollHeight; };
  $('#imp_go').onclick = async () => {
    const files = [...$('#imp_dir').files]; const mf = files.find(f => /(^|\/)manifest\.json$/.test(f.webkitRelativePath || f.name));
    if (!mf) return toast('مش لاقي manifest.json في الفولدر');
    const btn = $('#imp_go'); btn.disabled = true; $('#imp_log').textContent = '';
    try {
      const M = JSON.parse(await mf.text());
      const ok = r => { if (r.error) throw r.error; return r.data; };
      log('المحاصيل…'); const crops = ok(await sb.from('sc_crops').upsert(M.crops, { onConflict: 'ext_id' }).select('id,ext_id'));
      log('المركبات…'); const prods = ok(await sb.from('sc_products').upsert(M.products, { onConflict: 'ext_id' }).select('id,ext_id'));
      const ensure = async (table, items, key) => {
        const have = ok(await sb.from(table).select('id,name' + (table === 'sc_stages' ? ',crop_id' : '')));
        const miss = items.filter(x => !have.some(h => h.name === x.name && (table !== 'sc_stages' || h.crop_id == null)));
        if (miss.length) have.push(...ok(await sb.from(table).insert(miss).select('id,name')));
        return n => have.find(h => h.name === n)?.id ?? null;
      };
      log('المراحل والمناطق…'); const stg = await ensure('sc_stages', M.stages), rgn = await ensure('sc_regions', M.regions);
      const cid = x => crops.find(c => c.ext_id === x)?.id ?? null, pid = x => prods.find(c => c.ext_id === x)?.id ?? null;
      const rows = M.trials.map(t => ({ ext_id: t.ext_id, title: t.title, crop_id: cid(t.crop), product_id: pid(t.product), product2_id: pid(t.product2), stage_id: stg(t.stage), region_id: rgn(t.region),
        season: t.season ?? null, location: t.location ?? null, farmer: t.farmer ?? null, area: t.area ?? null, start_date: t.start_date ?? null, end_date: t.end_date ?? null,
        objective: t.objective ?? null, treatment: t.treatment ?? null, control_desc: t.control_desc ?? null, summary: t.summary ?? null, highlight: t.highlight ?? null, results: t.results ?? null,
        points: t.points ?? null, recommendations: t.recommendations ?? null, conditions: t.conditions ?? null, video_url: t.video_url ?? null, status: t.status || 'published', created_at: t.created_at }));
      log(`التجارب (${rows.length})…`); const tr = ok(await sb.from('sc_trials').upsert(rows, { onConflict: 'ext_id' }).select('id,ext_id'));
      const tid = x => tr.find(t => t.ext_id === x).id, ids = tr.map(t => t.id);
      ok(await sb.from('sc_trial_photos').delete().in('trial_id', ids)); ok(await sb.from('sc_trial_metrics').delete().in('trial_id', ids));
      const ph = M.trials.flatMap(t => t.photos.map(p => ({ trial_id: tid(t.ext_id), path: p.path, kind: p.kind, caption: p.caption, pair: p.pair, sort: p.sort, region_id: rgn(t.region), stage_id: stg(t.stage) })));
      const me = M.trials.flatMap(t => t.metrics.map(m => ({ ...m, trial_id: tid(t.ext_id) })));
      log(`الصور (${ph.length}) والقياسات (${me.length})…`);
      for (let i = 0; i < ph.length; i += 200) ok(await sb.from('sc_trial_photos').insert(ph.slice(i, i + 200)));
      if (me.length) ok(await sb.from('sc_trial_metrics').insert(me));
      const up = files.filter(f => f !== mf && /\.(webp|jpe?g|png)$/i.test(f.name));
      let done = 0, skip = 0, bad = 0;
      const one = async f => {
        const path = (f.webkitRelativePath || f.name).split('/').slice(1).join('/');
        const { error } = await sb.storage.from(CFG.bucket).upload(path, f, { contentType: f.type || 'image/webp' });
        if (error) { if (/exist|duplicate/i.test(error.message)) skip++; else { bad++; log('✗ ' + path + ': ' + error.message); } } else done++;
        btn.textContent = `رفع الصور ${done + skip + bad}/${up.length}`;
      };
      for (let i = 0; i < up.length; i += 4) await Promise.all(up.slice(i, i + 4).map(one));
      log(`✓ خلص: ${tr.length} تجربة، ${done} صورة اترفعت${skip ? `، ${skip} كانت موجودة` : ''}${bad ? `، ${bad} فشلت` : ''}.`);
      S.cat = null; toast('الاستيراد خلص ✓');
    } catch (e) { log('✗ ' + (e.message || e)); fail(e); } finally { btn.disabled = false; btn.textContent = 'ابدأ الاستيراد'; }
  };
}
async function adminUsers(head) {
  const { data, error } = await sb.from('sc_profiles').select('*').order('created_at', { ascending: false }); if (error) throw error;
  const pending = data.filter(u => u.role === 'pending').length;
  app.innerHTML = head + `${pending ? `<div class="notice">فيه ${pending} حساب مستني موافقتك.</div>` : ''}
  <p class="muted">المستخدمين بيعملوا حساب من صفحة الدخول، وبعدين انت تحدد صلاحية كل واحد هنا.</p>
  <div class="table-wrap"><table class="list"><thead><tr><th>الاسم</th><th>الإيميل</th><th>الصلاحية</th><th>تاريخ التسجيل</th></tr></thead><tbody>
  ${data.map(u => `<tr><td>${esc(u.full_name)}</td><td dir="ltr" style="text-align:end">${esc(u.email)}</td><td>
    <select data-uid="${u.id}" ${u.id === S.session.user.id ? 'disabled' : ''} style="width:auto">${Object.entries(ROLE_LABEL).map(([k, l]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
    <td>${fmtDate(u.created_at)}</td></tr>`).join('')}</tbody></table></div>`;
  $$('[data-uid]').forEach(s => s.onchange = async () => {
    const { error } = await sb.from('sc_profiles').update({ role: s.value }).eq('id', s.dataset.uid);
    if (error) return fail(error); toast('الصلاحية اتغيرت ✓');
  });
}

/* ---------- router ---------- */
async function route() {
  S.cleanup?.(); S.cleanup = null;
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  renderChrome();
  if (!S.session) return viewLogin();
  if (!canView()) return viewPending();
  app.innerHTML = '<div class="loading">جاري التحميل…</div>';
  window.scrollTo(0, 0);
  try {
    if (!parts.length) return await viewHome(params);
    switch (parts[0]) {
      case 'trial': return await viewTrial(+parts[1]);
      case 'matrix': return await viewMatrix();
      case 'catalog': return await viewCatalog();
      case 'new': return await viewEdit(null, params);
      case 'edit': return await viewEdit(+parts[1], params);
      case 'admin': return await viewAdmin(parts[1], params);
      default: return await viewHome(params);
    }
  } catch (e) { fail(e); app.innerHTML = `<div class="card">حصل خطأ في التحميل. جرّب تحدّث الصفحة.</div>`; }
}
window.addEventListener('hashchange', route);
(async () => {
  const { data } = await sb.auth.getSession();
  S.session = data.session; await loadProfile(); route();
})();
})();
