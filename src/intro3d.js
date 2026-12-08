// The 3D opening show: an LRT train (white body, charcoal window band, red skirt) runs in on an
// elevated viaduct, stops and opens its doors. Scrolling closes the doors and sends it off, the mouse
// moves the camera, and a second train passes now and then on the far track.
// Everything is built from code (no model files). Bundled to public/intro3d.js by `npm run build`.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const V = THREE.Vector3;
const L = 14, GAP = 0.7, W = 2.65, H = 2.95, FLOOR = 0.92, CARS = 3;
const WIRE_Y = FLOOR + H + 1.5, FAR_Z = -4.5, DECK_Y = -0.42, GROUND_Y = -12, LEN = 900;
const STOP_X = -6, RUN = 230, DUR = 5200;

const clamp01 = t => Math.min(1, Math.max(0, t));
const smooth = (a, b, t) => { t = clamp01((t - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOutCubic = t => 1 - (1 - t) ** 3;
const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a, b, t) => a + (b - a) * t;

// Side profile of the nose: x grows toward the back of the car, y is height above the car floor.
const NOSE = new THREE.SplineCurve([[0.55, 0], [0.16, 0.16], [0.03, 0.5], [0, 0.95], [0.1, 1.42], [0.45, 1.92], [1.1, 2.42], [1.95, 2.78], [3, H]]
  .map(([x, y]) => new THREE.Vector2(x, y))).getPoints(60);
function frontX(y) {
  for (let i = 1; i < NOSE.length; i++) {
    const a = NOSE[i - 1], b = NOSE[i];
    if (y <= b.y) return a.x + (b.x - a.x) * clamp01((y - a.y) / ((b.y - a.y) || 1));
  }
  return NOSE[NOSE.length - 1].x;
}

// Extrude a side profile across the car's width, with rounded edges and smooth shading on the curves.
function extrude(shape, w, r) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 4, curveSegments: 10 });
  g.translate(0, 0, -(w - 2 * r) / 2);
  return toCreasedNormals(g, Math.PI / 5);
}
// A horizontal strip of the car side (window band, red skirt…) that follows the nose at the front.
function strip(y0, y1, nose, w, r, out) {
  const s = new THREE.Shape();
  s.moveTo(L, y0);
  if (nose) for (let i = 0; i <= 14; i++) { const y = y0 + (y1 - y0) * i / 14; s.lineTo(frontX(y) - out, y); }
  else { s.lineTo(0, y0); s.lineTo(0, y1); }
  s.lineTo(L, y1);
  s.closePath();
  return extrude(s, w, r);
}

// A panel on the nose: follows the nose contour from y0 up to y1, then runs back through the given points.
function nosePanel(y0, y1, back, w, r, out) {
  const s = new THREE.Shape();
  for (let i = 0; i <= 18; i++) { const y = y0 + (y1 - y0) * i / 18, x = frontX(y) - out; i ? s.lineTo(x, y) : s.moveTo(x, y); }
  back.forEach(([x, y]) => s.lineTo(x, y));
  s.closePath();
  return extrude(s, w, r);
}

function materials() {
  const phys = o => new THREE.MeshPhysicalMaterial(o), std = o => new THREE.MeshStandardMaterial(o);
  return {
    white: phys({ color: '#f4f5f7', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1 }),
    glass: phys({ color: '#0c0f13', roughness: 0.05, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04 }),
    red: phys({ color: '#cf1b26', roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.12 }),
    door: phys({ color: '#eceef1', roughness: 0.32, clearcoat: 0.8 }),
    char: std({ color: '#25282e', roughness: 0.6 }),
    cabin: std({ color: '#141518', emissive: '#ffd7a0', emissiveIntensity: 0.05, roughness: 0.9, envMapIntensity: 0.2 }),
    roof: phys({ color: '#dfe2e6', roughness: 0.4, clearcoat: 0.6 }),
    mull: std({ color: '#1c1f24', roughness: 0.4 }),
    metal: std({ color: '#2b2e34', roughness: 0.5, metalness: 0.6 }),
    head: std({ color: '#ffffff', emissive: '#fff4dc', emissiveIntensity: 5 }),
    tail: std({ color: '#550000', emissive: '#ff2a2a', emissiveIntensity: 3 }),
    concrete: std({ color: '#dddbd6', roughness: 0.95 }),
    concrete2: std({ color: '#cfccc6', roughness: 0.95 }),
    rail: std({ color: '#8e949c', roughness: 0.35, metalness: 0.85 }),
    sleeper: std({ color: '#b3b0aa', roughness: 0.9 }),
    ground: std({ color: '#e9e2d5', roughness: 1 }),
    building: std({ color: '#ffffff', roughness: 0.9 }),
    trunk: std({ color: '#a39079', roughness: 0.95 }),
    leaf: std({ color: '#7e9466', roughness: 0.85, side: THREE.DoubleSide }),
    pole: std({ color: '#b9bdc3', roughness: 0.5, metalness: 0.5 }),
    wire: new THREE.MeshBasicMaterial({ color: '#50555d' }),
  };
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,250,235,1)'); g.addColorStop(0.18, 'rgba(255,240,210,.55)'); g.addColorStop(1, 'rgba(255,240,210,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function displayTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 176;
  const x = c.getContext('2d');
  x.fillStyle = '#07090c'; x.fillRect(0, 0, 1024, 176);
  x.fillStyle = '#ffb547'; x.textBaseline = 'middle';
  x.font = "600 88px 'Readex Pro', 'IBM Plex Sans Arabic', sans-serif"; x.direction = 'rtl'; x.textAlign = 'right';
  x.fillText('الفنون والثقافة', 990, 92);
  x.font = "700 80px 'Readex Pro', sans-serif"; x.direction = 'ltr'; x.textAlign = 'left'; x.fillStyle = '#ff3b3b';
  x.fillText('LRT', 34, 92);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function buildCar(kind, M, tex) {
  const car = new THREE.Group(), body = new THREE.Group(); car.add(body);
  const nose = kind !== 'mid', wheels = [], leaves = [];
  const add = (geo, mat, parent = body, shadow = true) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
  };
  // Shell
  const shape = new THREE.Shape();
  if (nose) { shape.moveTo(L, 0); NOSE.forEach(p => shape.lineTo(p.x, p.y)); shape.lineTo(L, H); }
  else { shape.moveTo(0, 0); shape.lineTo(L, 0); shape.lineTo(L, H); shape.lineTo(0, H); }
  shape.closePath();
  add(extrude(shape, W, 0.16), M.white);
  add(strip(1.5, 2.4, nose, W + 0.03, 0.12, 0.012), M.glass);       // continuous window band
  add(strip(1.33, 1.39, nose, W + 0.02, 0.008, 0.006), M.char, body, false); // pinstripe
  if (nose) {
    // Wrap-around windshield, taller than the band, and the red livery sweeping up the nose
    add(nosePanel(1.22, 2.64, [[2.7, 2.64], [3.6, 2.4], [3.6, 1.5], [1.7, 1.22]], W + 0.034, 0.13, 0.016), M.glass);
    add(nosePanel(0.02, 1.12, [[2.4, 1.12], [7.2, 0.6], [L, 0.6], [L, 0.02]], W + 0.026, 0.1, 0.01), M.red);
  } else add(strip(0.02, 0.6, false, W + 0.026, 0.1, 0.01), M.red);

  // Doors: lit doorway, frame and two sliding leaves on each side
  const doors = [L * 0.3, L * 0.72];
  const mull = new THREE.BoxGeometry(0.05, 0.9, W + 0.05);
  for (let x = nose ? 4.2 : 0.9; x < L - 0.5; x += 1.75) {
    if (doors.some(d => Math.abs(d - x) < 1.05)) continue;
    add(mull, M.mull, body, false).position.set(x, 1.95, 0);
  }
  const leafG = new THREE.BoxGeometry(0.66, 2.26, 0.04), winG = new THREE.BoxGeometry(0.44, 0.78, 0.012);
  const wayG = new THREE.BoxGeometry(1.34, 2.3, 0.02), frameV = new THREE.BoxGeometry(0.05, 2.36, 0.03), frameH = new THREE.BoxGeometry(1.44, 0.05, 0.03);
  for (const dx of doors) for (const side of [1, -1]) {
    const zs = side * W / 2;
    add(wayG, M.cabin, body, false).position.set(dx, 1.27, zs + side * 0.008);
    for (const ox of [-0.7, 0.7]) add(frameV, M.char, body, false).position.set(dx + ox, 1.27, zs + side * 0.016);
    add(frameH, M.char, body, false).position.set(dx, 2.44, zs + side * 0.016);
    for (const dir of [-1, 1]) {
      const leaf = new THREE.Group(); body.add(leaf);
      add(leafG, M.door, leaf);
      add(winG, M.glass, leaf, false).position.set(0, 0.68, side * 0.024);
      leaf.userData = { base: new V(dx + dir * 0.335, 1.27, zs + side * 0.03), dir, side };
      leaf.position.copy(leaf.userData.base);
      leaves.push(leaf);
    }
  }
  // Roof fairing that hides the roof equipment
  const roof = new THREE.Shape(), r0 = nose ? 3.3 : 0.35;
  roof.moveTo(r0, H - 0.1); roof.lineTo(L - 0.35, H - 0.1); roof.lineTo(L - 0.35, H + 0.26); roof.lineTo(r0 + 0.7, H + 0.26); roof.closePath();
  add(extrude(roof, W * 0.8, 0.12), M.roof);
  // Bogies, wheels and under-floor equipment (on the car, so the body can rock on its springs)
  const wheelG = new THREE.CylinderGeometry(0.36, 0.36, 0.13, 28).rotateX(Math.PI / 2);
  const sideG = new THREE.BoxGeometry(2.7, 0.3, 0.14), beamG = new THREE.BoxGeometry(0.4, 0.26, 1.9);
  const axleG = new THREE.BoxGeometry(0.34, 0.26, 0.2), springG = new THREE.CylinderGeometry(0.1, 0.1, 0.22, 12);
  for (const bx of [2.4, L - 2.4]) {
    const yb = 0.42 - FLOOR;
    add(beamG, M.metal, car).position.set(bx, yb, 0);
    for (const sz of [-0.92, 0.92]) {
      add(sideG, M.metal, car).position.set(bx, yb, sz);
      for (const wx of [-0.95, 0.95]) {
        add(axleG, M.metal, car).position.set(bx + wx, 0.36 - FLOOR, sz * 1.04);
        add(springG, M.rail, car, false).position.set(bx + wx * 0.55, yb + 0.25, sz);
      }
    }
    for (const wx of [-0.95, 0.95]) for (const wz of [-0.72, 0.72]) add(wheelG, M.metal, car).position.set(bx + wx, 0.36 - FLOOR, wz);
  }
  // Under-floor equipment boxes between the bogies
  add(new THREE.BoxGeometry(L - 8.6, 0.46, W * 0.88), M.char, car).position.set(L / 2, -0.22, 0);
  for (const x of [L * 0.36, L * 0.64]) add(new THREE.BoxGeometry(1.6, 0.3, W * 0.92), M.metal, car).position.set(x, -0.3, 0);

  // Lights, destination display, pantograph
  if (nose) {
    const y = 0.8;
    for (const z of [-0.8, 0.8]) {
      add(new THREE.BoxGeometry(0.06, 0.15, 0.5), kind === 'lead' ? M.head : M.tail, body, false).position.set(frontX(y) - 0.012, y, z);
      if (kind === 'lead') {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        s.position.set(frontX(y) - 0.25, y, z); s.scale.setScalar(0.95); body.add(s);
      }
    }
  }
  if (kind === 'lead') {
    const y = 2.42, e = 0.05;
    const n = new THREE.Vector2(-(2 * e), frontX(y + e) - frontX(y - e)).normalize();
    const p = new V(frontX(y) - 0.012 + n.x * 0.02, y + n.y * 0.02, 0);
    const d = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.3), new THREE.MeshBasicMaterial({ map: tex.display, toneMapped: false }));
    d.position.copy(p); d.lookAt(p.x + n.x, p.y + n.y, 0); body.add(d);
  }
  if (kind === 'mid') {
    const g = new THREE.Group(); g.position.set(L / 2, H + 0.32, 0); body.add(g);
    const topY = WIRE_Y - FLOOR - (H + 0.32), up = new V(0, 1, 0);
    const seg = (a, b) => {
      const v = new V().subVectors(b, a), m = add(new THREE.CylinderGeometry(0.035, 0.035, v.length(), 8), M.metal, g, false);
      m.position.copy(a).addScaledVector(v, 0.5); m.quaternion.setFromUnitVectors(up, v.normalize());
    };
    for (const z of [-0.3, 0.3]) { const k = new V(0.5, topY * 0.48, z); seg(new V(-0.9, 0.06, z), k); seg(k, new V(-0.15, topY - 0.05, 0)); }
    add(new THREE.BoxGeometry(0.14, 0.06, 1.7), M.metal, g, false).position.set(-0.15, topY - 0.03, 0);
    add(new THREE.BoxGeometry(1.8, 0.12, 1.2), M.metal, g, false);
  }
  return { car, body, wheels, leaves };
}

function buildTrain(M, tex) {
  const group = new THREE.Group(), bodies = [], leaves = [];
  ['lead', 'mid', 'tail'].forEach((k, i) => {
    const c = buildCar(k, M, tex);
    c.car.position.set(i * (L + GAP), FLOOR, 0);
    if (k === 'tail') { c.car.scale.x = -1; c.car.position.x += L; }
    group.add(c.car); bodies.push(c.body); leaves.push(...c.leaves);
  });
  for (let i = 1; i < CARS; i++) {
    const gw = new THREE.Mesh(new THREE.BoxGeometry(GAP + 0.3, H - 0.6, W - 0.5), M.char);
    gw.position.set(i * (L + GAP) - GAP / 2, FLOOR + H / 2 + 0.05, 0); gw.castShadow = true; group.add(gw);
  }
  return { group, bodies, leaves };
}

function instanced(geo, mat, list, { shadow = false, colors } = {}) {
  const m = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D();
  list.forEach((f, i) => { o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); f(o); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (colors) m.setColorAt(i, colors[i]); });
  m.castShadow = shadow; m.receiveShadow = true; return m;
}

function buildWorld(scene, M, lite) {
  const box = (w, h, d, mat, x, y, z, shadow = false) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.receiveShadow = true; m.castShadow = shadow; scene.add(m); return m; };
  // Viaduct: deck, girder, parapets, piers
  box(LEN, 1.3, 12.4, M.concrete, 0, DECK_Y - 0.65, -2.25);
  box(LEN, 1.8, 7, M.concrete2, 0, DECK_Y - 1.3 - 0.9, -2.25);
  box(LEN, 0.75, 0.28, M.concrete, 0, DECK_Y + 0.375, 3.95);
  box(LEN, 0.95, 0.28, M.concrete, 0, DECK_Y + 0.475, -8.45);
  const piers = [], poles = [];
  for (let x = -LEN / 2; x <= LEN / 2; x += 36) { piers.push(x); poles.push(x + 18); }
  const pierBot = GROUND_Y, pierTop = DECK_Y - 3.1, pierH = pierTop - pierBot;
  scene.add(instanced(new THREE.BoxGeometry(2.4, pierH, 3.2), M.concrete, piers.map(x => o => o.position.set(x, pierBot + pierH / 2, -2.25))));
  scene.add(instanced(new THREE.BoxGeometry(3, 1.1, 9), M.concrete2, piers.map(x => o => o.position.set(x, pierTop - 0.55, -2.25))));
  // Tracks
  for (const z0 of [0, FAR_Z]) {
    for (const s of [-0.72, 0.72]) box(LEN, 0.18, 0.075, M.rail, 0, -0.09, z0 + s);
    const n = Math.floor(LEN / (lite ? 1.0 : 0.7));
    scene.add(instanced(new THREE.BoxGeometry(0.26, 0.16, 2.5), M.sleeper, Array.from({ length: n }, (_, i) => o => o.position.set(-LEN / 2 + i * (LEN / n), -0.34, z0))));
  }
  // Overhead line: centre poles with arms, contact and messenger wires over both tracks
  const poleH = WIRE_Y + 1.1 - DECK_Y;
  scene.add(instanced(new THREE.CylinderGeometry(0.12, 0.16, poleH, 10), M.pole, poles.map(x => o => o.position.set(x, DECK_Y + poleH / 2, -2.25)), { shadow: true }));
  scene.add(instanced(new THREE.BoxGeometry(0.12, 0.12, 6.4), M.pole, poles.map(x => o => o.position.set(x, WIRE_Y + 0.95, -2.25)), { shadow: true }));
  for (const z of [0, FAR_Z]) { box(LEN, 0.03, 0.03, M.wire, 0, WIRE_Y, z); box(LEN, 0.022, 0.022, M.wire, 0, WIRE_Y + 0.85, z); }
  // Ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), M.ground);
  ground.rotation.x = -Math.PI / 2; ground.position.y = GROUND_Y; scene.add(ground);
  // City: low-rise blocks in front, a skyline behind, one tall tower far away in the haze
  let seed = 11; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const palette = ['#efebe4', '#e6e2db', '#f4f2ee', '#dcd8d0', '#e9e4da'].map(c => new THREE.Color(c));
  const blocks = [], colors = [];
  const block = (x, z, w, d, h) => { blocks.push(o => { o.position.set(x, GROUND_Y + h / 2, z); o.scale.set(w, h, d); }); colors.push(palette[Math.floor(rnd() * palette.length)]); };
  for (let i = 0; i < (lite ? 110 : 190); i++) block(-420 + rnd() * 840, -90 - rnd() * 230, 10 + rnd() * 22, 10 + rnd() * 22, 8 + rnd() * rnd() * 46);
  for (let i = 0; i < (lite ? 40 : 70); i++) block(-380 + rnd() * 760, 36 + rnd() * 140, 10 + rnd() * 18, 10 + rnd() * 18, 4 + rnd() * 9);
  scene.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.building, blocks, { colors }));
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(3, 10, 170, 4), M.building);
  tower.position.set(150, GROUND_Y + 85, -380); tower.rotation.y = Math.PI / 4; scene.add(tower);
  // Palms along the viaduct
  const palms = [];
  for (let i = 0; i < (lite ? 26 : 46); i++) {
    const front = i % 3 !== 0, h = 6.5 + rnd() * 3.5;
    palms.push({ x: -260 + rnd() * 520, z: front ? 12 + rnd() * 50 : -16 - rnd() * 26, h, lean: (rnd() - 0.5) * 0.12 });
  }
  scene.add(instanced(new THREE.CylinderGeometry(0.2, 0.3, 1, 6).translate(0, 0.5, 0), M.trunk, palms.map(p => o => { o.position.set(p.x, GROUND_Y, p.z); o.scale.set(1, p.h, 1); o.rotation.z = p.lean; })));
  const frond = new THREE.PlaneGeometry(3.4, 0.62).translate(1.7, 0, 0).rotateX(-Math.PI / 2);
  const fronds = [];
  palms.forEach(p => { for (let k = 0; k < 8; k++) fronds.push(o => { o.position.set(p.x - Math.sin(p.lean) * p.h, GROUND_Y + p.h * Math.cos(p.lean), p.z); o.rotation.set(0, k * Math.PI / 4 + p.h, -0.42 - (k % 2) * 0.18, 'YZX'); }); });
  scene.add(instanced(frond, M.leaf, fronds));
  // Sky dome
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { top: { value: new THREE.Color('#d3dfea') }, mid: { value: new THREE.Color('#f6f3ee') }, bottom: { value: new THREE.Color('#ece6dc') } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 top, mid, bottom; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0. ? mix(mid, top, pow(clamp(h * 1.8, 0., 1.), .75)) : mix(mid, bottom, clamp(-h * 4., 0., 1.)); gl_FragColor = vec4(c, 1.);\n#include <colorspace_fragment>\n}',
  }));
  scene.add(sky);
  return sky;
}

// Camera framing for the screen shape: the hero copy sits at the top (and on the right on wide screens).
function framing(aspect) {
  if (aspect < 0.8) return { pos: new V(-14, 4, 27), look: new V(-1.5, 7.6, 0), fov: 50 };
  if (aspect < 1.25) return { pos: new V(-19, 4, 31), look: new V(2, 6.6, 0), fov: 40 };
  return { pos: new V(-18, 3.4, 22), look: new V(6, 5.6, 0), fov: 31 };
}
const START = { pos: new V(-27, 1.45, 6.6), look: new V(30, 2.3, -1), fov: 40 };

export async function play3D(hero, { onReveal } = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lite = matchMedia('(pointer: coarse)').matches || innerWidth < 760 || (navigator.hardwareConcurrency || 8) <= 4;
  const canvas = document.createElement('canvas');
  canvas.className = 'scene3d'; canvas.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, lite ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  try { await Promise.race([document.fonts?.ready, new Promise(r => setTimeout(r, 1200))]); } catch { /* fonts are optional */ }

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#f4f1eb', 70, 430);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture; scene.environmentIntensity = 0.6;
  room.dispose?.(); pmrem.dispose();

  scene.add(new THREE.HemisphereLight('#eef3f8', '#d9cfbf', 0.9));
  const sun = new THREE.DirectionalLight('#fff1dd', 2.5);
  sun.position.set(-18, 40, 32); sun.target.position.set(8, 0, 0); scene.add(sun, sun.target);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 22, bottom: -22, near: 1, far: 140 });
  sun.shadow.mapSize.setScalar(lite ? 1024 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;

  const M = materials(), tex = { glow: glowTexture(), display: displayTexture() };
  const sky = buildWorld(scene, M, lite);
  const train = buildTrain(M, tex);
  scene.add(train.group);
  const far = train.group.clone(); far.rotation.y = Math.PI; far.position.z = FAR_Z; far.visible = false; scene.add(far);

  const camera = new THREE.PerspectiveCamera(START.fov, 1, 0.3, 2200);
  hero.prepend(canvas);

  let w = 0, h = 0, frame = framing(1.6);
  const resize = () => {
    w = hero.clientWidth; h = hero.clientHeight || 1;
    renderer.setSize(w, h, false); camera.aspect = w / h; frame = framing(camera.aspect);
  };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(hero);

  // State
  let t0 = null, last = 0, revealed = false, stopAt = null, doorT = 0, departOff = 0, prevX = null;
  let mx = 0, my = 0, tmx = 0, tmy = 0, scrollP = 0, nextPass = 7, passStart = -1, raf = 0, visible = true;
  const pos = new V(), look = new V();
  const reveal = () => { if (!revealed) { revealed = true; hero.classList.add('is-in'); onReveal?.(); } };

  function tick(now) {
    raf = requestAnimationFrame(tick);
    t0 ??= now - (reduce ? DUR + 2000 : 0);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
    const el = now - t0, s = el / 1000, k = clamp01(el / DUR);
    if (k >= 1 && stopAt === null) stopAt = s;
    if (k > 0.8) reveal();

    // Doors open once the train has settled; scrolling closes them, then the train leaves.
    const wantOpen = stopAt !== null && s - stopAt > 0.5 && scrollP < 0.04 ? 1 : 0;
    doorT += (wantOpen - doorT) * Math.min(1, dt * (wantOpen ? 1.6 : 5));
    if (reduce && wantOpen) doorT = 1;
    const slide = smooth(0.25, 1, doorT), plug = smooth(0, 0.25, doorT);
    train.leaves.forEach(l => { const u = l.userData; l.position.x = u.base.x + u.dir * 0.63 * slide; l.position.z = u.base.z + u.side * 0.04 * plug; });
    const target = doorT < 0.06 && !reduce ? -Math.pow(Math.max(0, scrollP - 0.05), 1.4) * 230 : 0;
    departOff += (target - departOff) * Math.min(1, dt * 4);

    const x = STOP_X + RUN * (1 - easeOutCubic(k)) + departOff;
    train.group.position.x = x;
    const v = prevX === null ? 0 : Math.abs(prevX - x) / Math.max(dt, 1e-3); prevX = x;
    const a = stopAt === null ? 0 : s - stopAt;
    train.bodies.forEach((b, i) => {
      b.position.y = Math.sin(s * 13 + i) * 0.006 * Math.min(1, v / 18);
      b.rotation.z = stopAt === null ? 0 : 0.007 * Math.exp(-3 * a) * Math.sin(10 * a + i * 0.6);
    });

    // A train on the far track now and then
    if (!reduce) {
      if (passStart < 0 && s > nextPass && stopAt !== null) passStart = s;
      if (passStart >= 0) {
        const p = (s - passStart) / 16;
        far.visible = p < 1; far.position.x = -280 + p * 620;
        if (p >= 1) { passStart = -1; nextPass = s + 16 + Math.random() * 10; }
      }
    }

    // Camera: from track level up to the hero shot, then drift, mouse parallax and scroll
    const c = reduce ? 1 : easeInOut(smooth(0.16, 1, k));
    mx += (tmx - mx) * Math.min(1, dt * 2.5); my += (tmy - my) * Math.min(1, dt * 2.5);
    pos.lerpVectors(START.pos, frame.pos, c); look.lerpVectors(START.look, frame.look, c);
    const drift = reduce ? 0 : 1;
    pos.x += (mx * 2.2 + Math.sin(s * 0.21) * 0.5 * drift) * c;
    pos.y += (-my * 0.9 + Math.sin(s * 0.33) * 0.15 * drift) * c + scrollP * 3.2;
    pos.z += Math.sin(s * 0.17) * 0.35 * drift * c;
    look.x += departOff * 0.1; look.y += scrollP * 1.2;
    const fov = lerp(START.fov, frame.fov, c);
    if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
    camera.position.copy(pos); camera.lookAt(look);
    sky.position.copy(camera.position);
    renderer.render(scene, camera);
    if (!canvas.classList.contains('ready')) canvas.classList.add('ready');
  }

  const onScroll = () => { scrollP = Math.max(0, Math.min(1.2, scrollY / (hero.offsetHeight || 1))); };
  const onMove = e => { tmx = (e.clientX / innerWidth - 0.5) * 2; tmy = (e.clientY / innerHeight - 0.5) * 2; };
  const start = () => { if (!raf && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } };
  const pause = () => { cancelAnimationFrame(raf); raf = 0; };
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : pause(); });
  const onVis = () => (document.hidden ? pause() : start());
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('visibilitychange', onVis);
  io.observe(hero); onScroll(); start();

  return {
    skip() { if (t0 !== null) t0 = Math.min(t0, performance.now() - DUR); else t0 = performance.now() - DUR; reveal(); },
    stop() {
      pause(); ro.disconnect(); io.disconnect();
      removeEventListener('scroll', onScroll); removeEventListener('pointermove', onMove); document.removeEventListener('visibilitychange', onVis);
      scene.traverse(o => { o.geometry?.dispose(); [].concat(o.material || []).forEach(m => { m.map?.dispose(); m.dispose(); }); });
      scene.environment?.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    },
  };
}
