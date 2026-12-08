import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const db = new DatabaseSync(process.env.DB_PATH || fileURLToPath(new URL('./data.db', import.meta.url)));
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('super_admin','user')),
  shuttle_access INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stations (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY,
  station_id INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  toward_id INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  arrive TEXT NOT NULL,
  depart TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (station_id, toward_id, depart)
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  station_id INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  toward_id INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  arrive TEXT NOT NULL,
  depart TEXT NOT NULL,
  ride_date TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  admin_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT
);
CREATE TABLE IF NOT EXISTS shuttle (
  id INTEGER PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('to_uni','from_uni')),
  time TEXT NOT NULL,
  UNIQUE (direction, time)
);
`);

// All LRT (Capital Train) stations, in line order. The sort number also says the line:
// under 100 = main line (Adly Mansour → Badr), 100s = 10th of Ramadan branch, 200s = New Capital branch.
const STATIONS = [
  ['عدلي منصور', 10], ['العبور', 20], ['المستقبل', 30], ['الشروق', 40], ['هليوبوليس الجديدة', 50], ['بدر', 60],
  ['المنطقة الصناعية', 110], ['مدينة المعرفة', 120], ['غرب العاشر', 130], ['العاشر من رمضان', 140], ['مركز المدينة', 150],
  ['الروبيكي', 210], ['حدائق العاصمة', 220], ['مطار العاصمة', 230], ['مدينة الفنون والثقافة', 240],
  ['كاتدرائية الميلاد', 250], ['القيادة الإستراتيجية', 260], ['المدينة الرياضية الدولية', 270], ['العاصمة المركزية', 280],
];
// Migration 1: add the full station list (keeps existing stations and their times).
if (db.prepare('PRAGMA user_version').get().user_version < 1) {
  const up = db.prepare('INSERT INTO stations (name, sort) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET sort = excluded.sort');
  STATIONS.forEach(s => up.run(...s));
  db.exec('PRAGMA user_version = 1');
}
// Migration 2: official departures from Adly Mansour toward Arts & Culture City (LRT poster).
if (db.prepare('PRAGMA user_version').get().user_version < 2) {
  const id = name => db.prepare('SELECT id FROM stations WHERE name = ?').get(name)?.id;
  const from = id('عدلي منصور'), to = id('مدينة الفنون والثقافة');
  if (from && to) {
    const ins = db.prepare('INSERT OR IGNORE INTO trips (station_id, toward_id, arrive, depart, note) VALUES (?, ?, ?, ?, ?)');
    `06:00 06:20 06:34 06:42 06:50 06:58 07:06 07:14 07:22 07:30 07:36 07:44 07:52 08:00 08:08 08:16 08:24 08:32 08:40 08:48 08:56
     09:04 09:12 09:20 09:28 09:36 09:44 09:52 10:00 10:08 10:16 10:24 10:40
     11:00 11:20 11:40 12:00 12:20 12:40 13:00 13:20 13:40 14:00
     14:20 14:28 14:36 14:44 14:52 15:00 15:08 15:16 15:24 15:32 15:40 15:48 15:56 16:04 16:12 16:20 16:28 16:36 16:44
     17:00 17:20 17:40 18:00 18:20 18:40 19:00 19:20 19:40 20:00 20:20 20:45 21:15 21:45 22:15 23:15`
      .split(/\s+/).forEach(t => ins.run(from, to, t, t, 'قيام من أول الخط'));
  }
  db.exec('PRAGMA user_version = 2');
}
if (db.prepare('SELECT COUNT(*) c FROM shuttle').get().c === 0) {
  const ins = db.prepare('INSERT INTO shuttle (direction, time) VALUES (?, ?)');
  // From the university's shuttle sheet (afternoon times converted to 24h).
  ['08:30', '08:45', '09:30', '10:30', '11:30', '12:30', '13:30'].forEach(t => ins.run('to_uni', t));
  ['11:00', '12:00', '13:00', '14:00', '15:00', '16:00'].forEach(t => ins.run('from_uni', t));
}

// Migration 3: guests can send times without an account (user_id becomes optional, guest_name added).
if (db.prepare('PRAGMA user_version').get().user_version < 3) {
  db.exec(`
    PRAGMA foreign_keys = OFF;
    BEGIN;
    CREATE TABLE requests_new (
      id INTEGER PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      guest_name TEXT NOT NULL DEFAULT '',
      station_id INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
      toward_id INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
      arrive TEXT NOT NULL,
      depart TEXT NOT NULL,
      ride_date TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );
    INSERT INTO requests_new (id, user_id, station_id, toward_id, arrive, depart, ride_date, note, status, admin_note, created_at, reviewed_at)
      SELECT id, user_id, station_id, toward_id, arrive, depart, ride_date, note, status, admin_note, created_at, reviewed_at FROM requests;
    DROP TABLE requests;
    ALTER TABLE requests_new RENAME TO requests;
    PRAGMA user_version = 3;
    COMMIT;
    PRAGMA foreign_keys = ON;
  `);
}

// Migration 4: first/last trains of the winter timetable (from 29 Oct 2026), as announced by the
// Ministry of Transport / National Authority for Tunnels and reported by Khalf El-Hadath (17 Nov 2026)
// and Youlyou (27 Nov 2026). Only times both reports give; nothing that conflicts with the station poster.
if (db.prepare('PRAGMA user_version').get().user_version < 4) {
  const id = name => db.prepare('SELECT id FROM stations WHERE name = ?').get(name)?.id;
  const ins = db.prepare('INSERT OR IGNORE INTO trips (station_id, toward_id, arrive, depart, note) VALUES (?, ?, ?, ?, ?)');
  const FIRST = 'أول قطار · الجدول الشتوي (وزارة النقل)', LAST = 'آخر قطار · الجدول الشتوي (وزارة النقل)';
  [
    ['مدينة الفنون والثقافة', 'عدلي منصور', '06:00', FIRST],
    ['مدينة الفنون والثقافة', 'عدلي منصور', '23:20', LAST],
    ['عدلي منصور', 'بدر', '23:40', LAST],
    ['مدينة الفنون والثقافة', 'بدر', '23:40', LAST],
    ['بدر', 'عدلي منصور', '06:01', FIRST],
    ['بدر', 'مدينة المعرفة', '06:25', FIRST],
    ['بدر', 'مدينة المعرفة', '23:30', LAST],
    ['مدينة المعرفة', 'بدر', '06:38', FIRST],
    ['مدينة المعرفة', 'بدر', '23:47', LAST],
  ].forEach(([from, to, t, note]) => {
    const a = id(from), b = id(to);
    if (a && b) ins.run(a, b, t, t, note);
  });
  db.exec('PRAGMA user_version = 4');
}

export default db;
