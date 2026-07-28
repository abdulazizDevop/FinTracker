/// <reference lib="webworker" />

// Service Worker — offline kesh va push bildirishnomalar.
//
// Push aynan shu yerda qabul qilinadi: ilova yopiq bo'lganda ham brauzer
// SW ni uyg'otadi va bildirishnomani ko'rsatadi. Ilova ichidagi kod bu
// paytda umuman ishlamayapti.

import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope;

// Vite build paytida bu yerga fayllar ro'yxatini qo'yadi.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Yangi versiya chiqqanda kutmasdan almashamiz — foydalanuvchi ikki marta
// yopib ochishi shart bo'lmasin.
self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

interface PushPayload {
  title?: string;
  body?: string;
  tag?: string;
}

self.addEventListener('push', (event) => {
  let payload: PushPayload = {};
  try {
    payload = (event.data?.json() as PushPayload) ?? {};
  } catch {
    // Ba'zi push servislari oddiy matn yuboradi.
    payload = { body: event.data?.text() ?? '' };
  }

  const title = payload.title || 'Имран Окна';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body ?? '',
      tag: payload.tag,
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      // Eslatma muhim — foydalanuvchi bosmaguncha turadi.
      requireInteraction: false,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  // Ilova allaqachon ochiq bo'lsa — o'sha oynani ko'taramiz, yangisini
  // ochmaymiz.
  event.waitUntil((async () => {
    const clientList = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });

    for (const client of clientList) {
      if ('focus' in client) return client.focus();
    }
    return self.clients.openWindow('/');
  })());
});
