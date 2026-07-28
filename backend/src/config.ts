// Konfiguratsiya — hammasi muhit o'zgaruvchilaridan.
//
// Sirlar (JWT_SECRET, VAPID kalitlari) kodda yo'q: ular `.env` faylda
// yoki serverdagi muhitda turadi.

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Не задана переменная окружения ${name}. Скопируйте .env.example в .env и заполните.`,
    );
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

export const config = {
  port: Number(optional('PORT', '3000')),
  host: optional('HOST', '0.0.0.0'),

  databaseUrl: required('DATABASE_URL'),

  /** JWT imzolash kaliti — kamida 32 belgi. */
  jwtSecret: required('JWT_SECRET'),
  /** Sessiya muddati (soat). */
  jwtHours: Number(optional('JWT_HOURS', '12')),

  /** Web Push (VAPID). Bo'sh bo'lsa push o'chiriladi, qolgani ishlaydi. */
  vapidPublicKey: optional('VAPID_PUBLIC_KEY', ''),
  vapidPrivateKey: optional('VAPID_PRIVATE_KEY', ''),
  vapidSubject: optional('VAPID_SUBJECT', 'mailto:admin@example.com'),

  /** CORS uchun ruxsat etilgan manzillar, vergul bilan. */
  corsOrigins: optional('CORS_ORIGINS', 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  /** Birinchi ishga tushirishdagi parol (kelishilgan). */
  defaultPassword: optional('DEFAULT_PASSWORD', '8088'),

  /** Serverda saqlanadigan zaxiralar soni. */
  backupKeep: Number(optional('BACKUP_KEEP', '30')),

  /** Kirish urinishlari chegarasi. */
  maxAttempts: Number(optional('MAX_ATTEMPTS', '5')),
  lockSeconds: Number(optional('LOCK_SECONDS', '60')),
} as const;

export const pushEnabled = Boolean(config.vapidPublicKey && config.vapidPrivateKey);
