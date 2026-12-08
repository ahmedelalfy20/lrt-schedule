import { introScene, playIntro } from './intro.js';
import { mountRail } from './rail.js';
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

// ---------- header nav ----------
const isHome = () => !routes[location.hash] || location.hash === '#/' || location.hash === '';
let pendingScroll = null;
function goTo(id) {
  if (isHome() && document.getElementById(id)) document.getElementById(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
  else { pendingScroll = id; location.hash = '#/'; }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]');
  if (b) { e.preventDefault(); goTo(b.dataset.go); }
});

function renderNav() {
  const r = location.hash || '#/';
  const cur = h => (r === h ? 'aria-current="page"' : '');
  $('#nav').innerHTML = [
    `<a href="#/" data-go="board-sec">القطار الجاي</a>`,
    `<a href="#/" data-go="map-sec">الخريطة</a>`,
    `<a href="#/" data-go="send-sec">ابعت معاد</a>`,
    canShuttle() && `<a href="#/shuttle" ${cur('#/shuttle')}>شاتل الجامعة</a>`,
    state.user && !isAdmin() && `<a href="#/mine" ${cur('#/mine')}>طلباتي</a>`,
    isAdmin() && `<a href="#/admin" class="admin-link" ${cur('#/admin')}>الإدارة${state.pending ? `<b class="cnt">${state.pending}</b>` : ''}</a>`,
    state.user ? `<button id="logout" class="nav-out" title="${esc(state.user.name)}">خروج</button>` : '',
  ].filter(Boolean).join('');
  $('.admin-in').hidden = !!state.user;
  $('#logout')?.addEventListener('click', async () => {
    await api('/auth/logout', { body: {} });
    await refreshMe(); location.hash = '#/'; route();
  });
}
// Solid header once the page scrolls (over the hero it is transparent).
addEventListener('scroll', () => $('#hdr').classList.toggle('solid', scrollY > 40 || !isHome()), { passive: true });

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
  'مدينة الفنون والثقافة|عدلي منصور': { title: 'أول وآخر قطار', headways: [], notes: [
    'أول قطار 6:00 ص وآخر قطار 11:20 م من الفنون والثقافة لعدلي منصور.',
    'التقاطر بالليل بعد 9 م حوالي كل 20 دقيقة.', 'المصدر: الجدول الشتوي اللي أعلنته وزارة النقل (من 29 أكتوبر 2026). المواعيد اللي في النص لسه مستنية الركاب يبعتوها.'] },
  'بدر|مدينة المعرفة': { title: 'فرع العاشر من رمضان', headways: [], notes: [
    'أول قطار من بدر لمدينة المعرفة 6:25 ص، وآخر قطار 11:30 م.', 'المصدر: الجدول الشتوي اللي أعلنته وزارة النقل (من 29 أكتوبر 2026). المواعيد اللي في النص لسه مستنية الركاب يبعتوها.'] },
  'مدينة المعرفة|بدر': { title: 'فرع العاشر من رمضان', headways: [], notes: [
    'أول قطار من مدينة المعرفة لبدر 6:38 ص، وآخر قطار 11:47 م.', 'المصدر: الجدول الشتوي اللي أعلنته وزارة النقل (من 29 أكتوبر 2026). المواعيد اللي في النص لسه مستنية الركاب يبعتوها.'] },
};

// ---------- interactive line map (geometry follows the Capital Train map) ----------
const STN_POS = {
  'عدلي منصور': [70, 250, 'b'], 'العبور': [175, 250, 'b'], 'المستقبل': [280, 250, 'b'], 'الشروق': [385, 250, 'b'],
  'هليوبوليس الجديدة': [495, 250, 'b'], 'بدر': [610, 250, 'b'],
  'المنطقة الصناعية': [610, 185, 'l'], 'مدينة المعرفة': [610, 125, 'l'], 'غرب العاشر': [610, 65, 'l'],
  'العاشر من رمضان': [720, 30, 't'], 'مركز المدينة': [830, 30, 't'],
  'الروبيكي': [700, 250, 'b'], 'حدائق العاصمة': [780, 320, 'r'], 'مطار العاصمة': [760, 385, 'r'],
  'مدينة الفنون والثقافة': [740, 450, 'r'], 'كاتدرائية الميلاد': [740, 510, 'r'], 'القيادة الإستراتيجية': [740, 570, 'r'],
  'المدينة الرياضية الدولية': [740, 630, 'r'], 'العاصمة المركزية': [740, 690, 'r'],
};
const PATHS = {
  main: 'M70 250 H610',
  north: 'M610 250 V30 H830',
  south: 'M610 250 H780 V350 L740 420 V690',
};
function lineMapSVG(counts) {
  const label = (x, y, side, name) => {
    const o = { b: [x, y + 32, 'middle'], t: [x, y - 20, 'middle'], l: [x - 18, y + 5, 'end'], r: [x + 18, y + 5, 'start'] }[side];
    return `<text x="${o[0]}" y="${o[1]}" text-anchor="${o[2]}">${esc(name)}</text>`;
  };
  const known = state.stations.filter(s => STN_POS[s.name]);
  const trains = [['main', 18, 0], ['main', 18, -9], ['north', 14, -3], ['south', 20, -6], ['south', 20, -15]]
    .map(([p, d, b]) => `<g class="m-train"><rect x="-15" y="-6" width="30" height="12" rx="6"/><rect x="-11" y="-3" width="22" height="3" rx="1.5" class="m-win"/>
      <animateMotion dur="${d}s" begin="${b}s" repeatCount="indefinite" rotate="auto" keyPoints="0;1;0" keyTimes="0;.5;1" calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1" path="${PATHS[p]}"/></g>`).join('');
  return `<svg class="linemap" viewBox="0 0 960 730" direction="ltr" role="img" aria-label="خريطة خطوط LRT">
    ${Object.values(PATHS).map(d => `<path d="${d}" class="m-line-bg"/><path d="${d}" class="m-line"/>`).join('')}
    ${trains}
    ${known.map(s => { const [x, y, side] = STN_POS[s.name]; const big = s.name === 'عدلي منصور' || s.name === 'بدر';
      return `<g class="stn ${counts[s.id] ? 'has' : ''} ${big ? 'big' : ''}" data-id="${s.id}" tabindex="0" role="button" aria-label="${esc(s.name)}">
        <rect x="${x - (big ? 11 : 8)}" y="${y - (big ? 11 : 8)}" width="${big ? 22 : 16}" height="${big ? 22 : 16}" rx="3"/>${label(x, y, side, s.name)}</g>`; }).join('')}
  </svg>`;
}

// The opening show: the 3D train (Three.js, loaded on demand); the SVG train if WebGL is missing or fails.
function startIntro(hero) {
  const done = () => $('#skip')?.classList.add('gone');
  let ctl = null, stopped = false, skipped = false;
  const fallback = err => {
    if (err) console.warn('3D intro unavailable, using the SVG one:', err);
    if (stopped) return;
    hero.classList.remove('gl');
    ctl = playIntro(hero, { onReveal: done });
    if (skipped) ctl.skip();
  };
  const slow = setTimeout(() => hero.classList.add('is-in'), 4500); // never hide the headline for long
  hero.classList.add('gl');
  import('./intro3d.js')
    .then(m => (stopped ? null : m.play3D(hero, { onReveal: done })))
    .then(c => { if (stopped) return c?.stop(); ctl = c; if (skipped) c.skip(); })
    .catch(fallback);
  return {
    skip() { skipped = true; ctl?.skip(); },
    stop() { stopped = true; clearTimeout(slow); ctl?.stop(); },
  };
}

// ---------- HOME: the showcase ----------
let tick, introCtl, rail;
async function home() {
  const trips = await api('/trips');
  const saved = JSON.parse(localStorage.getItem('route') || '{}');
  let from = state.stations.some(s => s.id === saved.from) ? saved.from : state.stations[0]?.id;
  let to = state.stations.some(s => s.id === saved.to && s.id !== from) ? saved.to : state.stations.find(s => s.id !== from)?.id;
  let shuttle = null;
  if (canShuttle()) shuttle = await api('/shuttle').catch(() => null);
  const counts = {}, pairCounts = {};
  trips.forEach(t => { counts[t.station_id] = (counts[t.station_id] || 0) + 1; pairCounts[`${t.station_id}-${t.toward_id}`] = (pairCounts[`${t.station_id}-${t.toward_id}`] || 0) + 1; });
  const withTimes = state.stations.filter(s => counts[s.id]).length;

  view.innerHTML = `
    <section class="hero" id="hero">
      ${introScene()}
      <div class="hero-copy">
        <span class="eyebrow"><i class="sq"></i>القطار الكهربائي الخفيف · LRT</span>
        <h1>قطارك الجاي<br><em>امتى بالظبط؟</em></h1>
        <p>مواعيد قطار العاصمة من عدلي منصور لبدر، وفرعي العاشر من رمضان والعاصمة الإدارية. اختار محطتك واعرف أقرب قطار.</p>
        <div class="cta"><button class="btn primary lg" data-go="board-sec">اعرف القطار الجاي</button><button class="btn ghost lg" data-go="send-sec">عندي معاد متأكد منه</button></div>
      </div>
      <button class="skip" id="skip" type="button">تخطي</button>
      <button class="cue" data-go="board-sec" aria-label="انزل للمواعيد"><span></span></button>
    </section>
    <div class="livery" aria-hidden="true"><i></i><i></i></div>

    <section class="sec" id="board-sec"><div class="wrap">
      <header class="sec-head"><span class="num">01</span><div><h2>القطار الجاي</h2><p>اختار المحطة اللي انت فيها والاتجاه.</p></div></header>
      <div class="picker card">
        <div><label for="from">أنا في محطة</label><select id="from"></select></div>
        <button class="swap" id="swap" type="button" title="اعكس الاتجاه" aria-label="اعكس الاتجاه">⇄</button>
        <div><label for="to">رايح ناحية</label><select id="to"></select></div>
      </div>
      <div class="board">
        <div class="board-head"><span id="routeTitle"></span><span class="clock" id="clock"></span></div>
        <div id="next"></div>
        <ul class="times" id="times"></ul>
      </div>
      <div id="routeInfo"></div>
      <div id="shuttleBox"></div>
    </div></section>

    <section class="sec alt" id="map-sec"><div class="wrap">
      <header class="sec-head"><span class="num">02</span><div><h2>خريطة الخطوط</h2><p>دوس على أي محطة تشوف مواعيدها. المربعات الحمرا ليها مواعيد (${withTimes} من ${state.stations.length})، والبيضا لسه مفيهاش.</p></div></header>
      <div class="map-grid">
        <div class="card map-card">${lineMapSVG(counts)}</div>
        <aside class="card stn-info" id="stnInfo"><span class="eyebrow">محطة</span><h3>اختار محطة من الخريطة</h3><p class="note">هنقولك عندها كام معاد، وتقدر تفتح مواعيدها على طول.</p></aside>
      </div>
    </div></section>

    <section class="sec" id="send-sec"><div class="wrap narrow">
      <header class="sec-head"><span class="num">03</span><div><h2>${isAdmin() ? 'إضافة معاد رسمي' : 'عندك معاد متأكد منه؟'}</h2>
        <p>${isAdmin() ? 'المعاد هيتضاف على طول للجدول.' : 'ابعته وإحنا هنراجعه قبل ما يظهر للكل. سجّل القطار وصل المحطة امتى واتحرك امتى.'}</p></div></header>
      <form class="card" id="sendForm">
        ${state.user ? '' : '<div class="field"><label for="gname">اسمك</label><input id="gname" name="guest_name" required maxlength="60" autocomplete="name" placeholder="عشان نعرف مين بعت المعاد"></div>'}
        <div class="grid2">
          <div class="field"><label>المحطة اللي ركبت منها</label><select name="station_id">${stationOptions(from)}</select></div>
          <div class="field"><label>الاتجاه (رايح ناحية)</label><select name="toward_id">${stationOptions(to)}</select></div>
        </div>
        <div class="grid2">
          <div class="field"><label>وصل المحطة الساعة</label><div class="row"><input type="time" name="arrive" required><button type="button" class="btn ghost now" data-now="arrive">دلوقتي</button></div></div>
          <div class="field"><label>اتحرك الساعة</label><div class="row"><input type="time" name="depart" required><button type="button" class="btn ghost now" data-now="depart">دلوقتي</button></div></div>
        </div>
        ${isAdmin() ? '' : `<div class="field"><label>التاريخ</label><input type="date" name="ride_date" value="${today()}"></div>`}
        <div class="field"><label>ملاحظة (اختياري)</label><input name="note" maxlength="200" placeholder="مثلاً: أيام الجمعة بس، أو اتأخر شوية"></div>
        <div class="err" id="err"></div>
        <button class="btn primary lg">${isAdmin() ? 'أضف للجدول' : 'ابعت المعاد للمراجعة'}</button>
      </form>
    </div></section>`;

  // intro show
  introCtl?.stop();
  const hero = $('#hero');
  introCtl = startIntro(hero);
  rail?.destroy();
  rail = mountRail([{ id: 'board-sec', label: 'القطار الجاي' }, { id: 'map-sec', label: 'الخريطة' }, { id: 'send-sec', label: 'ابعت معاد' }]);
  $('#skip').onclick = () => introCtl.skip();

  const fromSel = $('#from'), toSel = $('#to');
  const toCounts = {};
  function draw() {
    Object.assign(toCounts, Object.fromEntries(state.stations.map(s => [s.id, pairCounts[`${from}-${s.id}`] || 0])));
    fromSel.innerHTML = stationOptions(from, undefined, counts);
    toSel.innerHTML = stationOptions(to, from, toCounts);
    localStorage.setItem('route', JSON.stringify({ from, to }));
    $('#routeTitle').innerHTML = `<i class="sq"></i>${esc(stationName(from))} <span class="arrow">←</span> ناحية ${esc(stationName(to))}`;
    view.querySelectorAll('.stn').forEach(g => g.classList.toggle('sel', +g.dataset.id === from));
    const info = ROUTE_INFO[`${stationName(from)}|${stationName(to)}`];
    $('#routeInfo').innerHTML = info ? `<div class="card info"><h3>${info.title}</h3>
      <div class="headways" ${info.headways.length ? '' : 'hidden'}>${info.headways.map(([when, every, desc]) => `<div><b>${every}</b><span class="t">${when}</span><small>${desc}</small></div>`).join('')}</div>
      <ul class="note">${info.notes.map(n => `<li>${n}</li>`).join('')}</ul></div>` : '';
    const list = trips.filter(t => t.station_id === from && t.toward_id === to).sort((a, b) => a.depart.localeCompare(b.depart));
    const now = mins(nowHM());
    const nextIdx = list.findIndex(t => mins(t.depart) >= now);
    $('#clock').textContent = fmt(nowHM());

    if (!list.length) {
      $('#next').innerHTML = `<div class="empty">${counts[from] ? 'لسه مفيش مواعيد متسجلة للاتجاه ده من المحطة دي.' : `لسه مفيش أي مواعيد لمحطة ${esc(stationName(from))}.`}
        <button class="link" data-go="send-sec">عندك معاد؟ ابعته</button></div>`;
      $('#times').innerHTML = ''; return;
    }
    if (nextIdx === -1) {
      $('#next').innerHTML = `<div class="next"><div><div class="label">خلاص النهارده</div>
        <div class="big">${fmt(list[0].depart).replace(/ (ص|م)$/, ' <small>$1</small>')}</div><div class="meta">أول قطار بكرة · آخر قطار النهارده كان ${fmt(list.at(-1).depart)}</div></div></div>`;
    } else {
      const n = list[nextIdx], diff = mins(n.depart) - now, after = list[nextIdx + 1];
      $('#next').innerHTML = `<div class="next">
        <div><div class="label">القطار الجاي بيتحرك</div><div class="big">${fmt(n.depart).replace(/ (ص|م)$/, ' <small>$1</small>')}</div></div>
        <div class="next-side"><div class="count ${diff <= 10 ? 'soon' : ''}">${inText(diff)}</div>
          <div class="meta">بيوصل المحطة ${fmt(n.arrive)}${n.depart !== n.arrive ? ` · بيقف ${mins(n.depart) - mins(n.arrive)} د` : ''}</div>
          ${after ? `<div class="meta">اللي بعده ${fmt(after.depart)} (بعده بـ ${mins(after.depart) - mins(n.depart)} دقيقة)</div>` : '<div class="meta">ده آخر قطار النهارده</div>'}</div></div>`;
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
  const pick = id => { from = id; if (to === from) to = state.stations.find(s => s.id !== from)?.id; draw(); scrollToNext(); };
  fromSel.onchange = () => pick(+fromSel.value);
  toSel.onchange = () => { to = +toSel.value; draw(); scrollToNext(); };
  $('#swap').onclick = () => { [from, to] = [to, from]; draw(); scrollToNext(); };
  draw(); scrollToNext();
  if (shuttle) $('#shuttleBox').innerHTML = shuttlePanels(shuttle, false);

  // map interaction
  const showStn = id => {
    const s = state.stations.find(x => x.id === id), c = counts[id] || 0;
    $('#stnInfo').innerHTML = `<span class="eyebrow">محطة</span><h3>${esc(s.name)}</h3>
      <p class="stn-count ${c ? 'has' : ''}">${c ? `${c} معاد متسجل` : 'لسه مفيش أي مواعيد'}</p>
      <div class="stn-actions">${c ? `<button class="btn primary" data-pick="${id}">افتح مواعيدها</button>` : ''}
      <button class="btn ghost" data-go="send-sec">عندك معاد منها؟</button></div>`;
    $('#stnInfo [data-pick]')?.addEventListener('click', () => { pick(id); goTo('board-sec'); });
  };
  view.querySelectorAll('.stn').forEach(g => {
    const id = +g.dataset.id;
    g.addEventListener('mouseenter', () => showStn(id));
    g.addEventListener('click', () => { showStn(id); if (counts[id]) { pick(id); goTo('board-sec'); } });
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); g.dispatchEvent(new Event('click')); } });
  });

  // send form
  const f = $('#sendForm');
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
      toast(isAdmin() ? 'اتضاف للجدول ✓' : 'وصلنا المعاد ✓ هنراجعه ونضيفه. شكراً!');
      f.arrive.value = f.depart.value = ''; f.note.value = ''; $('#err').textContent = '';
    } catch (err) { $('#err').textContent = err.message; }
  };

  // reveal sections as they scroll in
  const io = new IntersectionObserver(es => es.forEach(en => en.isIntersecting && en.target.classList.add('in')), { threshold: .12 });
  view.querySelectorAll('.sec').forEach(s => io.observe(s));

  clearInterval(tick); tick = setInterval(() => {
    if (!document.body.contains(fromSel)) return clearInterval(tick);
    draw(); if (shuttle) $('#shuttleBox').innerHTML = shuttlePanels(shuttle, false);
  }, 30e3);

  if (pendingScroll) { const id = pendingScroll; pendingScroll = null; introCtl.skip(); setTimeout(() => goTo(id), 50); }
}

// ---------- SHUTTLE ----------
function shuttlePanels(rows, editable) {
  const now = mins(nowHM());
  const col = (dir, title) => {
    const list = rows.filter(r => r.direction === dir);
    const nextId = list.find(r => mins(r.time) >= now)?.id;
    return `<div class="card"><h3>${title}</h3><div class="chips">${list.map(r =>
      `<span class="chip ${r.id === nextId ? 'is-next' : mins(r.time) < now ? 'past' : ''}">${fmt(r.time)}${editable ? `<button data-del="${r.id}" title="حذف">✕</button>` : ''}</span>`
    ).join('') || '<span class="note">مفيش مواعيد</span>'}</div>
    ${!editable && nextId ? `<p class="note" style="margin:10px 0 0">الجاي: ${fmt(list.find(r => r.id === nextId).time)} — ${inText(mins(list.find(r => r.id === nextId).time) - now)}</p>` : ''}</div>`;
  };
  return `<div class="grid2 shuttle">${col('to_uni', 'شاتل الجامعة · من محطة المعرفة للجامعة')}${col('from_uni', 'شاتل الجامعة · من الجامعة لمحطة المعرفة')}</div>`;
}

async function shuttlePage() {
  if (!canShuttle()) return denied();
  const rows = await api('/shuttle');
  view.innerHTML = `<h1>شاتل الجامعة</h1><p class="sub">باص الجامعة من وإلى محطة مدينة المعرفة.</p>${shuttlePanels(rows, false)}`;
}

// The old submit page now lives on the home page.
function submit() { goTo('send-sec'); }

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
    </table>` : '<div class="empty">لسه مبعتش أي معاد. <a href="#/" data-go="send-sec">ابعت معاد</a></div>'}</div>`;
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
      <td>${esc(r.user_name)}<div class="note">${r.username ? '@' + esc(r.username) : 'زائر'} · ${esc(r.ride_date)}</div></td>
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
  el.innerHTML = `<p class="note">تقدر تعدل الأوقات مباشرة وتدوس حفظ. لإضافة معاد جديد روح <a href="#/" data-go="send-sec">إضافة معاد</a>.</p>` +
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
  const page = isHome() ? 'home' : 'page';
  if (page === 'page') { introCtl?.stop(); rail?.destroy(); rail = null; }
  view.className = page;
  $('#hdr').classList.toggle('solid', page === 'page' || scrollY > 40);
  if (page === 'page') scrollTo(0, 0);
  try { await (routes[location.hash] || home)(); }
  catch (e) { view.innerHTML = `<div class="panel empty">${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);

(async () => {
  [state.stations] = await Promise.all([api('/stations'), refreshMe()]);
  route();
})();
