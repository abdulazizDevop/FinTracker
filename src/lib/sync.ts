// Serverga avtomatik zaxira.
//
// Ma'lumot brauzerdagi IndexedDB da yashaydi, va bu shuni anglatadiki
// brauzer ma'lumotini tozalash — telefonni almashtirish, «Данные сайтов»
// dan o'chirish, qurilmani yo'qotish — hammasini yo'q qiladi. Qo'lda
// «Сохранить» bosish esdan chiqadi, aynan shu bo'ldi ham.
//
// Shuning uchun har o'zgarishdan keyin nusxa serverga o'zi yuboriladi, va
// baza bo'sh bo'lsa ilova serverdagi nusxani taklif qiladi. Amalda bu
// «ma'lumot serverda, telefon esa oyna» degani.
//
// Bu **jonli sinxronizatsiya emas**: ikkita qurilmada bir vaqtda ishlansa,
// oxirgi yuborgan g'olib chiqadi. Bir kishilik biznes uchun bu yetarli.

import { idb } from '../db/schema';
import * as api from './api';
import { buildBackup } from './backup';
import { markBackupDone } from '../db/repo/settings';

/** O'zgarishdan keyin shuncha kutamiz — har bosishda so'rov ketmasin. */
const DEBOUNCE_MS = 20_000;
/** Ikki yuklash orasidagi eng kam vaqt. */
const MIN_INTERVAL_MS = 60_000;

const LAST_SYNC_KEY = 'imran_last_sync';

export type SyncState =
  | { status: 'off' }                                  // server sozlanmagan
  | { status: 'idle'; lastAt: string | null }
  | { status: 'pending'; lastAt: string | null }       // o'zgarish bor, navbatda
  | { status: 'syncing'; lastAt: string | null }
  | { status: 'error'; lastAt: string | null; error: string };

type Listener = (state: SyncState) => void;

let dirty = false;
let syncing = false;
let lastUploadMs = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let lastError: string | null = null;

const listeners = new Set<Listener>();

function lastSyncAt(): string | null {
  try { return localStorage.getItem(LAST_SYNC_KEY); } catch { return null; }
}

function currentState(): SyncState {
  if (!api.apiConfigured) return { status: 'off' };
  const lastAt = lastSyncAt();
  if (syncing) return { status: 'syncing', lastAt };
  if (lastError) return { status: 'error', lastAt, error: lastError };
  if (dirty) return { status: 'pending', lastAt };
  return { status: 'idle', lastAt };
}

function emit(): void {
  const state = currentState();
  for (const l of listeners) l(state);
}

export function subscribeSync(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentState());
  return () => { listeners.delete(listener); };
}

export function getSyncState(): SyncState {
  return currentState();
}

/**
 * Nusxani serverga yuboradi.
 * `force` — kutish oralig'ini e'tiborsiz qoldiradi (qo'lda bosilganda).
 */
export async function flush(force = false): Promise<boolean> {
  if (!api.apiConfigured || !api.hasToken()) return false;
  if (syncing) return false;
  if (!dirty && !force) return false;

  const since = Date.now() - lastUploadMs;
  if (!force && since < MIN_INTERVAL_MS) {
    // Hali erta — keyinroq qayta urinamiz.
    schedule(MIN_INTERVAL_MS - since);
    return false;
  }

  syncing = true;
  emit();

  try {
    const payload = await buildBackup();
    const res = await api.uploadBackup(payload, 'автоматически', 'auto');

    if (res.ok) {
      dirty = false;
      lastError = null;
      lastUploadMs = Date.now();
      const stamp = new Date().toISOString();
      try { localStorage.setItem(LAST_SYNC_KEY, stamp); } catch { /* private mode */ }
      await markBackupDone();
      return true;
    }

    lastError = res.error ?? 'Не удалось сохранить';
    return false;
  } catch (e) {
    lastError = e instanceof Error ? e.message : 'Не удалось сохранить';
    return false;
  } finally {
    syncing = false;
    emit();
  }
}

function schedule(delay = DEBOUNCE_MS): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void flush(); }, delay);
}

/** Har yozuvdan keyin chaqiriladi. */
function markDirty(): void {
  if (!api.apiConfigured) return;
  dirty = true;
  emit();
  schedule();
}

/**
 * Dexie'ning barcha yozuv operatsiyalarini ushlaydi.
 *
 * `liveQuery` bilan kuzatish yetarli emas: masalan mahsulot nomini
 * tahrirlash jadval sonini o'zgartirmaydi va e'tibordan chetda qolardi.
 * DBCore darajasidagi middleware esa har qanday `add/put/delete` ni ko'radi.
 */
function installChangeTracker(): void {
  idb.use({
    stack: 'dbcore',
    name: 'syncChangeTracker',
    create: (downlevel) => ({
      ...downlevel,
      table: (tableName) => {
        const table = downlevel.table(tableName);
        return {
          ...table,
          mutate: async (req) => {
            const res = await table.mutate(req);
            // Sozlamalar jadvali har kirishda o'zgaradi (urinishlar
            // hisoblagichi) — uni o'zgarish deb hisoblamaymiz, aks holda
            // har kirishda keraksiz yuklash ketardi.
            if (tableName !== 'settings') markDirty();
            return res;
          },
        };
      },
    }),
  });
}

/** Ilova ishga tushganda bir marta chaqiriladi. */
export function startSync(): void {
  if (started || !api.apiConfigured) return;
  started = true;

  installChangeTracker();

  // Ilova fonga ketayotganda saqlab qolamiz — telefon PWA ni istalgan
  // paytda «uxlatishi» mumkin, va kutib turgan o'zgarish yo'qolardi.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && dirty) void flush(true);
  });
  window.addEventListener('pagehide', () => { if (dirty) void flush(true); });

  // Internet qaytganda kutib turgan o'zgarishni yuboramiz.
  window.addEventListener('online', () => { if (dirty) void flush(true); });
}

// ===== TIKLASH =====

export interface RestoreOffer {
  createdAt: string;
  /** Nusxadagi yozuvlar soni — foydalanuvchi nima tiklanishini ko'rsin. */
  records: number;
}

/** Lokal bazada biznes ma'lumoti bormi. */
export async function localHasData(): Promise<boolean> {
  const counts = await Promise.all([
    idb.products.count(),
    idb.invoices.count(),
    idb.incomes.count(),
    idb.expenses.count(),
    idb.debts.count(),
  ]);
  return counts.some((n) => n > 0);
}

/**
 * Baza bo'sh, lekin serverda nusxa bor — tiklashni taklif qilamiz.
 *
 * Bu aynan brauzer ma'lumoti tozalangan yoki telefon almashtirilgan
 * holat: ilova bo'shligicha ochilmaydi, balki nima borligini aytadi.
 */
export async function checkRestoreOffer(): Promise<RestoreOffer | null> {
  if (!api.apiConfigured || !api.hasToken()) return null;
  if (await localHasData()) return null;

  const list = await api.listBackups();
  const newest = list[0];
  if (!newest) return null;

  const payload = await api.fetchLatestBackup();
  if (!payload || typeof payload !== 'object') return null;

  const data = (payload as { data?: Record<string, unknown[]> }).data ?? {};
  const records = Object.values(data).reduce(
    (sum, rows) => sum + (Array.isArray(rows) ? rows.length : 0),
    0,
  );
  if (records === 0) return null;

  return { createdAt: newest.created_at, records };
}
