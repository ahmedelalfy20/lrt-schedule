// The journey rail: a Capital LRT train (side view, real livery) runs along a track at the bottom of the
// screen as you scroll the whole page, and stops at each section like a station.
// Only transforms are animated, eased toward the scroll position in one requestAnimationFrame loop.

const PX = 10.5;                          // pixels per metre
const L = 22, GAP = 0.8, BASE = 38;      // car length (m), gap (m), body-bottom y (px)
const X = m => +(m * PX).toFixed(2), Y = m => +(BASE - m * PX).toFixed(2);
const NOSE = [[0.28, 0], [0.06, 0.18], [0, 0.48], [0.04, 0.85], [0.16, 1.2], [0.5, 1.55], [1.05, 2], [1.65, 2.42], [2.3, 2.76], [3.05, 2.95], [3.6, 3]];
const frontX = y => { for (let i = 1; i < NOSE.length; i++) { const [ax, ay] = NOSE[i - 1], [bx, by] = NOSE[i]; if (y <= by) return ax + (bx - ax) * (y - ay) / (by - ay); } return 3.6; };
const pts = list => list.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');

function car(kind, ox) {
  const nose = kind === 'lead';
  const body = nose ? `<path d="M${pts([...NOSE, [L, 3], [L, 0]]).replace(/ /g, ' L')} Z" fill="url(#rSil)"/>`
    : `<rect x="0" y="${Y(3)}" width="${X(L)}" height="${X(3)}" rx="3" fill="url(#rSil)"/>`;
  const band = `<rect x="${X(nose ? 6.2 : 0.45)}" y="${Y(2.15)}" width="${X(nose ? L - 6.2 : L - 0.9)}" height="${X(0.85)}" fill="#14171c"/>`;
  const red = nose
    ? `<path d="M${X(L)} ${Y(2.15)} V${Y(2.5)} H${X(4.3)} L${X(3.25)} ${Y(0.95)} H${X(5.4)} C${X(7.2)} ${Y(0.95)} ${X(8.2)} ${Y(2.15)} ${X(10.5)} ${Y(2.15)} Z" fill="#c41a26"/>`
    : `<rect x="${X(0.45)}" y="${Y(2.5)}" width="${X(L - 0.9)}" height="${X(0.35)}" fill="#c41a26"/>`;
  const ws = nose ? `<polygon points="${pts([...[1.22, 1.5, 1.8, 2.1, 2.4, 2.62].map(y => [frontX(y) + 0.05, y]), [frontX(2.62) + 0.85, 2.62], [frontX(1.22) + 1.35, 1.22]])}" fill="#14171c"/>` : '';
  const doors = (nose ? [11.2, 16, 20.4] : [3.6, 11, 18.4]).map(d => `<g><rect x="${X(d - 0.7)}" y="${Y(2.12)}" width="${X(1.4)}" height="${X(1.92)}" fill="#c7ccd2" stroke="#3a3e45" stroke-width=".6"/><line x1="${X(d)}" y1="${Y(2.12)}" x2="${X(d)}" y2="${Y(0.2)}" stroke="#3a3e45" stroke-width=".5"/><rect x="${X(d - 0.5)}" y="${Y(2.02)}" width="${X(0.3)}" height="${X(0.74)}" fill="#14171c"/><rect x="${X(d + 0.2)}" y="${Y(2.02)}" width="${X(0.3)}" height="${X(0.74)}" fill="#14171c"/></g>`).join('');
  const mull = [];
  for (let x = nose ? 6.7 : 1.1; x < L - 0.6; x += 1.55) if (!(nose ? [11.2, 16, 20.4] : [3.6, 11, 18.4]).some(d => Math.abs(d - x) < 1)) mull.push(`<rect x="${X(x)}" y="${Y(2.15)}" width=".8" height="${X(0.85)}" fill="#9aa1aa"/>`);
  const cab = nose ? `<rect x="${X(5.2)}" y="${Y(2.15)}" width="${X(0.75)}" height="${X(1.95)}" fill="none" stroke="#3a3e45" stroke-width=".6"/><rect x="${X(5.45)}" y="${Y(2)}" width="${X(0.26)}" height="${X(0.62)}" fill="#14171c"/>
      <circle cx="${X(4.62)}" cy="${Y(2.12)}" r="${X(0.3)}" fill="#fff"/><circle cx="${X(4.62)}" cy="${Y(2.12)}" r="${X(0.22)}" fill="none" stroke="#c41a26" stroke-width="1"/>
      <ellipse cx="${X(0.16)}" cy="${Y(0.78)}" rx="1.4" ry="1.1" class="rl-lamp"/>` : '';
  const roof = (nose ? [9.2, 17.6] : [4.4, 17.6]).map(x => `<path d="M${X(x - 1.4)} ${Y(3) + 1} L${X(x - 1.15)} ${Y(3.32)} H${X(x + 1.15)} L${X(x + 1.4)} ${Y(3) + 1} Z" fill="#b4bac2"/>`).join('')
    + (kind === 'mid' ? `<path d="M${X(10.1)} ${Y(3.05)} L${X(11.6)} ${Y(4.0)} L${X(10.85)} ${Y(4.55)} M${X(10.2)} ${Y(4.55)} H${X(11.5)}" stroke="#4a4f57" stroke-width=".9" fill="none"/>` : '');
  const bogies = [3.1, L - 3.1].map(b => `<rect x="${X(b - 1.4)}" y="${Y(0) + 1}" width="${X(2.8)}" height="3" rx="1" fill="#2b2e34"/>${[-1.05, 1.05].map(w => `<circle cx="${X(b + w)}" cy="${Y(0) + 4.2}" r="${X(0.43)}" fill="#1d2025" stroke="#6b7179" stroke-width=".8"/>`).join('')}`).join('')
    + `<rect x="${X(4.7)}" y="${Y(0)}" width="${X(L - 9.4)}" height="${X(0.45)}" fill="#383c43"/>`;
  return `<g transform="translate(${ox} 0)">${bogies}${body}${band}${mull.join('')}${red}${ws}${doors}${cab}${roof}
    <rect x="${X(nose ? 3 : 0.3)}" y="${Y(3) + 0.6}" width="${X(nose ? L - 3.2 : L - 0.6)}" height=".8" fill="#fff" opacity=".7"/></g>`;
}

export function trainSVG(cars = 3) {
  const kinds = ['lead', ...Array(cars - 1).fill('mid')];
  const w = X(cars * L + (cars - 1) * GAP);
  const gangways = kinds.slice(1).map((_, i) => `<rect x="${X((i + 1) * (L + GAP) - GAP - 0.1)}" y="${Y(2.7)}" width="${X(GAP + 0.2)}" height="${X(2.3)}" fill="#2b2e34"/>`).join('');
  return `<svg class="rl-train" viewBox="0 0 ${w} 50" width="${w}" height="50" aria-hidden="true">
    <defs><linearGradient id="rSil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f4f6"/><stop offset=".45" stop-color="#d3d8de"/><stop offset="1" stop-color="#a9b0b8"/></linearGradient></defs>
    ${gangways}${kinds.map((k, i) => car(k, X(i * (L + GAP)))).join('')}</svg>`;
}

export function mountRail(stops) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = 'rail'; el.setAttribute('role', 'navigation'); el.setAttribute('aria-label', 'رحلتك في الموقع');
  el.innerHTML = `<div class="rl-track"></div><div class="rl-stops"></div><div class="rl-mover"><div class="rl-streaks"></div>${trainSVG(innerWidth < 700 ? 2 : 3)}</div>`;
  document.body.appendChild(el); document.body.classList.add('has-rail');
  const mover = el.querySelector('.rl-mover'), streaks = el.querySelector('.rl-streaks'), stopsBox = el.querySelector('.rl-stops');
  stopsBox.innerHTML = stops.map(s => `<button class="rl-stop" data-go="${s.id}" type="button"><i></i><span>${s.label}</span></button>`).join('');
  const stopEls = [...stopsBox.children];

  let cur = null, target = 0, raf = 0, W = 0, max = 1, marks = [];
  // Where the train's nose is at a page position p (0 top … 1 bottom): it travels right to left, like Arabic.
  const noseAt = p => (1 - p) * (W - 40) + 20;
  function layout() {
    W = el.clientWidth; max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    marks = stops.map((s, i) => {
      const sec = document.getElementById(s.id);
      const p = sec ? Math.min(1, Math.max(0, (sec.getBoundingClientRect().top + scrollY - innerHeight * 0.3) / max)) : 0;
      stopEls[i].style.transform = `translateX(${noseAt(p).toFixed(1)}px)`;
      return p;
    });
    onScroll();
  }
  function onScroll() {
    target = Math.min(1, Math.max(0, scrollY / max));
    el.classList.toggle('on', scrollY > innerHeight * 0.55);
    if (!raf) raf = requestAnimationFrame(step);
  }
  function step() {
    raf = 0;
    if (cur === null || reduce) cur = target;
    const d = target - cur;
    cur += d * 0.14;
    if (Math.abs(target - cur) < 0.00005) cur = target;
    mover.style.transform = `translate3d(${noseAt(cur).toFixed(2)}px,0,0)`;
    const speed = Math.min(1, Math.abs(d) * 40);
    streaks.style.opacity = speed.toFixed(3);
    const near = marks.findIndex(m => Math.abs(m - cur) < 0.02);
    stopEls.forEach((s, i) => s.classList.toggle('here', i === near));
    if (cur !== target) raf = requestAnimationFrame(step);
  }
  const ro = new ResizeObserver(layout); ro.observe(document.body);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', layout);
  layout();
  return {
    destroy() {
      cancelAnimationFrame(raf); ro.disconnect();
      removeEventListener('scroll', onScroll); removeEventListener('resize', layout);
      el.remove(); document.body.classList.remove('has-rail');
    },
  };
}
