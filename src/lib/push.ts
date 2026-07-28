// Web Push obunasi (TZ §8).
//
// Ilova yopiq bo'lganda ham keladigan bildirishnoma uchun uchta narsa kerak:
//   1) Service Worker (src/sw.ts) — xabarni qabul qiladi;
//   2) brauzer obunasi — VAPID ochiq kaliti bilan;
//   3) server — vaqti kelganda push yuboradi.
//
// ⚠️ iOS'da web push faqat ilova «Bosh ekranga qo'shish» orqali PWA sifatida
// o'rnatilgan bo'lsa ishlaydi (iOS 16.4+). Bu brauzerning cheklovi.

import * as api from './api';

export type PushStatus =
  | 'unsupported'      // brauzer qo'llab-quvvatlamaydi
  | 'ios-not-installed' // iOS, lekin bosh ekranga qo'shilmagan
  | 'no-server'        // backend sozlanmagan yoki mavjud emas
  | 'denied'           // foydalanuvchi rad etgan
  | 'off'              // mumkin, lekin obuna yo'q
  | 'on';              // ishlayapti

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    // iPadOS 13+ o'zini Mac deb ko'rsatadi.
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function supported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

export async function getStatus(): Promise<PushStatus> {
  if (!supported()) {
    // iOS'da o'rnatilmagan PWA'da PushManager umuman yo'q — sababini
    // aniq aytamiz, «qo'llab-quvvatlanmaydi» deb chalkashtirmaymiz.
    if (isIOS() && !isStandalone()) return 'ios-not-installed';
    return 'unsupported';
  }
  if (!api.apiConfigured) return 'no-server';
  if (Notification.permission === 'denied') return 'denied';

  const reg = await registration();
  if (!reg) return 'off';

  const sub = await reg.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

/** base64url (VAPID kaliti) → Uint8Array. */
function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export interface EnableResult {
  ok: boolean;
  status: PushStatus;
  error?: string;
}

export async function enablePush(): Promise<EnableResult> {
  const status = await getStatus();

  if (status === 'ios-not-installed') {
    return {
      ok: false,
      status,
      error: 'На iPhone сначала добавьте приложение на экран «Домой» через «Поделиться»',
    };
  }
  if (status === 'unsupported') {
    return { ok: false, status, error: 'Браузер не поддерживает push-уведомления' };
  }
  if (status === 'no-server') {
    return { ok: false, status, error: 'Сервер не настроен' };
  }

  const info = await api.health();
  if (!info) return { ok: false, status: 'no-server', error: 'Сервер недоступен' };
  if (!info.pushEnabled || !info.vapidPublicKey) {
    return { ok: false, status: 'no-server', error: 'На сервере не заданы VAPID-ключи' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, status: 'denied', error: 'Браузер не разрешил уведомления' };
  }

  const reg = await registration();
  if (!reg) return { ok: false, status: 'off', error: 'Service Worker не зарегистрирован' };

  try {
    // Mavjud obuna boshqa VAPID kalitiga tegishli bo'lishi mumkin —
    // shunda `subscribe` xato beradi, avval eskisini olib tashlaymiz.
    const existing = await reg.pushManager.getSubscription();
    if (existing) await existing.unsubscribe();

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(info.vapidPublicKey) as BufferSource,
    });

    const sent = await api.subscribePush(sub.toJSON());
    if (!sent) {
      await sub.unsubscribe();
      return { ok: false, status: 'off', error: 'Сервер не принял подписку' };
    }

    return { ok: true, status: 'on' };
  } catch (e) {
    return {
      ok: false,
      status: 'off',
      error: e instanceof Error ? e.message : 'Не удалось подписаться',
    };
  }
}

export async function disablePush(): Promise<void> {
  const reg = await registration();
  if (!reg) return;

  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;

  await api.unsubscribePush(sub.endpoint);
  await sub.unsubscribe();
}

// ===== ESLATMALARNI SERVERGA YUBORISH =====

import { REMINDER_STAGES } from '../db/repo/tasks';
import type { Task } from '../db/schema';

/**
 * Vazifadan server uchun eslatmalar ro'yxatini yasaydi.
 * O'tib ketgan bosqichlar yuborilmaydi — server ularni darhol jo'natardi.
 */
export function remindersForTask(task: Task, now = new Date()): api.RemoteReminder[] {
  if (!task.dueAt || task.status !== 'open' || task.archived === 1) return [];

  const dueMs = new Date(task.dueAt).getTime();
  const out: api.RemoteReminder[] = [];

  for (const stage of REMINDER_STAGES) {
    const fireMs = dueMs - stage.minutesBefore * 60_000;
    if (fireMs <= now.getTime()) continue;

    out.push({
      taskId: task.id,
      stage: stage.id,
      title: stage.id === 'due' ? '⏰ Срок задачи' : `⏰ Задача — ${stage.label}`,
      body: task.title,
      fireAt: new Date(fireMs).toISOString(),
    });
  }

  return out;
}

/**
 * Barcha ochiq vazifalarning eslatmalarini serverga yuboradi.
 * Server yo'q bo'lsa jimgina `false` qaytaradi.
 */
export async function syncReminders(tasks: Task[]): Promise<boolean> {
  if (!api.apiConfigured || !api.hasToken()) return false;

  const reminders = tasks.flatMap((t) => remindersForTask(t));
  return api.pushReminders(reminders);
}
