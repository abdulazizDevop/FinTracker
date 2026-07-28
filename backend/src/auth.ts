// Hisob: parol, PIN, JWT.
//
// Client tomonda ham PBKDF2 hash bor (offline ishlash uchun), lekin
// haqiqiy tekshiruv shu yerda: bcrypt hash bazada, urinishlar hisoblagichi
// ham bazada — sahifani yangilash bloklashni bekor qilmaydi.

import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import type { FastifyRequest } from 'fastify';

import { config } from './config.js';
import { pool } from './db.js';

const BCRYPT_ROUNDS = 12;
const secretKey = new TextEncoder().encode(config.jwtSecret);

interface AccountRow {
  password_hash: string;
  pin_hash: string | null;
  must_change_password: boolean;
  failed_attempts: number;
  locked_until: Date | null;
}

/** Hisob qatorini qaytaradi, birinchi chaqiruvda default parol bilan yaratadi. */
export async function ensureAccount(): Promise<AccountRow> {
  const existing = await pool.query<AccountRow>(
    'SELECT password_hash, pin_hash, must_change_password, failed_attempts, locked_until FROM account WHERE id = 1',
  );
  if (existing.rows[0]) return existing.rows[0];

  const hash = await bcrypt.hash(config.defaultPassword, BCRYPT_ROUNDS);
  // ON CONFLICT — ikkita instans bir vaqtda ko'tarilsa poyga bo'lmasin.
  await pool.query(
    `INSERT INTO account (id, password_hash, must_change_password)
     VALUES (1, $1, TRUE)
     ON CONFLICT (id) DO NOTHING`,
    [hash],
  );

  const created = await pool.query<AccountRow>(
    'SELECT password_hash, pin_hash, must_change_password, failed_attempts, locked_until FROM account WHERE id = 1',
  );
  if (!created.rows[0]) throw new Error('Не удалось создать учётную запись');
  return created.rows[0];
}

export type LoginResult =
  | { ok: true; token: string; mustChangePassword: boolean }
  | { ok: false; reason: 'locked'; secondsLeft: number }
  | { ok: false; reason: 'wrong'; attemptsLeft: number };

async function issueToken(): Promise<string> {
  return new SignJWT({ sub: 'owner' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${config.jwtHours}h`)
    .sign(secretKey);
}

export async function login(password: string): Promise<LoginResult> {
  const account = await ensureAccount();

  if (account.locked_until && account.locked_until.getTime() > Date.now()) {
    return {
      ok: false,
      reason: 'locked',
      secondsLeft: Math.ceil((account.locked_until.getTime() - Date.now()) / 1000),
    };
  }

  const valid = await bcrypt.compare(password, account.password_hash);

  if (valid) {
    await pool.query(
      'UPDATE account SET failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE id = 1',
    );
    return {
      ok: true,
      token: await issueToken(),
      mustChangePassword: account.must_change_password,
    };
  }

  const attempts = account.failed_attempts + 1;
  if (attempts >= config.maxAttempts) {
    await pool.query(
      `UPDATE account
         SET failed_attempts = $1,
             locked_until = now() + ($2 || ' seconds')::interval,
             updated_at = now()
       WHERE id = 1`,
      [attempts, String(config.lockSeconds)],
    );
    return { ok: false, reason: 'locked', secondsLeft: config.lockSeconds };
  }

  await pool.query(
    'UPDATE account SET failed_attempts = $1, updated_at = now() WHERE id = 1',
    [attempts],
  );
  return { ok: false, reason: 'wrong', attemptsLeft: config.maxAttempts - attempts };
}

export type ChangeResult = { ok: true } | { ok: false; error: string };

export async function changePassword(
  oldPassword: string,
  newPassword: string,
): Promise<ChangeResult> {
  const account = await ensureAccount();

  const valid = await bcrypt.compare(oldPassword, account.password_hash);
  if (!valid) return { ok: false, error: 'Текущий пароль неверный' };
  if (newPassword.length < 4) return { ok: false, error: 'Новый пароль минимум 4 символа' };
  if (newPassword === oldPassword) return { ok: false, error: 'Новый пароль совпадает со старым' };

  const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await pool.query(
    `UPDATE account
        SET password_hash = $1,
            must_change_password = $2,
            failed_attempts = 0,
            locked_until = NULL,
            updated_at = now()
      WHERE id = 1`,
    [hash, newPassword === config.defaultPassword],
  );
  return { ok: true };
}

export async function setPin(password: string, pin: string): Promise<ChangeResult> {
  const account = await ensureAccount();

  const valid = await bcrypt.compare(password, account.password_hash);
  if (!valid) return { ok: false, error: 'Пароль неверный' };
  if (!/^\d{4,8}$/.test(pin)) return { ok: false, error: 'PIN-код — от 4 до 8 цифр' };

  const hash = await bcrypt.hash(pin, BCRYPT_ROUNDS);
  await pool.query(
    'UPDATE account SET pin_hash = $1, updated_at = now() WHERE id = 1',
    [hash],
  );
  return { ok: true };
}

export async function verifyPin(pin: string): Promise<{ ok: boolean; token?: string }> {
  const account = await ensureAccount();
  if (!account.pin_hash) return { ok: false };

  const valid = await bcrypt.compare(pin, account.pin_hash);
  if (!valid) return { ok: false };
  return { ok: true, token: await issueToken() };
}

/**
 * `Authorization: Bearer …` sarlavhasini tekshiradi.
 * Xato bo'lsa `null` — chaqiruvchi 401 qaytaradi.
 */
export async function verifyRequest(req: FastifyRequest): Promise<boolean> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return false;
  try {
    await jwtVerify(header.slice(7), secretKey);
    return true;
  } catch {
    return false;
  }
}
