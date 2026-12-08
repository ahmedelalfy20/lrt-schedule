// The opening show: an LRT train (white body, charcoal window band, red livery) runs in on its
// track and stops; the headline follows. Pure SVG + requestAnimationFrame, no video file.
// After the intro, scrolling sends the train off and the mouse gives the scene some depth.

const CAR = 480, GAP = 10, CARS = 3, TRAIN_LEN = CARS * CAR + (CARS - 1) * GAP;
const RAIL_Y = 640;           // top of rail
const S = 0.8;                // train scale in the scene
const TOP = RAIL_Y + 4 - 148 * S; // wheels sit on the rail

// One car. lead = nose on the left (direction of travel), tail = rounded back on the right.
function car(i, kind) {
  const x = i * (CAR + GAP);
  const body = kind === 'lead'
    ? `M78 0 H${CAR} V122 H14 Q2 122 4 110 L18 42 Q28 4 78 0 Z`
    : kind === 'tail'
      ? `M0 0 H${CAR - 60} Q${CAR - 12} 4 ${CAR - 4} 44 L${CAR} 110 Q${CAR} 122 ${CAR - 12} 122 H0 Z`
      : `M0 0 H${CAR} V122 H0 Z`;
  const winStart = kind === 'lead' ? 96 : 26, winEnd = kind === 'tail' ? CAR - 90 : CAR - 26;
  const windows = [];
  for (let wx = winStart; wx + 52 <= winEnd; wx += 64) {
    if ((wx > 128 && wx < 186) || (wx > 318 && wx < 376)) continue; // leave room for doors
    windows.push(`<rect x="${wx}" y="28" width="52" height="30" rx="5" class="win"/>`);
  }
  const doors = [150, 340].map(dx => `<g class="door"><rect x="${dx}" y="18" width="38" height="100" rx="4"/><rect x="${dx + 6}" y="26" width="26" height="36" rx="3" class="win"/></g>`).join('');
  const nose = kind === 'lead' ? `
      <path d="M20 40 Q30 10 78 6 L96 6 V60 H12 Z" class="windshield"/>
      <path d="M4 110 L14 62 H120 Q100 92 128 112 L${CAR} 112 V122 H14 Q2 122 4 110 Z" class="red"/>
      <rect x="10" y="96" width="22" height="7" rx="3" class="headlight"/>
      <g class="logo" transform="translate(212 90)"><circle r="13" fill="#fff"/><circle r="10" class="logo-red"/><path d="M-7 2 Q-2 -8 8 -3 M-8 6 Q0 -2 7 3" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/></g>`
    : kind === 'tail' ? `
      <path d="M${CAR - 96} 6 L${CAR - 66} 6 Q${CAR - 22} 10 ${CAR - 14} 44 L${CAR - 10} 60 H${CAR - 96} Z" class="windshield"/>
      <path d="M0 112 H${CAR - 8} L${CAR - 2} 112 Q${CAR} 122 ${CAR - 12} 122 H0 Z" class="red"/>
      <rect x="${CAR - 30}" y="98" width="18" height="6" rx="3" class="taillight"/>`
    : `<rect x="0" y="112" width="${CAR}" height="10" class="red"/>`;
  const bogie = bx => `<g transform="translate(${bx} 128)"><rect x="-46" y="-6" width="92" height="12" rx="4" class="bogie"/>
      ${[-26, 26].map(w => `<g class="wheel" transform="translate(${w} 8)"><circle r="12"/><path d="M-12 0H12M0 -12V12" class="spoke"/></g>`).join('')}</g>`;
  return `<g transform="translate(${x} 0)">
    <path d="${body}" class="body"/>
    <rect x="${kind === 'lead' ? 90 : 0}" y="20" width="${CAR - (kind === 'lead' ? 90 : 0) - (kind === 'tail' ? 90 : 0)}" height="44" class="band"/>
    ${windows.join('')}${doors}
    <rect x="${kind === 'lead' ? 30 : 0}" y="70" width="${CAR - (kind === 'lead' ? 30 : 0) - (kind === 'tail' ? 20 : 0)}" height="3" class="pin"/>
    ${nose}
    <path d="${body}" class="shine"/>
    ${bogie(90)}${bogie(CAR - 90)}
    ${kind === 'mid' ? `<path d="M200 0 L230 -26 L270 -26 L300 0 M215 -26 H285" class="panto"/>` : ''}
  </g>`;
}

export function introScene() {
  const kinds = ['lead', 'mid', 'tail'];
  const buildings = [];
  let bx = 0, seed = 7;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  while (bx < 1800) { const w = 60 + rnd() * 90, h = 90 + rnd() * 220; buildings.push(`<rect x="${bx}" y="${RAIL_Y - 40 - h}" width="${w}" height="${h + 40}" rx="2"/>`); bx += w + 8 + rnd() * 30; }
  const poles = Array.from({ length: 6 }, (_, i) => `<g transform="translate(${80 + i * 300} 0)"><rect x="-3" y="${RAIL_Y - 230}" width="6" height="230"/><path d="M0 ${RAIL_Y - 220} H-70" /></g>`).join('');
  const sleepers = Array.from({ length: 82 }, (_, i) => `<rect x="${i * 20}" y="${RAIL_Y + 8}" width="10" height="6"/>`).join('');
  const streaks = Array.from({ length: 9 }, (_, i) => `<rect x="${TRAIN_LEN + 20 + (i % 3) * 90}" y="${20 + i * 13}" width="${180 + (i * 37) % 160}" height="2" rx="1"/>`).join('');
  return `
  <svg class="scene" viewBox="0 0 1600 760" preserveAspectRatio="xMidYMax slice" aria-hidden="true" direction="ltr">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#eceef1"/></linearGradient>
      <linearGradient id="bodyG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f3f4f6"/><stop offset="1" stop-color="#d9dce1"/></linearGradient>
      <linearGradient id="shineG" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".46" stop-color="#fff" stop-opacity="0"/>
        <stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset=".54" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        <animateTransform attributeName="gradientTransform" type="translate" values="-1 0;1 0;1 0" keyTimes="0;.45;1" dur="6s" repeatCount="indefinite"/>
      </linearGradient>
      <radialGradient id="glow"><stop offset="0" stop-color="#fff6d6" stop-opacity=".95"/><stop offset="1" stop-color="#fff6d6" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="1600" height="760" fill="url(#sky)"/>
    <g class="city" id="city">${buildings.join('')}</g>
    <g class="poles" id="poles">${poles}<path d="M-20 ${RAIL_Y - 214} H1640" class="wire"/></g>
    <g class="deck"><rect x="-20" y="${RAIL_Y + 14}" width="1640" height="26"/>${Array.from({ length: 7 }, (_, i) => `<rect x="${60 + i * 260}" y="${RAIL_Y + 40}" width="34" height="140" class="pillar"/>`).join('')}</g>
    <g class="sleepers">${sleepers}</g>
    <path d="M-20 ${RAIL_Y + 6} H1640" class="rail" id="rail"/>
    <g id="trainWrap" transform="translate(1800 ${TOP}) scale(${S})">
      <ellipse cx="${TRAIN_LEN / 2}" cy="152" rx="${TRAIN_LEN / 2}" ry="8" class="shadow"/>
      <g class="streaks" id="streaks">${streaks}</g>
      ${kinds.map((k, i) => car(i, k)).join('')}
      ${[1, 2].map(i => `<rect x="${i * (CAR + GAP) - GAP}" y="30" width="${GAP}" height="80" class="gangway"/>`).join('')}
      <circle cx="16" cy="100" r="60" fill="url(#glow)" class="beam" id="beam"/>
    </g>
  </svg>`;
}

const easeOut = t => 1 - Math.pow(1 - t, 4);

export function playIntro(root, { onReveal } = {}) {
  const wrap = root.querySelector('#trainWrap'), streaks = root.querySelector('#streaks');
  const wheels = [...root.querySelectorAll('.wheel')], city = root.querySelector('#city'), poles = root.querySelector('#poles');
  const rail = root.querySelector('#rail'), beam = root.querySelector('#beam');
  // Portrait screens crop the scene: anchor it to the left and stop the train with its nose in view.
  const portrait = innerWidth / innerHeight < 1.1;
  if (portrait) root.querySelector('.scene').setAttribute('preserveAspectRatio', 'xMinYMax slice');
  const FINAL_X = portrait ? 30 : 1600 - TRAIN_LEN * S - 40, START_X = portrait ? 900 : 1700, DUR = 3000;
  let x = START_X, angle = 0, departed = 0, mouse = 0, revealed = false, raf, start;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const railLen = 1660;
  rail.style.strokeDasharray = railLen; rail.style.strokeDashoffset = railLen;

  function place(vx) {
    const px = x - departed;
    wrap.setAttribute('transform', `translate(${px} ${TOP}) scale(${S})`);
    angle += vx * 0.9;
    wheels.forEach(w => { const [tx, ty] = w.getAttribute('transform').match(/-?[\d.]+/g); w.setAttribute('transform', `translate(${tx} ${ty}) rotate(${angle})`); });
    streaks.style.opacity = Math.min(1, Math.abs(vx) / 14);
    city.setAttribute('transform', `translate(${mouse * -14 + (x - FINAL_X) * 0.04} 0)`);
    poles.setAttribute('transform', `translate(${mouse * -26} 0)`);
  }
  function reveal() { if (!revealed) { revealed = true; root.classList.add('is-in'); onReveal?.(); } }

  function frame(ts) {
    start ??= ts;
    const t = Math.min(1, (ts - start) / DUR);
    const railT = Math.min(1, (ts - start) / 900);
    rail.style.strokeDashoffset = railLen * (1 - easeOut(railT));
    const prev = x;
    x = START_X + (FINAL_X - START_X) * easeOut(Math.max(0, (t - 0.08) / 0.92));
    place(prev - x);
    if (t > 0.78) reveal();
    if (t < 1) raf = requestAnimationFrame(frame);
    else { place(0); beam.classList.add('flash'); }
  }

  const finish = () => {
    cancelAnimationFrame(raf); x = FINAL_X; rail.style.strokeDashoffset = 0; place(0); reveal();
  };
  if (reduce) finish(); else raf = requestAnimationFrame(frame);

  // Scroll: the train pulls out to the left as the hero leaves the screen.
  let lastDep = 0;
  const onScroll = () => {
    const h = root.offsetHeight || 1;
    departed = Math.max(0, Math.min(1.2, scrollY / h)) * 1400;
    if (revealed) place(departed - lastDep);
    lastDep = departed;
  };
  const onMove = e => { mouse = (e.clientX / innerWidth - 0.5) * 2; if (revealed) place(0); };
  addEventListener('scroll', onScroll, { passive: true });
  root.addEventListener('pointermove', onMove);
  return { skip: finish, stop() { cancelAnimationFrame(raf); removeEventListener('scroll', onScroll); } };
}
