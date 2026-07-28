// Bildirishnomalar (TZ §8).
//
// Har bir hodisa turi sozlamalarda alohida yoqiladi/o'chiriladi. Bu yerda
// faqat **lokal** bildirishnoma — ilova ochiq yoki fonda bo'lganda ishlaydi.
// Telefon qulflangandagi eslatma Faza 5 da server push orqali qo'shiladi.

import { getNotifyPrefs } from '../db/repo/settings';
import type { NotifyKey } from '../db/schema';

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (!notificationsSupported()) return 'unsupported';
  return Notification.permission;
}

/** Ruxsat so'raydi. Foydalanuvchi harakatiga javoban chaqirilishi kerak. */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!notificationsSupported()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

/**
 * Bildirishnoma yuboradi — agar shu tur sozlamalarda yoqilgan bo'lsa.
 * Xato hech qachon chaqiruvchiga qaytmaydi: bildirishnoma yuborilmagani
 * sotuvni yoki saqlashni to'xtatmasligi kerak.
 */
export async function notify(key: NotifyKey, title: string, body: string): Promise<void> {
  try {
    if (!notificationsSupported() || Notification.permission !== 'granted') return;
    const prefs = await getNotifyPrefs();
    if (!prefs[key]) return;
    new Notification(title, { body, tag: key });
  } catch {
    /* bildirishnoma — ikkinchi darajali, jimgina o'tkazib yuboriladi */
  }
}
