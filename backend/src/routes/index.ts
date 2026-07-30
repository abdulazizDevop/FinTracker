// HTTP endpointlar.
//
// Backend biznes ma'lumotini bilmaydi — u faqat hisob, push va zaxira
// bilan ishlaydi. Shuning uchun marshrutlar bitta faylga sig'adi.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { config, pushEnabled } from '../config.js';
import { pool } from '../db.js';
import {
  changePassword, ensureAccount, login, setPin, verifyPin, verifyRequest,
} from '../auth.js';
import {
  broadcast, deleteReminders, removeSubscription, saveSubscription, upsertReminder,
} from '../push.js';

/**
 * Eski nusxalarni tozalaydi.
 *
 * Ikki qatlam saqlanadi:
 *   • oxirgi `backupKeep` ta nusxa — bugungi ishni bir necha qadam orqaga
 *     qaytarish uchun;
 *   • har kunning oxirgi nusxasi (30 kun) — «kechagi holat» ni tiklash uchun.
 *
 * Faqat «oxirgi N ta» qoldirilsa, avtomatik nusxalar bir soatda o'sha N ni
 * to'ldirib, kechagi ma'lumotni siqib chiqarardi.
 */
async function prune(): Promise<void> {
  await pool.query(
    `DELETE FROM backups
      WHERE id NOT IN (SELECT id FROM backups ORDER BY created_at DESC LIMIT $1)
        AND id NOT IN (
          SELECT DISTINCT ON ((created_at AT TIME ZONE 'UTC')::date) id
            FROM backups
           WHERE created_at > now() - interval '30 days'
           ORDER BY (created_at AT TIME ZONE 'UTC')::date DESC, created_at DESC
        )`,
    [config.backupKeep],
  );
}

/** Himoyalangan endpoint uchun tekshiruv. */
async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  if (await verifyRequest(req)) return true;
  await reply.code(401).send({ error: 'Требуется авторизация' });
  return false;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export async function registerRoutes(app: FastifyInstance): Promise<void> {
  // ── Holat ─────────────────────────────────────────────────────
  app.get('/api/health', async () => {
    const account = await ensureAccount();
    return {
      ok: true,
      pushEnabled,
      vapidPublicKey: pushEnabled ? config.vapidPublicKey : null,
      mustChangePassword: account.must_change_password,
      hasPin: account.pin_hash !== null,
    };
  });

  // ── Auth ──────────────────────────────────────────────────────
  app.post('/api/auth/login', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const body = req.body as Record<string, unknown> | undefined;
    const password = asString(body?.password);
    if (!password) return reply.code(400).send({ error: 'Пароль не передан' });

    const result = await login(password);
    if (!result.ok) return reply.code(401).send(result);
    return result;
  });

  app.post('/api/auth/pin', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const body = req.body as Record<string, unknown> | undefined;
    const pin = asString(body?.pin);
    if (!pin) return reply.code(400).send({ error: 'PIN не передан' });

    const result = await verifyPin(pin);
    if (!result.ok) return reply.code(401).send({ ok: false });
    return result;
  });

  app.post('/api/auth/change-password', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    const body = req.body as Record<string, unknown> | undefined;

    const result = await changePassword(
      asString(body?.oldPassword),
      asString(body?.newPassword),
    );
    if (!result.ok) return reply.code(400).send(result);
    return result;
  });

  app.post('/api/auth/change-pin', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    const body = req.body as Record<string, unknown> | undefined;

    const result = await setPin(asString(body?.password), asString(body?.pin));
    if (!result.ok) return reply.code(400).send(result);
    return result;
  });

  // ── Push ──────────────────────────────────────────────────────
  app.post('/api/push/subscribe', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    if (!pushEnabled) return reply.code(503).send({ error: 'Push не настроен на сервере' });

    const body = req.body as {
      endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown };
    } | undefined;

    const endpoint = asString(body?.endpoint);
    const p256dh = asString(body?.keys?.p256dh);
    const auth = asString(body?.keys?.auth);
    if (!endpoint || !p256dh || !auth) {
      return reply.code(400).send({ error: 'Некорректная подписка' });
    }

    await saveSubscription({ endpoint, keys: { p256dh, auth } }, asString(req.headers['user-agent']));
    return { ok: true };
  });

  app.post('/api/push/unsubscribe', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    const body = req.body as Record<string, unknown> | undefined;
    const endpoint = asString(body?.endpoint);
    if (endpoint) await removeSubscription(endpoint);
    return { ok: true };
  });

  /** Sinov bildirishnomasi — sozlash to'g'ri ekanini tekshirish uchun. */
  app.post('/api/push/test', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    if (!pushEnabled) return reply.code(503).send({ error: 'Push не настроен на сервере' });

    const result = await broadcast({
      title: '🔔 Проверка',
      body: 'Push-уведомления работают',
      tag: 'test',
    });
    return { ok: true, ...result };
  });

  // ── Eslatmalar ────────────────────────────────────────────────
  app.put('/api/reminders', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;

    const body = req.body as { reminders?: unknown } | undefined;
    const list = Array.isArray(body?.reminders) ? body.reminders : [];

    let saved = 0;
    for (const raw of list) {
      const r = raw as Record<string, unknown>;
      const taskId = asString(r.taskId);
      const stage = asString(r.stage);
      const fireAt = asString(r.fireAt);
      if (!taskId || !stage || !fireAt) continue;
      if (Number.isNaN(Date.parse(fireAt))) continue;

      await upsertReminder({
        taskId,
        stage,
        title: asString(r.title) || 'Задача',
        body: asString(r.body),
        fireAt,
      });
      saved++;
    }
    return { ok: true, saved };
  });

  app.delete<{ Params: { taskId: string } }>('/api/reminders/:taskId', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    await deleteReminders(req.params.taskId);
    return { ok: true };
  });

  // ── Zaxira ────────────────────────────────────────────────────
  app.post('/api/backup', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;

    const body = req.body as {
      payload?: unknown; note?: unknown; kind?: unknown;
    } | undefined;

    if (!body?.payload || typeof body.payload !== 'object') {
      return reply.code(400).send({ error: 'Нет данных для сохранения' });
    }

    const kind = body.kind === 'auto' ? 'auto' : 'manual';
    const serialized = JSON.stringify(body.payload);

    const { rows } = await pool.query<{ id: string; created_at: Date }>(
      `INSERT INTO backups (payload, size_bytes, note, kind)
       VALUES ($1::jsonb, $2, $3, $4)
       RETURNING id, created_at`,
      [serialized, Buffer.byteLength(serialized), asString(body.note), kind],
    );

    await prune();

    return { ok: true, id: rows[0]?.id, createdAt: rows[0]?.created_at };
  });

  app.get('/api/backup', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    const { rows } = await pool.query(
      `SELECT id, size_bytes, note, kind, created_at
         FROM backups ORDER BY created_at DESC LIMIT 100`,
    );
    return { backups: rows };
  });

  app.get('/api/backup/latest', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    const { rows } = await pool.query<{ id: string; payload: unknown; created_at: Date }>(
      'SELECT id, payload, created_at FROM backups ORDER BY created_at DESC LIMIT 1',
    );
    if (!rows[0]) return reply.code(404).send({ error: 'Резервных копий нет' });
    return rows[0];
  });

  app.get<{ Params: { id: string } }>('/api/backup/:id', async (req, reply) => {
    if (!(await requireAuth(req, reply))) return;
    const { rows } = await pool.query<{ id: string; payload: unknown; created_at: Date }>(
      'SELECT id, payload, created_at FROM backups WHERE id = $1',
      [req.params.id],
    );
    if (!rows[0]) return reply.code(404).send({ error: 'Не найдено' });
    return rows[0];
  });
}
