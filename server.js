import express from 'express';
import compression from 'compression';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import db from './db.js';

const app = express();
const PORT = +process.env.PORT || 3100;
const HOST = process.env.HOST || '127.0.0.1';
const SESSION_DAYS = 30;
const isProd = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
// Behind nginx on a subdomain: trust the first proxy so req.ip / HTTPS detection are right.
if (process.env.TRUST_PROXY !== '0') app.set('trust proxy', 'loopback, linklocal, uniquelocal');
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  next();
});
app.get('/healthz', (_req, res) => res.json({ ok: true }));
app.use(compression());
app.use(express.json({ limit: '20kb' }));
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

// ---------- helpers ----------
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function readCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|; )${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}
function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(sha(token), userId, expires);
  res.setHeader('Set-Cookie',
    `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${isProd ? '; Secure' : ''}`);
}
const publicUser = u => u && ({ id: u.id, name: u.name, username: u.username, role: u.role, shuttle_access: !!u.shuttle_access });
const fail = (res, code, msg) => res.status(code).json({ error: msg });

// Attach the logged-in user (if any).
app.use((req, _res, next) => {
  const token = readCookie(req, 'sid');
  if (token) {
    req.user = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                           WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha(token), Date.now());
  }
  next();
});
// Writes only accept JSON: blocks cross-site form posts (CSRF) together with SameSite cookies.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) return fail(res, 415, 'JSON only');
  next();
});

const auth = (req, res, next) => req.user ? next() : fail(res, 401, 'لازم تسجل دخول الأول');
const admin = (req, res, next) => req.user?.role === 'super_admin' ? next() : fail(res, 403, 'الصلاحية دي للأدمن بس');
const canShuttle = u => u && (u.role === 'super_admin' || u.shuttle_access);

function validTrip(b, res) {
  const station = +b.station_id, toward = +b.toward_id;
  if (!station || !toward || station === toward) return fail(res, 400, 'اختار المحطة والاتجاه (مختلفين)'), null;
  if (!TIME.test(b.arrive || '') || !TIME.test(b.depart || '')) return fail(res, 400, 'الوقت لازم يكون بصيغة HH:MM'), null;
  if (b.depart < b.arrive) return fail(res, 400, 'معاد التحرك لازم يكون بعد معاد الوصول'), null;
  const exists = db.prepare('SELECT COUNT(*) c FROM stations WHERE id IN (?, ?)').get(station, toward).c === 2;
  if (!exists) return fail(res, 400, 'محطة مش موجودة'), null;
  return { station, toward, arrive: b.arrive, depart: b.depart, note: String(b.note || '').slice(0, 200) };
}

// ---------- auth ----------
const attempts = new Map(); // ip -> [count, firstTs]
function rateLimited(ip) {
  const now = Date.now(), a = attempts.get(ip);
  if (!a || now - a[1] > 15 * 60e3) { attempts.set(ip, [1, now]); return false; }
  return ++a[0] > 10;
}

app.post('/api/auth/register', (req, res) => {
  if (rateLimited(req.ip)) return fail(res, 429, 'محاولات كتير، استنى شوية');
  const name = String(req.body.name || '').trim();
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (name.length < 2 || name.length > 60) return fail(res, 400, 'اكتب اسمك');
  if (!/^[a-z0-9_.]{3,30}$/.test(username)) return fail(res, 400, 'اسم المستخدم: حروف إنجليزي وأرقام بس (3-30)');
  if (password.length < 8) return fail(res, 400, 'الباسورد لازم 8 حروف على الأقل');
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return fail(res, 409, 'اسم المستخدم ده موجود');
  // The very first account becomes the super admin.
  const first = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  const id = Number(db.prepare('INSERT INTO users (name, username, password_hash, role, shuttle_access) VALUES (?, ?, ?, ?, ?)')
    .run(name, username, hashPassword(password), first ? 'super_admin' : 'user', first ? 1 : 0).lastInsertRowid);
  startSession(res, id);
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
});

app.post('/api/auth/login', (req, res) => {
  if (rateLimited(req.ip)) return fail(res, 429, 'محاولات كتير، استنى شوية');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(String(req.body.username || '').trim());
  if (!u || !checkPassword(String(req.body.password || ''), u.password_hash)) return fail(res, 401, 'اسم المستخدم أو الباسورد غلط');
  attempts.delete(req.ip);
  startSession(res, u.id);
  res.json({ user: publicUser(u) });
});

app.post('/api/auth/logout', (req, res) => {
  const token = readCookie(req, 'sid');
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => res.json({ user: publicUser(req.user) }));

// ---------- stations & trips (public read) ----------
app.get('/api/stations', (_req, res) => res.json(db.prepare('SELECT * FROM stations ORDER BY sort, id').all()));

app.post('/api/stations', admin, (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return fail(res, 400, 'اكتب اسم المحطة');
  try { db.prepare('INSERT INTO stations (name, sort) VALUES (?, ?)').run(name, +req.body.sort || 0); }
  catch { return fail(res, 409, 'المحطة موجودة'); }
  res.json({ ok: true });
});
app.delete('/api/stations/:id', admin, (req, res) => {
  db.prepare('DELETE FROM stations WHERE id = ?').run(+req.params.id);
  res.json({ ok: true });
});

app.get('/api/trips', (_req, res) => {
  res.json(db.prepare(`SELECT t.id, t.station_id, t.toward_id, t.arrive, t.depart, t.note
                       FROM trips t ORDER BY t.depart`).all());
});

app.post('/api/trips', admin, (req, res) => {
  const t = validTrip(req.body, res); if (!t) return;
  try {
    db.prepare('INSERT INTO trips (station_id, toward_id, arrive, depart, note, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(t.station, t.toward, t.arrive, t.depart, t.note, req.user.id);
  } catch { return fail(res, 409, 'المعاد ده متسجل قبل كده'); }
  res.json({ ok: true });
});
app.put('/api/trips/:id', admin, (req, res) => {
  const t = validTrip(req.body, res); if (!t) return;
  try {
    db.prepare('UPDATE trips SET station_id=?, toward_id=?, arrive=?, depart=?, note=? WHERE id=?')
      .run(t.station, t.toward, t.arrive, t.depart, t.note, +req.params.id);
  } catch { return fail(res, 409, 'فيه معاد تاني بنفس الوقت'); }
  res.json({ ok: true });
});
app.delete('/api/trips/:id', admin, (req, res) => {
  db.prepare('DELETE FROM trips WHERE id = ?').run(+req.params.id);
  res.json({ ok: true });
});

// ---------- requests (users suggest, admin reviews) ----------
// Anyone can send a time they're sure of: signed-in users, or guests with a name. Guests are limited per IP.
const guestSends = new Map(); // ip -> [count, firstTs]
app.post('/api/requests', (req, res) => {
  const t = validTrip(req.body, res); if (!t) return;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body.ride_date || '') ? req.body.ride_date : '';
  let guest = '';
  if (req.user) {
    const pending = db.prepare(`SELECT COUNT(*) c FROM requests WHERE user_id = ? AND status = 'pending'`).get(req.user.id).c;
    if (pending >= 30) return fail(res, 429, 'عندك طلبات كتير مستنية مراجعة');
  } else {
    guest = String(req.body.guest_name || '').trim().slice(0, 60);
    if (guest.length < 2) return fail(res, 400, 'اكتب اسمك عشان نعرف مين بعت المعاد');
    const now = Date.now(), g = guestSends.get(req.ip);
    if (!g || now - g[1] > 36e5) guestSends.set(req.ip, [1, now]);
    else if (++g[0] > 8) return fail(res, 429, 'بعت مواعيد كتير، جرب تاني بعد ساعة');
  }
  db.prepare('INSERT INTO requests (user_id, guest_name, station_id, toward_id, arrive, depart, ride_date, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(req.user?.id ?? null, guest, t.station, t.toward, t.arrive, t.depart, date, t.note);
  res.json({ ok: true });
});

app.get('/api/requests/mine', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM requests WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id));
});

app.get('/api/admin/requests', admin, (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  res.json(db.prepare(`SELECT r.*, COALESCE(u.name, r.guest_name) user_name, u.username
                       FROM requests r LEFT JOIN users u ON u.id = r.user_id
                       WHERE r.status = ? ORDER BY r.id DESC LIMIT 200`).all(status));
});

app.post('/api/admin/requests/:id/approve', admin, (req, res) => {
  const r = db.prepare(`SELECT * FROM requests WHERE id = ? AND status = 'pending'`).get(+req.params.id);
  if (!r) return fail(res, 404, 'الطلب مش موجود');
  // Admin may adjust times before approving.
  const t = validTrip({ ...r, ...req.body, note: req.body.note ?? r.note }, res); if (!t) return;
  const dup = db.prepare('SELECT 1 FROM trips WHERE station_id=? AND toward_id=? AND depart=?').get(t.station, t.toward, t.depart);
  if (!dup) {
    db.prepare('INSERT INTO trips (station_id, toward_id, arrive, depart, note, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(t.station, t.toward, t.arrive, t.depart, t.note, r.user_id);
  }
  db.prepare(`UPDATE requests SET status='approved', reviewed_at=datetime('now'), admin_note=? WHERE id=?`)
    .run(dup ? 'المعاد كان موجود بالفعل' : '', r.id);
  res.json({ ok: true, duplicate: !!dup });
});

app.post('/api/admin/requests/:id/reject', admin, (req, res) => {
  const { changes } = db.prepare(`UPDATE requests SET status='rejected', reviewed_at=datetime('now'), admin_note=?
                                  WHERE id=? AND status='pending'`)
    .run(String(req.body.admin_note || '').slice(0, 200), +req.params.id);
  if (!changes) return fail(res, 404, 'الطلب مش موجود');
  res.json({ ok: true });
});

// ---------- users & permissions ----------
app.get('/api/admin/users', admin, (_req, res) => {
  res.json(db.prepare('SELECT id, name, username, role, shuttle_access, created_at FROM users ORDER BY id').all()
    .map(u => ({ ...u, shuttle_access: !!u.shuttle_access })));
});
app.patch('/api/admin/users/:id', admin, (req, res) => {
  const id = +req.params.id;
  if (id === req.user.id && req.body.role && req.body.role !== 'super_admin') return fail(res, 400, 'مينفعش تشيل الأدمن من نفسك');
  if ('role' in req.body) {
    if (!['super_admin', 'user'].includes(req.body.role)) return fail(res, 400, 'role غلط');
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(req.body.role, id);
  }
  if ('shuttle_access' in req.body) db.prepare('UPDATE users SET shuttle_access = ? WHERE id = ?').run(req.body.shuttle_access ? 1 : 0, id);
  res.json({ ok: true });
});

// ---------- shuttle (permission-gated) ----------
app.get('/api/shuttle', auth, (req, res) => {
  if (!canShuttle(req.user)) return fail(res, 403, 'مواعيد الشاتل محتاجة صلاحية من الأدمن');
  res.json(db.prepare('SELECT * FROM shuttle ORDER BY time').all());
});
app.post('/api/shuttle', admin, (req, res) => {
  const { direction, time } = req.body;
  if (!['to_uni', 'from_uni'].includes(direction) || !TIME.test(time || '')) return fail(res, 400, 'بيانات غلط');
  try { db.prepare('INSERT INTO shuttle (direction, time) VALUES (?, ?)').run(direction, time); }
  catch { return fail(res, 409, 'المعاد موجود'); }
  res.json({ ok: true });
});
app.delete('/api/shuttle/:id', admin, (req, res) => {
  db.prepare('DELETE FROM shuttle WHERE id = ?').run(+req.params.id);
  res.json({ ok: true });
});

// Clean expired sessions hourly.
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now()), 36e5).unref();

const server = app.listen(PORT, HOST, () => console.log(`LRT schedule running on http://${HOST}:${PORT}`));
// Clean shutdown so SQLite closes properly on deploys/restarts.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => { db.close(); process.exit(0); }));
