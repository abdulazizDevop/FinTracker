// Sozlamalar, parol va PIN (TZ §8, §9).

import {
  idb,
  defaultNotifyPrefs,
  nowIso,
  type NotifyKey,
  type NotifyPrefs,
  type Settings,
} from '../schema';
import { makeSecret, verifySecret } from '../../lib/crypto';

/** Birinchi deploy va testlar uchun (kelishilgan). Kirishda o'zgartirish so'raladi. */
export const DEFAULT_PASSWORD = '8088';

const MAX_ATTEMPTS = 5;
const LOCK_SECONDS = 60;

const ROW_ID = 'app' as const;

/** Sozlamalar qatorini qaytaradi, birinchi chaqiruvda default bilan yaratadi. */
export async function ensureSettings(): Promise<Settings> {
  const existing = await idb.settings.get(ROW_ID);
  if (existing) return existing;

  const { salt, hash } = await makeSecret(DEFAULT_PASSWORD);
  const fresh: Settings = {
    id: ROW_ID,
    passwordHash: hash,
    passwordSalt: salt,
    pinHash: null,
    pinSalt: null,
    mustChangePassword: 1,
    failedAttempts: 0,
    lockedUntil: null,
    notifications: defaultNotifyPrefs(),
    pushSubscription: null,
    lastBackupAt: null,
    updatedAt: nowIso(),
  };
  // put() — ikkita tab bir vaqtda ochilsa add() «ConstraintError» berardi.
  await idb.settings.put(fresh);
  return fresh;
}

export async function getSettings(): Promise<Settings> {
  return ensureSettings();
}

async function patch(changes: Partial<Settings>): Promise<void> {
  await ensureSettings();
  await idb.settings.update(ROW_ID, { ...changes, updatedAt: nowIso() });
}

// ===== BLOKLASH =====

export interface LockState {
  locked: boolean;
  /** Blok tugashiga qolgan soniya (locked=false bo'lsa 0). */
  secondsLeft: number;
  attemptsLeft: number;
}

export async function getLockState(): Promise<LockState> {
  const s = await ensureSettings();
  if (!s.lockedUntil) {
    return { locked: false, secondsLeft: 0, attemptsLeft: MAX_ATTEMPTS - s.failedAttempts };
  }
  const msLeft = new Date(s.lockedUntil).getTime() - Date.now();
  if (msLeft <= 0) {
    // Muddat o'tgan — hisoblagichni tozalaymiz.
    await patch({ lockedUntil: null, failedAttempts: 0 });
    return { locked: false, secondsLeft: 0, attemptsLeft: MAX_ATTEMPTS };
  }
  return { locked: true, secondsLeft: Math.ceil(msLeft / 1000), attemptsLeft: 0 };
}

// ===== PAROL =====

export type LoginResult =
  | { ok: true }
  | { ok: false; reason: 'locked'; secondsLeft: number }
  | { ok: false; reason: 'wrong'; attemptsLeft: number };

export async function verifyPassword(plain: string): Promise<LoginResult> {
  const lock = await getLockState();
  if (lock.locked) return { ok: false, reason: 'locked', secondsLeft: lock.secondsLeft };

  const s = await ensureSettings();
  const ok = await verifySecret(plain, s.passwordSalt, s.passwordHash);

  if (ok) {
    await patch({ failedAttempts: 0, lockedUntil: null });
    return { ok: true };
  }

  const attempts = s.failedAttempts + 1;
  if (attempts >= MAX_ATTEMPTS) {
    await patch({
      failedAttempts: attempts,
      lockedUntil: new Date(Date.now() + LOCK_SECONDS * 1000).toISOString(),
    });
    return { ok: false, reason: 'locked', secondsLeft: LOCK_SECONDS };
  }

  await patch({ failedAttempts: attempts });
  return { ok: false, reason: 'wrong', attemptsLeft: MAX_ATTEMPTS - attempts };
}

export type ChangeResult = { ok: true } | { ok: false; error: string };

export async function changePassword(
  oldPlain: string,
  newPlain: string,
): Promise<ChangeResult> {
  const s = await ensureSettings();

  // Eski parolni tasdiqlash majburiy (TZ §9).
  const valid = await verifySecret(oldPlain, s.passwordSalt, s.passwordHash);
  if (!valid) return { ok: false, error: 'Текущий пароль неверный' };

  if (newPlain.length < 4) return { ok: false, error: 'Новый пароль минимум 4 символа' };
  if (newPlain === oldPlain) return { ok: false, error: 'Новый пароль совпадает со старым' };

  const { salt, hash } = await makeSecret(newPlain);
  await patch({
    passwordSalt: salt,
    passwordHash: hash,
    // Default parolga qaytarilsa bayroq qayta yoqiladi.
    mustChangePassword: newPlain === DEFAULT_PASSWORD ? 1 : 0,
    failedAttempts: 0,
    lockedUntil: null,
  });
  return { ok: true };
}

// ===== PIN =====

export async function hasPin(): Promise<boolean> {
  const s = await ensureSettings();
  return Boolean(s.pinHash && s.pinSalt);
}

export async function verifyPin(plain: string): Promise<boolean> {
  const s = await ensureSettings();
  if (!s.pinHash || !s.pinSalt) return false;
  return verifySecret(plain, s.pinSalt, s.pinHash);
}

/** PIN o'rnatish/o'zgartirish — har doim parol bilan tasdiqlanadi. */
export async function setPin(passwordPlain: string, newPin: string): Promise<ChangeResult> {
  const s = await ensureSettings();

  const valid = await verifySecret(passwordPlain, s.passwordSalt, s.passwordHash);
  if (!valid) return { ok: false, error: 'Пароль неверный' };

  if (!/^\d{4,8}$/.test(newPin)) return { ok: false, error: 'PIN-код — от 4 до 8 цифр' };

  const { salt, hash } = await makeSecret(newPin);
  await patch({ pinSalt: salt, pinHash: hash });
  return { ok: true };
}

export async function removePin(passwordPlain: string): Promise<ChangeResult> {
  const s = await ensureSettings();
  const valid = await verifySecret(passwordPlain, s.passwordSalt, s.passwordHash);
  if (!valid) return { ok: false, error: 'Пароль неверный' };
  await patch({ pinSalt: null, pinHash: null });
  return { ok: true };
}

// ===== BILDIRISHNOMALAR =====

export async function getNotifyPrefs(): Promise<NotifyPrefs> {
  const s = await ensureSettings();
  // Yangi kalit qo'shilgan bo'lsa (versiya yangilanishi) default bilan to'ldiramiz.
  return { ...defaultNotifyPrefs(), ...s.notifications };
}

export async function setNotifyPref(key: NotifyKey, enabled: boolean): Promise<void> {
  const prefs = await getNotifyPrefs();
  await patch({ notifications: { ...prefs, [key]: enabled } });
}

export async function setAllNotifyPrefs(enabled: boolean): Promise<void> {
  const prefs = await getNotifyPrefs();
  const next = Object.fromEntries(
    Object.keys(prefs).map((k) => [k, enabled]),
  ) as NotifyPrefs;
  await patch({ notifications: next });
}

// ===== BOSHQA =====

export async function setPushSubscription(sub: string | null): Promise<void> {
  await patch({ pushSubscription: sub });
}

export async function markBackupDone(): Promise<void> {
  await patch({ lastBackupAt: nowIso() });
}
