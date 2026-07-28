// VAPID kalitlarini generatsiya qiladi.
//
//   npm run vapid
//
// Chiqqan qiymatlarni `.env` ga ko'chiring. Kalitlar bir marta yaratiladi:
// ularni almashtirsangiz barcha mavjud push obunalari kuchini yo'qotadi.

import webpush from 'web-push';

const keys = webpush.generateVAPIDKeys();

console.log('\nДобавьте в .env:\n');
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:ваша@почта.ru\n');
console.log('Публичный ключ также нужен фронтенду — он получит его из /api/health.\n');
