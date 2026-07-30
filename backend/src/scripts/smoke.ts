// Backend smoke-test — serverni ko'tarib, HTTP orqali tekshiradi.
//
//   DATABASE_URL=... JWT_SECRET=... npm run smoke
//
// Push yuborish tekshirilmaydi: buning uchun haqiqiy brauzer obunasi kerak.
// Tekshiriladigan narsa — obuna saqlanishi va eslatma navbati.

import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';

import { pool, migrate, closePool } from '../db.js';
import { registerRoutes } from '../routes/index.js';
import { config } from '../config.js';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = '') {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

function eq(name: string, actual: unknown, expected: unknown) {
  check(name, Object.is(actual, expected), `ожидалось ${String(expected)}, получено ${String(actual)}`);
}

const app = Fastify({ logger: false });
await app.register(cors, { origin: true });
await app.register(rateLimit, { global: false, max: 1000, timeWindow: '1 minute' });
await registerRoutes(app);

// Toza holatdan boshlaymiz.
await migrate(() => {});
await pool.query('TRUNCATE account, push_subscriptions, reminders, backups');

interface Res { status: number; body: any }

async function call(
  method: string, url: string, body?: unknown, token?: string,
): Promise<Res> {
  // Tanasiz so'rovga `content-type: application/json` qo'yilsa Fastify bo'sh
  // tanani parse qilishga urinadi va 400 beradi — shuning uchun faqat tana
  // bo'lganda qo'yamiz. Frontend klienti ham shunday ishlaydi.
  const res = await app.inject({
    method: method as 'GET',
    url,
    payload: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  let parsed: unknown = null;
  try { parsed = res.json(); } catch { /* bo'sh javob */ }
  return { status: res.statusCode, body: parsed };
}

// ─────────────────────────────────────────────────────────────
console.log('\n1. Holat va birinchi ishga tushirish');

const health = await call('GET', '/api/health');
eq('health 200', health.status, 200);
check('hisob avtomatik yaratildi', health.body.ok === true);
eq('default parolni o\'zgartirish talab qilinadi', health.body.mustChangePassword, true);
eq('PIN hali yo\'q', health.body.hasPin, false);

// ─────────────────────────────────────────────────────────────
console.log('\n2. Kirish');

const badLogin = await call('POST', '/api/auth/login', { password: 'неверный' });
eq('noto\'g\'ri parol → 401', badLogin.status, 401);
eq('urinishlar qoldi', badLogin.body.attemptsLeft, config.maxAttempts - 1);

const okLogin = await call('POST', '/api/auth/login', { password: config.defaultPassword });
eq('to\'g\'ri parol → 200', okLogin.status, 200);
check('token berildi', typeof okLogin.body.token === 'string' && okLogin.body.token.length > 20);
eq('parolni o\'zgartirish bayrog\'i', okLogin.body.mustChangePassword, true);

const token: string = okLogin.body.token;

// Muvaffaqiyatli kirish hisoblagichni nolga tushiradi
const afterSuccess = await call('POST', '/api/auth/login', { password: 'снова неверный' });
eq('hisoblagich nolga tushgan edi', afterSuccess.body.attemptsLeft, config.maxAttempts - 1);

// ─────────────────────────────────────────────────────────────
console.log('\n3. Himoyalangan endpointlar');

const noToken = await call('GET', '/api/backup');
eq('tokensiz → 401', noToken.status, 401);

const badToken = await call('GET', '/api/backup', undefined, 'мусор.мусор.мусор');
eq('yaroqsiz token → 401', badToken.status, 401);

const withToken = await call('GET', '/api/backup', undefined, token);
eq('token bilan → 200', withToken.status, 200);

// ─────────────────────────────────────────────────────────────
console.log('\n4. Parol va PIN o\'zgartirish');

const wrongOld = await call('POST', '/api/auth/change-password',
  { oldPassword: 'не тот', newPassword: 'newpass99' }, token);
eq('eski parol noto\'g\'ri → 400', wrongOld.status, 400);

const tooShort = await call('POST', '/api/auth/change-password',
  { oldPassword: config.defaultPassword, newPassword: '12' }, token);
eq('juda qisqa parol rad etildi', tooShort.status, 400);

const changed = await call('POST', '/api/auth/change-password',
  { oldPassword: config.defaultPassword, newPassword: 'newpass99' }, token);
eq('parol o\'zgardi', changed.status, 200);

const healthAfter = await call('GET', '/api/health');
eq('mustChangePassword o\'chdi', healthAfter.body.mustChangePassword, false);

const oldGone = await call('POST', '/api/auth/login', { password: config.defaultPassword });
eq('eski parol endi ishlamaydi', oldGone.status, 401);

const newWorks = await call('POST', '/api/auth/login', { password: 'newpass99' });
eq('yangi parol ishlaydi', newWorks.status, 200);
const token2: string = newWorks.body.token;

const pinSet = await call('POST', '/api/auth/change-pin',
  { password: 'newpass99', pin: '4821' }, token2);
eq('PIN o\'rnatildi', pinSet.status, 200);

const badPin = await call('POST', '/api/auth/change-pin',
  { password: 'newpass99', pin: 'abc' }, token2);
eq('harfli PIN rad etildi', badPin.status, 400);

const pinLogin = await call('POST', '/api/auth/pin', { pin: '4821' });
eq('PIN bilan kirish', pinLogin.status, 200);
check('PIN token berdi', typeof pinLogin.body.token === 'string');

const pinWrong = await call('POST', '/api/auth/pin', { pin: '0000' });
eq('noto\'g\'ri PIN → 401', pinWrong.status, 401);

// ─────────────────────────────────────────────────────────────
console.log('\n5. Bloklash');

await pool.query('UPDATE account SET failed_attempts = 0, locked_until = NULL');
let lastStatus = 0;
let lastBody: any = null;
for (let i = 0; i < config.maxAttempts; i++) {
  const r = await call('POST', '/api/auth/login', { password: 'мимо' });
  lastStatus = r.status;
  lastBody = r.body;
}
eq(`${config.maxAttempts} urinishdan keyin bloklandi`, lastBody?.reason, 'locked');
eq('javob 401', lastStatus, 401);

const lockedCorrect = await call('POST', '/api/auth/login', { password: 'newpass99' });
eq('blok paytida to\'g\'ri parol ham o\'tmaydi', lockedCorrect.body?.reason, 'locked');

await pool.query('UPDATE account SET failed_attempts = 0, locked_until = NULL');

// ─────────────────────────────────────────────────────────────
console.log('\n6. Push obunasi');

const sub = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/TEST-ENDPOINT-1',
  keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbpez7KI4CCXg' },
};

const subRes = await call('POST', '/api/push/subscribe', sub, token2);
// VAPID kalitlari testda yo'q — 503 kutiladi; bo'lsa 200.
check('obuna endpointi javob berdi', subRes.status === 200 || subRes.status === 503);

if (subRes.status === 200) {
  const { rows } = await pool.query('SELECT endpoint FROM push_subscriptions');
  eq('obuna bazaga yozildi', rows.length, 1);

  // Takroriy obuna dublikat yaratmasligi kerak
  await call('POST', '/api/push/subscribe', sub, token2);
  const again = await pool.query('SELECT endpoint FROM push_subscriptions');
  eq('takroriy obuna dublikat yaratmadi', again.rows.length, 1);
} else {
  console.log('  · VAPID kalitlari yo\'q — push o\'chirilgan holat tekshirildi');
}

const badSub = await call('POST', '/api/push/subscribe', { endpoint: '' }, token2);
check('bo\'sh obuna rad etildi', badSub.status === 400 || badSub.status === 503);

// ─────────────────────────────────────────────────────────────
console.log('\n7. Eslatmalar navbati');

const remRes = await call('PUT', '/api/reminders', {
  reminders: [
    { taskId: 'task-1', stage: 'day', title: 'Задача', body: 'за сутки', fireAt: '2026-09-01T09:00:00.000Z' },
    { taskId: 'task-1', stage: 'hour', title: 'Задача', body: 'через час', fireAt: '2026-09-02T08:00:00.000Z' },
    { taskId: 'task-2', stage: 'due', title: 'Вторая', body: '', fireAt: '2026-09-03T10:00:00.000Z' },
    { taskId: '', stage: 'due', title: 'Без id', body: '', fireAt: '2026-09-03T10:00:00.000Z' },
    { taskId: 'task-3', stage: 'due', title: 'Кривая дата', body: '', fireAt: 'не дата' },
  ],
}, token2);
eq('yaroqli eslatmalar saqlandi', remRes.body.saved, 3);

const stored = await pool.query('SELECT task_id, stage FROM reminders ORDER BY task_id, stage');
eq('bazada 3 ta yozuv', stored.rows.length, 3);

// Muddat siljitilsa sent_at tozalanishi kerak
await pool.query("UPDATE reminders SET sent_at = now() WHERE task_id = 'task-1'");
await call('PUT', '/api/reminders', {
  reminders: [{ taskId: 'task-1', stage: 'day', title: 'Задача', body: 'новое время', fireAt: '2026-09-05T09:00:00.000Z' }],
}, token2);
const resent = await pool.query(
  "SELECT sent_at, body FROM reminders WHERE task_id = 'task-1' AND stage = 'day'",
);
eq('muddat siljigach qayta yuboriladi', resent.rows[0]?.sent_at, null);
eq('matn yangilandi', resent.rows[0]?.body, 'новое время');

const del = await call('DELETE', '/api/reminders/task-1', undefined, token2);
eq('o\'chirish 200', del.status, 200);
const afterDelete = await pool.query("SELECT 1 FROM reminders WHERE task_id = 'task-1'");
eq('vazifaning barcha bosqichlari o\'chdi', afterDelete.rows.length, 0);

// ─────────────────────────────────────────────────────────────
console.log('\n8. Zaxira nusxalar');

const emptyLatest = await call('GET', '/api/backup/latest', undefined, token2);
eq('zaxira yo\'q → 404', emptyLatest.status, 404);

const payload = { version: 1, data: { products: [{ id: 'p1', name: 'Окно' }] } };
const saved = await call('POST', '/api/backup', { payload, note: 'ручная' }, token2);
eq('zaxira saqlandi', saved.status, 200);
check('id qaytdi', Boolean(saved.body.id));

const noPayload = await call('POST', '/api/backup', { note: 'пусто' }, token2);
eq('ma\'lumotsiz zaxira rad etildi', noPayload.status, 400);

const latest = await call('GET', '/api/backup/latest', undefined, token2);
eq('oxirgi zaxira olindi', latest.status, 200);
eq('mazmun buzilmadi', latest.body.payload.data.products[0].name, 'Окно');

const list = await call('GET', '/api/backup', undefined, token2);
eq('ro\'yxatda bitta', list.body.backups.length, 1);
check('hajm yozildi', list.body.backups[0].size_bytes > 0);

// Eski nusxalar tozalanishini tekshiramiz
for (let i = 0; i < config.backupKeep + 3; i++) {
  await call('POST', '/api/backup', { payload: { i } }, token2);
}
const capped = await pool.query('SELECT count(*)::int AS n FROM backups');
eq(`saqlanadigan nusxalar ${config.backupKeep} tadan oshmadi`, capped.rows[0]?.n, config.backupKeep);

// ─────────────────────────────────────────────────────────────
console.log('\n9. Avtomatik zaxira va kunlik saqlash');

await pool.query('TRUNCATE backups');

const auto = await call('POST', '/api/backup', { payload: { a: 1 }, kind: 'auto' }, token2);
eq('avtomatik nusxa saqlandi', auto.status, 200);
const kinds = await pool.query<{ kind: string }>('SELECT kind FROM backups');
eq('turi «auto» deb yozildi', kinds.rows[0]?.kind, 'auto');

await call('POST', '/api/backup', { payload: { b: 2 } }, token2);
const manual = await pool.query<{ kind: string }>(
  "SELECT kind FROM backups ORDER BY created_at DESC LIMIT 1",
);
eq('tur ko\'rsatilmasa «manual»', manual.rows[0]?.kind, 'manual');

// Eski kunlardagi nusxalar tozalanmasligini tekshiramiz: bugungi kunga
// ko'p nusxa, oldingi kunlarga bittadan qo'yamiz.
await pool.query('TRUNCATE backups');
for (let day = 1; day <= 5; day++) {
  await pool.query(
    `INSERT INTO backups (payload, size_bytes, note, kind, created_at)
     VALUES ('{"d":1}'::jsonb, 10, 'старый', 'auto', now() - ($1 || ' days')::interval)`,
    [String(day)],
  );
}
const oldCount = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM backups');
eq('5 ta eski kun qo\'yildi', oldCount.rows[0]?.n, 5);

// Bugun ko'p avtomatik nusxa — chegaradan oshirib yuboramiz.
for (let i = 0; i < config.backupKeep + 10; i++) {
  await call('POST', '/api/backup', { payload: { i }, kind: 'auto' }, token2);
}

const after = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM backups');
const oldSurvived = await pool.query<{ n: number }>(
  "SELECT count(*)::int AS n FROM backups WHERE note = 'старый'",
);

eq('eski kunlardagi nusxalar saqlanib qoldi', oldSurvived.rows[0]?.n, 5);
check(
  'bugungi nusxalar chegarada ushlandi',
  (after.rows[0]?.n ?? 0) <= config.backupKeep + 5,
  `jami ${after.rows[0]?.n}`,
);

// ─────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(50)}`);
console.log(`Natija: ${passed} o'tdi, ${failed} yiqildi`);
console.log('─'.repeat(50));

await app.close();
await closePool();
process.exit(failed > 0 ? 1 : 0);
