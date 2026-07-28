// Web Push (VAPID) — telefon qulflangan bo'lsa ham keladigan bildirishnoma.
//
// Ilova yopiq bo'lganda brauzer o'zi push serverdan xabar oladi va Service
// Worker uni ko'rsatadi. Shuning uchun eslatma vaqti serverda saqlanadi.
//
// VAPID kalitlari berilmagan bo'lsa modul jim ishlaydi: qolgan endpointlar
// buzilmaydi, faqat push yuborilmaydi.

import webpush from 'web-push';

import { config, pushEnabled } from './config.js';
import { pool } from './db.js';

let configured = false;

function ensureConfigured(): boolean {
  if (!pushEnabled) return false;
  if (!configured) {
    webpush.setVapidDetails(
      config.vapidSubject,
      config.vapidPublicKey,
      config.vapidPrivateKey,
    );
    configured = true;
  }
  return true;
}

export interface SubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export async function saveSubscription(
  sub: SubscriptionInput,
  userAgent: string,
): Promise<void> {
  await pool.query(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_agent, last_seen)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (endpoint) DO UPDATE
       SET p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth,
           user_agent = EXCLUDED.user_agent,
           last_seen = now()`,
    [sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent.slice(0, 300)],
  );
}

export async function removeSubscription(endpoint: string): Promise<void> {
  await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
}

export interface PushPayload {
  title: string;
  body: string;
  tag?: string;
}

export interface SendResult {
  sent: number;
  removed: number;
}

/**
 * Barcha obunalarga yuboradi. Brauzer 404/410 qaytarsa obuna o'lgan —
 * uni bazadan olib tashlaymiz, aks holda jadval o'lik yozuvlar bilan to'ladi.
 */
export async function broadcast(payload: PushPayload): Promise<SendResult> {
  if (!ensureConfigured()) return { sent: 0, removed: 0 };

  const { rows } = await pool.query<{ endpoint: string; p256dh: string; auth: string }>(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions',
  );

  const body = JSON.stringify(payload);
  let sent = 0;
  let removed = 0;

  await Promise.all(rows.map(async (row) => {
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        body,
      );
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await removeSubscription(row.endpoint);
        removed++;
      }
      // Boshqa xatolar (tarmoq, 5xx) — keyingi urinishda qayta yuboriladi.
    }
  }));

  return { sent, removed };
}

// ===== ESLATMALAR =====

export interface ReminderInput {
  taskId: string;
  stage: string;
  title: string;
  body: string;
  fireAt: string;
}

export async function upsertReminder(r: ReminderInput): Promise<void> {
  await pool.query(
    `INSERT INTO reminders (task_id, stage, title, body, fire_at, sent_at)
     VALUES ($1, $2, $3, $4, $5, NULL)
     ON CONFLICT (task_id, stage) DO UPDATE
       SET title = EXCLUDED.title,
           body = EXCLUDED.body,
           fire_at = EXCLUDED.fire_at,
           -- Muddat siljitilsa qayta yuborilishi kerak.
           sent_at = NULL`,
    [r.taskId, r.stage, r.title, r.body, r.fireAt],
  );
}

export async function deleteReminders(taskId: string): Promise<void> {
  await pool.query('DELETE FROM reminders WHERE task_id = $1', [taskId]);
}

/**
 * Vaqti kelgan eslatmalarni yuboradi.
 *
 * `FOR UPDATE SKIP LOCKED` — bir nechta instans ishlayotgan bo'lsa ham
 * bitta eslatma ikki marta yuborilmaydi.
 */
export async function dispatchDueReminders(): Promise<number> {
  if (!ensureConfigured()) return 0;

  const client = await pool.connect();
  let dispatched = 0;

  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{
      task_id: string; stage: string; title: string; body: string;
    }>(
      `SELECT task_id, stage, title, body
         FROM reminders
        WHERE sent_at IS NULL AND fire_at <= now()
        ORDER BY fire_at
        LIMIT 50
          FOR UPDATE SKIP LOCKED`,
    );

    for (const row of rows) {
      await broadcast({ title: row.title, body: row.body, tag: `task:${row.task_id}` });
      await client.query(
        'UPDATE reminders SET sent_at = now() WHERE task_id = $1 AND stage = $2',
        [row.task_id, row.stage],
      );
      dispatched++;
    }

    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  return dispatched;
}
