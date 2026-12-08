// ---------- tiny helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'حصل خطأ');
  return data;
}

let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), 2800);
}

const pad = n => String(n).padStart(2, '0');
const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const mins = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
function fmt(hm) { // 24h -> 12h with Arabic period
  const [h, m] = hm.split(':').map(Number);
  return `${(h % 12) || 12}:${pad(m)} ${h < 12 ? 'ص' : 'م'}`;
}
function inText(diff) {
  if (diff <= 0) return 'دلوقتي';
  if (diff < 60) return `بعد ${diff} دقيقة`;
  const h = Math.floor(diff / 60), m = diff % 60;
  return `بعد ${h} ساعة${m ? ` و${m} دقيقة` : ''}`;
}

// ---------- state ----------
const state = { user: null, stations: [], pending: 0 };
const stationName = id => state.stations.find(s => s.id === id)?.name ?? '—';
const isAdmin = () => state.user?.role === 'super_admin';
const canShuttle = () => isAdmin() || state.user?.shuttle_access;

async function refreshMe() {
  state.user = (await api('/me')).user;
  state.pending = isAdmin() ? (await api('/admin/requests?status=pending')).length : 0;
}

// Line icons (stroke = currentColor), Places-style menu.
const ICON = {
  board: '<path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  bus: '<rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 10h16M8 21v-4M16 21v-4M8 14h.01M16 14h.01"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/>',
  login: '<path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  out: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>',
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

function renderNav() {
  const r = location.hash || '#/';
  const link = (href, ic, text, extra = '') =>
    `<a href="${href}" ${r === href || (href === '#/' && !routes[r]) ? 'aria-current="page"' : ''}>${icon(ic)}<span>${text}</span>${extra}</a>`;
  $('#nav').innerHTML = [
    link('#/', 'board', 'المواعيد'),
    state.user && link('#/submit', 'plus', isAdmin() ? 'إضافة معاد' : 'سجّل معاد'),
    state.user && !isAdmin() && link('#/mine', 'list', 'طلباتي'),
    canShuttle() && link('#/shuttle', 'bus', 'شاتل الجامعة'),
    isAdmin() && `<div class="nav-sec">الإدارة</div>` + link('#/admin', 'shield', 'لوحة الإدارة', state.pending ? `<b class="cnt">${state.pending}</b>` : ''),
    !state.user && link('#/login', 'login', 'تسجيل الدخول'),
  ].filter(Boolean).join('');
  $('#me').innerHTML = state.user ? `<div class="me-card">
      <span class="av">${esc(state.user.name.trim()[0] || '؟')}</span>
      <div class="who"><b>${esc(state.user.name)}</b><small>${isAdmin() ? 'Super Admin' : '@' + esc(state.user.username)}</small></div>
      <button class="icon-btn" id="logout" title="خروج" aria-label="خروج">${icon('out')}</button></div>` : '';
  $('#logout')?.addEventListener('click', async () => {
    await api('/auth/logout', { body: {} });
    await refreshMe(); location.hash = '#/'; route();
  });
}

// Station sort number tells the line (see db.js).
const LINES = [['الخط الرئيسي (عدلي منصور ← بدر)', 0, 100], ['فرع العاشر من رمضان', 100, 200], ['فرع العاصمة الإدارية', 200, Infinity]];
// counts: optional {stationId: number of times}; stations with 0 get a "no times yet" label.
const stationOptions = (selected, except, counts) => LINES.map(([label, lo, hi]) => {
  const opts = state.stations.filter(s => s.id !== except && s.sort >= lo && s.sort < hi)
    .map(s => `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${esc(s.name)}${counts && !counts[s.id] ? ' — لسه مفيش مواعيد' : ''}</option>`).join('');
  return opts && `<optgroup label="${label}">${opts}</optgroup>`;
}).join('');

// Extra info from official LRT posters, keyed by "from|toward" station names.
const ROUTE_INFO = {
  'عدلي منصور|مدينة الفنون والثقافة': {
    title: 'زمن التقاطر (الفاصل بين القطارات)',
    headways: [
      ['6:00 ص – 10:24 ص', 'كل 8 دقايق', 'فترة الذروة، مع بعض الفواصل 14–20 دقيقة'],
      ['11:00 ص – 2:00 م', 'كل 20 دقيقة', 'فترة الظهيرة'],
      ['2:20 م – 4:44 م', 'كل 8 دقايق', 'فترة ما بعد الظهر'],
      ['5:00 م – 8:20 م', 'كل 20 دقيقة', 'الفترة المسائية'],
      ['8:45 م – 11:15 م', 'كل 25–30 دقيقة', 'متأخر بالليل'],
    ],
    notes: [
      'دي مواعيد القيام من محطة عدلي منصور (أول الخط) في اتجاه الفنون والثقافة.',
      'أول قطار 6:00 ص وآخر قطار 11:15 م.',
      'المواعيد ممكن تتغير حسب ظروف التشغيل، تابع الإعلانات الرسمية.',
    ],
  },
};

// ---------- HOME: departure board ----------
let tick;
async function home() {
  const trips = await api('/trips');
  const saved = JSON.parse(localStorage.getItem('route') || '{}');
  let from = state.stations.some(s => s.id === saved.from) ? saved.from : state.stations[0]?.id;
  let to = state.stations.some(s => s.id === saved.to && s.id !== from) ? saved.to : state.stations.find(s => s.id !== from)?.id;
  let shuttle = null;
  if (canShuttle()) shuttle = await api('/shuttle').catch(() => null);

  view.innerHTML = `
    <h1>القطار الجاي امتى؟</h1>
    <p class="sub">اختار محطتك والاتجاه، وهنقولك أقرب قطار ومعاد تحركه.</p>
    <div class="panel picker">
      <div><label>أنا في محطة</label><select id="from"></select></div>
      <button class="swap" id="swap" title="اعكس الاتجاه">⇄</button>
      <div><label>رايح ناحية</label><select id="to"></select></div>
    </div>
    <div class="board">
      <div class="board-head"><span id="routeTitle"></span><span class="clock" id="clock"></span></div>
      <div id="next"></div>
      <ul class="times" id="times"></ul>
    </div>
    <div id="routeInfo"></div>
    <div id="shuttleBox"></div>
    <div class="panel"><h2>كل المحطات</h2><div id="allStations"></div></div>
    ${state.user ? '' : `<div class="panel"><b>بتركب LRT كل يوم؟</b> <span class="note">اعمل حساب وابعت المواعيد اللي بتشوفها، ولما تتراجع هتظهر للكل.</span>
      <div style="margin-top:10px"><a class="btn primary" href="#/register" style="display:inline-flex;align-items:center;text-decoration:none">اعمل حساب</a></div></div>`}`;

  const fromSel = $('#from'), toSel = $('#to');
  const counts = {}, pairCounts = {};
  trips.forEach(t => { counts[t.station_id] = (counts[t.station_id] || 0) + 1; pairCounts[`${t.station_id}-${t.toward_id}`] = (pairCounts[`${t.station_id}-${t.toward_id}`] || 0) + 1; });
  const toCounts = Object.fromEntries(state.stations.map(s => [s.id, pairCounts[`${from}-${s.id}`] || 0]));
  $('#allStations').innerHTML = LINES.map(([label, lo, hi]) => {
    const list = state.stations.filter(s => s.sort >= lo && s.sort < hi);
    return list.length ? `<div class="line-group"><div class="note">${label}</div><div class="stations">${list.map(s =>
      `<button class="st ${counts[s.id] ? '' : 'none'}" data-st="${s.id}"><b>${esc(s.name)}</b><span>${counts[s.id] ? `${counts[s.id]} معاد` : 'لسه مفيش أي مواعيد'}</span></button>`).join('')}</div></div>` : '';
  }).join('');
  $('#allStations').querySelectorAll('[data-st]').forEach(b => b.onclick = () => {
    from = +b.dataset.st; if (to === from) to = state.stations.find(s => s.id !== from)?.id;
    draw(); scrollToNext(); window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  function draw() {
    Object.assign(toCounts, Object.fromEntries(state.stations.map(s => [s.id, pairCounts[`${from}-${s.id}`] || 0])));
    fromSel.innerHTML = stationOptions(from, undefined, counts);
    toSel.innerHTML = stationOptions(to, from, toCounts);
    localStorage.setItem('route', JSON.stringify({ from, to }));
    $('#routeTitle').textContent = `${stationName(from)} ← ناحية ${stationName(to)}`;
    const info = ROUTE_INFO[`${stationName(from)}|${stationName(to)}`];
    $('#routeInfo').innerHTML = info ? `<div class="panel"><h2>⏱ ${info.title}</h2>
      <table class="list">${info.headways.map(([when, every, desc]) => `<tr><td class="t">${when}</td><td><b style="color:var(--amber)">${every}</b></td><td class="note">${desc}</td></tr>`).join('')}</table>
      <ul class="note" style="margin:12px 0 0;padding-inline-start:18px">${info.notes.map(n => `<li>${n}</li>`).join('')}</ul></div>` : '';
    const list = trips.filter(t => t.station_id === from && t.toward_id === to).sort((a, b) => a.depart.localeCompare(b.depart));
    const now = mins(nowHM());
    const nextIdx = list.findIndex(t => mins(t.depart) >= now);
    $('#clock').textContent = fmt(nowHM());

    if (!list.length) {
      $('#next').innerHTML = `<div class="empty">${counts[from] ? 'لسه مفيش مواعيد متسجلة للاتجاه ده من المحطة دي.' : `لسه مفيش أي مواعيد لمحطة ${esc(stationName(from))}.`}${state.user ? ' <a href="#/submit">سجّل أول معاد</a>' : ''}</div>`;
      $('#times').innerHTML = ''; return;
    }
    if (nextIdx === -1) {
      $('#next').innerHTML = `<div class="next"><div><div class="label">خلاص النهارده</div>
        <div class="count">آخر قطار كان ${fmt(list.at(-1).depart)}</div>
        <div class="meta">أول قطار بكرة ${fmt(list[0].depart)}</div></div></div>`;
    } else {
      const n = list[nextIdx], diff = mins(n.depart) - now, after = list[nextIdx + 1];
      $('#next').innerHTML = `<div class="next">
        <div><div class="label">القطار الجاي بيتحرك</div><div class="big">${fmt(n.depart).replace(/ (ص|م)$/, ' <small>$1</small>')}</div></div>
        <div><div class="count ${diff <= 10 ? 'soon' : ''}">${inText(diff)}</div>
          <div class="meta">بيوصل المحطة ${fmt(n.arrive)}${n.depart !== n.arrive ? ` · بيقف ${mins(n.depart) - mins(n.arrive)} د` : ''}</div>
          ${after ? `<div class="meta">اللي بعده ${fmt(after.depart)} (بعد ${mins(after.depart) - mins(n.depart)} دقيقة منه)</div>` : '<div class="meta">ده آخر قطار النهارده</div>'}</div></div>`;
    }
    $('#times').innerHTML = `<li class="hdr"><span>وصول</span><span>تحرك</span><span>ملاحظة</span><span></span></li>` +
      list.map((t, i) => `<li class="${i === nextIdx ? 'is-next' : mins(t.depart) < now ? 'past' : ''}">
        <span class="t">${fmt(t.arrive)}</span><span class="t dep">${fmt(t.depart)}</span>
        <span class="note">${esc(t.note)}</span>
        <span class="pill">${i === nextIdx ? 'الجاي' : mins(t.depart) < now ? 'فات' : ''}</span></li>`).join('');
  }
  let scrolledFor = '';
  const scrollToNext = () => {
    const key = `${from}-${to}`, row = $('#times .is-next');
    if (row && scrolledFor !== key) { scrolledFor = key; const ul = $('#times'); ul.scrollTop = row.offsetTop - ul.offsetTop - 40; }
  };
  fromSel.onchange = () => { from = +fromSel.value; if (to === from) to = state.stations.find(s => s.id !== from)?.id; draw(); scrollToNext(); };
  toSel.onchange = () => { to = +toSel.value; draw(); scrollToNext(); };
  $('#swap').onclick = () => { [from, to] = [to, from]; draw(); scrollToNext(); };
  draw(); scrollToNext();
  if (shuttle) $('#shuttleBox').innerHTML = shuttlePanels(shuttle, false);
  clearInterval(tick); tick = setInterval(() => {
    if (!document.body.contains(fromSel)) return clearInterval(tick);
    draw(); if (shuttle) $('#shuttleBox').innerHTML = shuttlePanels(shuttle, false);
  }, 30e3);
}

// ---------- SHUTTLE ----------
function shuttlePanels(rows, editable) {
  const now = mins(nowHM());
  const col = (dir, title) => {
    const list = rows.filter(r => r.direction === dir);
    const nextId = list.find(r => mins(r.time) >= now)?.id;
    return `<div class="panel"><h2>${title}</h2><div class="chips">${list.map(r =>
      `<span class="chip ${r.id === nextId ? 'is-next' : mins(r.time) < now ? 'past' : ''}">${fmt(r.time)}${editable ? `<button data-del="${r.id}" title="حذف">✕</button>` : ''}</span>`
    ).join('') || '<span class="note">مفيش مواعيد</span>'}</div>
    ${!editable && nextId ? `<p class="note" style="margin:10px 0 0">الجاي: ${fmt(list.find(r => r.id === nextId).time)} — ${inText(mins(list.find(r => r.id === nextId).time) - now)}</p>` : ''}</div>`;
  };
  return `<div class="grid2">${col('to_uni', '🚌 من محطة المعرفة للجامعة')}${col('from_uni', '🚌 من الجامعة لمحطة المعرفة')}</div>`;
}

async function shuttlePage() {
  if (!canShuttle()) return denied();
  const rows = await api('/shuttle');
  view.innerHTML = `<h1>شاتل الجامعة</h1><p class="sub">باص الجامعة من وإلى محطة مدينة المعرفة.</p>${shuttlePanels(rows, false)}`;
}

// ---------- SUBMIT ----------
async function submit() {
  if (!state.user) return (location.hash = '#/login');
  const saved = JSON.parse(localStorage.getItem('route') || '{}');
  const from = saved.from ?? state.stations[0]?.id;
  const to = saved.to ?? state.stations[1]?.id;
  view.innerHTML = `
    <h1>${isAdmin() ? 'إضافة معاد رسمي' : 'سجّل معاد قطار'}</h1>
    <p class="sub">${isAdmin() ? 'المعاد هيتضاف على طول للجدول.' : 'وانت في المحطة سجّل القطار وصل امتى واتحرك امتى. الأدمن هيراجعه ويضيفه للجدول.'}</p>
    <form class="panel" id="f" style="max-width:560px">
      <div class="grid2">
        <div class="field"><label>المحطة اللي ركبت منها</label><select name="station_id">${stationOptions(from)}</select></div>
        <div class="field"><label>الاتجاه (رايح ناحية)</label><select name="toward_id">${stationOptions(to)}</select></div>
      </div>
      <div class="grid2">
        <div class="field"><label>وصل المحطة الساعة</label><div class="row"><input type="time" name="arrive" required><button type="button" class="btn now" data-now="arrive">دلوقتي</button></div></div>
        <div class="field"><label>اتحرك الساعة</label><div class="row"><input type="time" name="depart" required><button type="button" class="btn now" data-now="depart">دلوقتي</button></div></div>
      </div>
      ${isAdmin() ? '' : `<div class="field"><label>التاريخ</label><input type="date" name="ride_date" value="${today()}"></div>`}
      <div class="field"><label>ملاحظة (اختياري)</label><input name="note" maxlength="200" placeholder="مثلاً: أيام الجمعة بس، أو اتأخر شوية"></div>
      <div class="err" id="err"></div>
      <button class="btn primary">${isAdmin() ? 'أضف للجدول' : 'ابعت للمراجعة'}</button>
    </form>`;
  const f = $('#f');
  f.querySelectorAll('[data-now]').forEach(b => b.onclick = () => {
    f[b.dataset.now].value = nowHM();
    if (b.dataset.now === 'arrive' && !f.depart.value) f.depart.value = nowHM();
  });
  f.arrive.onchange = () => { if (!f.depart.value || f.depart.value < f.arrive.value) f.depart.value = f.arrive.value; };
  f.onsubmit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(f));
    try {
      await api(isAdmin() ? '/trips' : '/requests', { body });
      localStorage.setItem('route', JSON.stringify({ from: +body.station_id, to: +body.toward_id }));
      toast(isAdmin() ? 'اتضاف للجدول ✓' : 'اتبعت للمراجعة ✓ شكراً!');
      f.arrive.value = f.depart.value = ''; f.note.value = '';
    } catch (err) { $('#err').textContent = err.message; }
  };
}

// ---------- MY REQUESTS ----------
const statusText = { pending: 'مستني مراجعة', approved: 'اتقبل', rejected: 'اترفض' };
async function mine() {
  if (!state.user) return (location.hash = '#/login');
  const rows = await api('/requests/mine');
  view.innerHTML = `<h1>طلباتي</h1><p class="sub">المواعيد اللي بعتها وحالتها.</p>
    <div class="panel scroll">${rows.length ? `<table class="list"><tr><th>المحطة</th><th>ناحية</th><th>وصول</th><th>تحرك</th><th>التاريخ</th><th>الحالة</th></tr>
    ${rows.map(r => `<tr><td>${esc(stationName(r.station_id))}</td><td>${esc(stationName(r.toward_id))}</td>
      <td class="t">${fmt(r.arrive)}</td><td class="t">${fmt(r.depart)}</td><td class="note">${esc(r.ride_date)}</td>
      <td><span class="pill ${r.status}">${statusText[r.status]}</span>${r.admin_note ? `<div class="note">${esc(r.admin_note)}</div>` : ''}</td></tr>`).join('')}
    </table>` : '<div class="empty">لسه مبعتش أي معاد. <a href="#/submit">سجّل معاد</a></div>'}</div>`;
}

// ---------- ADMIN ----------
let adminTab = 'requests';
async function adminPage() {
  if (!isAdmin()) return denied();
  const tabs = { requests: 'الطلبات', trips: 'الجدول الرسمي', stations: 'المحطات', users: 'المستخدمين', shuttle: 'الشاتل' };
  view.innerHTML = `<h1>لوحة الإدارة</h1><p class="sub">راجع الطلبات وظبط المواعيد والصلاحيات.</p>
    <div class="tabs">${Object.entries(tabs).map(([k, v]) => `<button data-tab="${k}" class="${k === adminTab ? 'active' : ''}">${v}${k === 'requests' && state.pending ? ` <span class="badge">${state.pending}</span>` : ''}</button>`).join('')}</div>
    <div id="tab"></div>`;
  view.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { adminTab = b.dataset.tab; adminPage(); });
  await ({ requests: adminRequests, trips: adminTrips, stations: adminStations, users: adminUsers, shuttle: adminShuttle })[adminTab]($('#tab'));
}

async function adminRequests(el, status = 'pending') {
  const rows = await api('/admin/requests?status=' + status);
  el.innerHTML = `<div class="tabs">${['pending', 'approved', 'rejected'].map(s => `<button data-st="${s}" class="${s === status ? 'active' : ''}">${statusText[s]}</button>`).join('')}</div>
    <div class="panel scroll">${rows.length ? `<table class="list"><tr><th>من</th><th>المحطة ← ناحية</th><th>وصول</th><th>تحرك</th><th>ملاحظة</th><th></th></tr>
    ${rows.map(r => `<tr data-id="${r.id}">
      <td>${esc(r.user_name)}<div class="note">@${esc(r.username)} · ${esc(r.ride_date)}</div></td>
      <td>${esc(stationName(r.station_id))} ← ${esc(stationName(r.toward_id))}</td>
      ${status === 'pending'
        ? `<td><input type="time" name="arrive" value="${r.arrive}"></td><td><input type="time" name="depart" value="${r.depart}"></td>`
        : `<td class="t">${fmt(r.arrive)}</td><td class="t">${fmt(r.depart)}</td>`}
      <td class="note">${esc(r.note)}${r.admin_note ? `<div>${esc(r.admin_note)}</div>` : ''}</td>
      <td>${status === 'pending' ? `<div class="actions"><button class="btn sm ok" data-act="approve">قبول</button><button class="btn sm danger" data-act="reject">رفض</button></div>` : ''}</td>
    </tr>`).join('')}</table>` : '<div class="empty">مفيش طلبات هنا.</div>'}</div>`;
  el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => adminRequests(el, b.dataset.st));
  el.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const tr = b.closest('tr'), id = tr.dataset.id;
    try {
      if (b.dataset.act === 'approve') {
        const r = await api(`/admin/requests/${id}/approve`, { body: { arrive: tr.querySelector('[name=arrive]').value, depart: tr.querySelector('[name=depart]').value } });
        toast(r.duplicate ? 'المعاد كان موجود أصلاً — اتقفل الطلب' : 'اتضاف للجدول ✓');
      } else {
        const note = prompt('سبب الرفض (اختياري):');
        if (note === null) return;
        await api(`/admin/requests/${id}/reject`, { body: { admin_note: note } });
        toast('اترفض');
      }
      state.pending = Math.max(0, state.pending - 1); renderNav(); adminPage();
    } catch (e) { toast(e.message, true); }
  });
}

async function adminTrips(el) {
  const trips = await api('/trips');
  const groups = {};
  trips.forEach(t => (groups[`${t.station_id}-${t.toward_id}`] ??= []).push(t));
  el.innerHTML = `<p class="note">تقدر تعدل الأوقات مباشرة وتدوس حفظ. لإضافة معاد جديد روح <a href="#/submit">إضافة معاد</a>.</p>` +
    (Object.keys(groups).length ? Object.values(groups).map(list => `<div class="panel scroll"><h2>${esc(stationName(list[0].station_id))} ← ناحية ${esc(stationName(list[0].toward_id))} <span class="pill">${list.length}</span></h2>
      <table class="list"><tr><th>وصول</th><th>تحرك</th><th>ملاحظة</th><th></th></tr>
      ${list.map(t => `<tr data-id="${t.id}" data-st="${t.station_id}" data-to="${t.toward_id}">
        <td><input type="time" name="arrive" value="${t.arrive}"></td><td><input type="time" name="depart" value="${t.depart}"></td>
        <td><input name="note" value="${esc(t.note)}" style="height:34px"></td>
        <td><div class="actions"><button class="btn sm ok" data-act="save">حفظ</button><button class="btn sm danger" data-act="del">حذف</button></div></td></tr>`).join('')}
      </table></div>`).join('') : '<div class="panel empty">الجدول فاضي.</div>');
  el.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const tr = b.closest('tr'), id = tr.dataset.id;
    try {
      if (b.dataset.act === 'del') {
        if (!confirm('تحذف المعاد ده؟')) return;
        await api('/trips/' + id, { method: 'DELETE' }); toast('اتحذف'); adminTrips(el);
      } else {
        await api('/trips/' + id, { method: 'PUT', body: { station_id: tr.dataset.st, toward_id: tr.dataset.to,
          arrive: tr.querySelector('[name=arrive]').value, depart: tr.querySelector('[name=depart]').value, note: tr.querySelector('[name=note]').value } });
        toast('اتحفظ ✓');
      }
    } catch (e) { toast(e.message, true); }
  });
}

async function adminStations(el) {
  el.innerHTML = `<div class="panel"><h2>المحطات</h2>
    <table class="list"><tr><th>الترتيب</th><th>الاسم</th><th></th></tr>
    ${state.stations.map(s => `<tr><td class="t">${s.sort}</td><td>${esc(s.name)}</td>
      <td><div class="actions"><button class="btn sm danger" data-del="${s.id}">حذف</button></div></td></tr>`).join('')}</table>
    <form id="add" class="row" style="margin-top:14px"><input name="name" placeholder="اسم محطة جديدة" required><input name="sort" type="number" placeholder="الترتيب" style="max-width:110px"><button class="btn primary" style="flex:0">إضافة</button></form>
    <p class="note">حذف محطة بيحذف كل مواعيدها.</p></div>`;
  const reload = async () => { state.stations = await api('/stations'); adminStations(el); };
  $('#add', el).onsubmit = async e => {
    e.preventDefault();
    try { await api('/stations', { body: Object.fromEntries(new FormData(e.target)) }); toast('اتضافت ✓'); reload(); }
    catch (err) { toast(err.message, true); }
  };
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('تحذف المحطة وكل مواعيدها؟')) return;
    await api('/stations/' + b.dataset.del, { method: 'DELETE' }); toast('اتحذفت'); reload();
  });
}

async function adminUsers(el) {
  const users = await api('/admin/users');
  el.innerHTML = `<div class="panel scroll"><h2>المستخدمين <span class="pill">${users.length}</span></h2>
    <table class="list"><tr><th>الاسم</th><th>الدور</th><th>يشوف الشاتل</th></tr>
    ${users.map(u => `<tr data-id="${u.id}"><td>${esc(u.name)}<div class="note">@${esc(u.username)}</div></td>
      <td><select name="role" ${u.id === state.user.id ? 'disabled' : ''}>
        <option value="user" ${u.role === 'user' ? 'selected' : ''}>مستخدم</option>
        <option value="super_admin" ${u.role === 'super_admin' ? 'selected' : ''}>سوبر أدمن</option></select></td>
      <td><input type="checkbox" name="shuttle" ${u.shuttle_access || u.role === 'super_admin' ? 'checked' : ''} ${u.role === 'super_admin' ? 'disabled' : ''} style="width:20px;height:20px"></td></tr>`).join('')}
    </table></div>`;
  el.querySelectorAll('tr[data-id]').forEach(tr => {
    const id = tr.dataset.id;
    tr.querySelector('[name=role]').onchange = async e => {
      try { await api('/admin/users/' + id, { method: 'PATCH', body: { role: e.target.value } }); toast('اتغير ✓'); adminUsers(el); }
      catch (err) { toast(err.message, true); }
    };
    tr.querySelector('[name=shuttle]').onchange = async e => {
      try { await api('/admin/users/' + id, { method: 'PATCH', body: { shuttle_access: e.target.checked } }); toast(e.target.checked ? 'يقدر يشوف الشاتل ✓' : 'اتشالت الصلاحية'); }
      catch (err) { toast(err.message, true); }
    };
  });
}

async function adminShuttle(el) {
  const rows = await api('/shuttle');
  el.innerHTML = shuttlePanels(rows, true) + `<form class="panel row" id="add">
    <select name="direction"><option value="to_uni">من المحطة للجامعة</option><option value="from_uni">من الجامعة للمحطة</option></select>
    <input type="time" name="time" required><button class="btn primary" style="flex:0">إضافة</button></form>
    <p class="note">مواعيد الشاتل بتظهر بس للسوبر أدمن واللي إديته صلاحية من تاب المستخدمين.</p>`;
  $('#add', el).onsubmit = async e => {
    e.preventDefault();
    try { await api('/shuttle', { body: Object.fromEntries(new FormData(e.target)) }); toast('اتضاف ✓'); adminShuttle(el); }
    catch (err) { toast(err.message, true); }
  };
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    await api('/shuttle/' + b.dataset.del, { method: 'DELETE' }); adminShuttle(el);
  });
}

// ---------- AUTH ----------
function authPage(mode) {
  const reg = mode === 'register';
  view.innerHTML = `<form class="panel auth" id="f">
    <h1>${reg ? 'حساب جديد' : 'تسجيل الدخول'}</h1>
    <p class="sub">${reg ? 'عشان تقدر تبعت مواعيد جديدة.' : 'أهلاً بيك تاني.'}</p>
    ${reg ? '<div class="field"><label>اسمك</label><input name="name" required maxlength="60" autocomplete="name"></div>' : ''}
    <div class="field"><label>اسم المستخدم</label><input name="username" required autocomplete="username" dir="ltr"></div>
    <div class="field"><label>الباسورد</label><input name="password" type="password" required minlength="${reg ? 8 : 1}" autocomplete="${reg ? 'new-password' : 'current-password'}" dir="ltr"></div>
    <div class="err" id="err"></div>
    <button class="btn primary">${reg ? 'اعمل الحساب' : 'دخول'}</button>
    <p class="switch">${reg ? 'عندك حساب؟ <a href="#/login">ادخل</a>' : 'معندكش حساب؟ <a href="#/register">اعمل واحد</a>'}</p>
  </form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    try {
      await api('/auth/' + mode, { body: Object.fromEntries(new FormData(e.target)) });
      await refreshMe(); location.hash = '#/';
    } catch (err) { $('#err').textContent = err.message; }
  };
}

function denied() {
  view.innerHTML = `<div class="panel empty">${state.user ? 'الصفحة دي محتاجة صلاحية من الأدمن.' : 'لازم <a href="#/login">تسجل دخول</a> الأول.'}</div>`;
}

// ---------- router ----------
const routes = { '#/': home, '#/login': () => authPage('login'), '#/register': () => authPage('register'),
  '#/submit': submit, '#/mine': mine, '#/admin': adminPage, '#/shuttle': shuttlePage };
async function route() {
  renderNav();
  try { await (routes[location.hash] || home)(); }
  catch (e) { view.innerHTML = `<div class="panel empty">${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);

(async () => {
  [state.stations] = await Promise.all([api('/stations'), refreshMe()]);
  route();
})();
