// Backend klienti.
//
// Backend **ixtiyoriy**: u yo'q bo'lsa ham ilova to'liq ishlaydi — ma'lumot
// IndexedDB da, parol lokal hash bilan tekshiriladi. Server uchta narsani
// qo'shadi: telefon qulflanganda keladigan push, serverdagi zaxira va
// parolning server tomonda tekshirilishi.
//
// Shu sababli har chaqiruv xatoni yutadi va `null` qaytaradi — tarmoq yo'qligi
// hech qachon ekranni buzmasligi kerak.

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const TOKEN_KEY = 'imran_api_token';

export const apiConfigured = BASE.length > 0;

export interface HealthInfo {
  ok: boolean;
  pushEnabled: boolean;
  vapidPublicKey: string | null;
  mustChangePassword: boolean;
  hasPin: boolean;
}

function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* private mode */ }
}

export function hasToken(): boolean {
  return getToken() !== null;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly body?: unknown) {
    super(message);
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
  timeoutMs?: number;
}

/**
 * So'rov yuboradi. Tarmoq xatosi bo'lsa `ApiError(0, …)` tashlanadi —
 * chaqiruvchi buni «server yo'q» deb tushunadi.
 */
async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!apiConfigured) throw new ApiError(0, 'Сервер не настроен');

  const { method = 'GET', body, auth = true, timeoutMs = 10_000 } = options;

  const headers: Record<string, string> = {};
  // Tanasiz so'rovga content-type qo'ymaymiz: Fastify bo'sh tanani JSON deb
  // parse qilishga urinib 400 qaytaradi.
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (auth) {
    const token = getToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, 'Сервер недоступен');
  } finally {
    clearTimeout(timer);
  }

  let parsed: unknown = null;
  try { parsed = await res.json(); } catch { /* bo'sh javob */ }

  if (res.status === 401 && auth) {
    // Token muddati tugagan — keyingi kirishda yangisi olinadi.
    setToken(null);
  }

  if (!res.ok) {
    const message = (parsed as { error?: string } | null)?.error ?? `Ошибка ${res.status}`;
    throw new ApiError(res.status, message, parsed);
  }

  return parsed as T;
}

/** Server bor-yo'qligini tekshiradi. Yo'q bo'lsa `null`. */
export async function health(): Promise<HealthInfo | null> {
  if (!apiConfigured) return null;
  try {
    return await request<HealthInfo>('/api/health', { auth: false, timeoutMs: 4000 });
  } catch {
    return null;
  }
}

// ===== AUTH =====

export type ServerLogin =
  | { ok: true; mustChangePassword: boolean }
  | { ok: false; reason: 'locked'; secondsLeft: number }
  | { ok: false; reason: 'wrong'; attemptsLeft: number }
  | { ok: false; reason: 'offline' };

export async function login(password: string): Promise<ServerLogin> {
  try {
    const res = await request<{ token: string; mustChangePassword: boolean }>(
      '/api/auth/login',
      { method: 'POST', body: { password }, auth: false },
    );
    setToken(res.token);
    return { ok: true, mustChangePassword: res.mustChangePassword };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      const body = e.body as { reason?: string; secondsLeft?: number; attemptsLeft?: number } | null;
      if (body?.reason === 'locked') {
        return { ok: false, reason: 'locked', secondsLeft: body.secondsLeft ?? 60 };
      }
      return { ok: false, reason: 'wrong', attemptsLeft: body?.attemptsLeft ?? 0 };
    }
    return { ok: false, reason: 'offline' };
  }
}

export async function changePassword(
  oldPassword: string,
  newPassword: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await request('/api/auth/change-password', {
      method: 'POST',
      body: { oldPassword, newPassword },
    });
    return { ok: true };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, error: e.message };
    return { ok: false, error: 'Сервер недоступен' };
  }
}

export async function changePin(
  password: string,
  pin: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await request('/api/auth/change-pin', { method: 'POST', body: { password, pin } });
    return { ok: true };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, error: e.message };
    return { ok: false, error: 'Сервер недоступен' };
  }
}

// ===== PUSH =====

export async function subscribePush(sub: PushSubscriptionJSON): Promise<boolean> {
  try {
    await request('/api/push/subscribe', { method: 'POST', body: sub });
    return true;
  } catch {
    return false;
  }
}

export async function unsubscribePush(endpoint: string): Promise<void> {
  try {
    await request('/api/push/unsubscribe', { method: 'POST', body: { endpoint } });
  } catch { /* obuna baribir brauzerda o'chiriladi */ }
}

export async function sendTestPush(): Promise<{ ok: boolean; error?: string }> {
  try {
    await request('/api/push/test', { method: 'POST', body: {} });
    return { ok: true };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, error: e.message };
    return { ok: false, error: 'Сервер недоступен' };
  }
}

// ===== ESLATMALAR =====

export interface RemoteReminder {
  taskId: string;
  stage: string;
  title: string;
  body: string;
  fireAt: string;
}

export async function pushReminders(reminders: RemoteReminder[]): Promise<boolean> {
  if (reminders.length === 0) return true;
  try {
    await request('/api/reminders', { method: 'PUT', body: { reminders } });
    return true;
  } catch {
    return false;
  }
}

export async function dropReminders(taskId: string): Promise<void> {
  try {
    await request(`/api/reminders/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
  } catch { /* keyingi sinxronizatsiyada tozalanadi */ }
}

// ===== ZAXIRA =====

export interface BackupMeta {
  id: string;
  size_bytes: number;
  note: string;
  kind?: 'auto' | 'manual';
  created_at: string;
}

export async function uploadBackup(
  payload: unknown,
  note = '',
  kind: 'auto' | 'manual' = 'manual',
): Promise<{ ok: boolean; error?: string }> {
  try {
    await request('/api/backup', {
      method: 'POST',
      body: { payload, note, kind },
      timeoutMs: 30_000,
    });
    return { ok: true };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, error: e.message };
    return { ok: false, error: 'Сервер недоступен' };
  }
}

export async function listBackups(): Promise<BackupMeta[]> {
  try {
    const res = await request<{ backups: BackupMeta[] }>('/api/backup');
    return res.backups;
  } catch {
    return [];
  }
}

export async function fetchLatestBackup(): Promise<unknown | null> {
  try {
    const res = await request<{ payload: unknown }>('/api/backup/latest', { timeoutMs: 30_000 });
    return res.payload;
  } catch {
    return null;
  }
}
