// «Имран Окна» — mini-backend.
//
// Uchta vazifa: hisob (parol/PIN), push eslatmalar, zaxira nusxalar.
// Biznes ma'lumoti brauzerdagi IndexedDB da qoladi.

import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';

import { config, pushEnabled } from './config.js';
import { closePool, migrate } from './db.js';
import { ensureAccount } from './auth.js';
import { dispatchDueReminders } from './push.js';
import { registerRoutes } from './routes/index.js';

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
    transport: process.env.NODE_ENV === 'production'
      ? undefined
      : { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } },
  },
  // Caddy orqasida turadi — haqiqiy IP sarlavhadan olinadi.
  trustProxy: true,
});

/** Eslatmalarni yuborib turadigan taymer. */
let schedulerTimer: ReturnType<typeof setInterval> | null = null;

async function start(): Promise<void> {
  await app.register(cors, {
    origin: config.corsOrigins,
    credentials: false,
  });

  await app.register(rateLimit, {
    global: false,
    max: 100,
    timeWindow: '1 minute',
  });

  await registerRoutes(app);

  await migrate((msg) => app.log.info(msg));
  await ensureAccount();

  if (pushEnabled) {
    // Har daqiqada vaqti kelgan eslatmalarni yuboramiz.
    schedulerTimer = setInterval(() => {
      dispatchDueReminders()
        .then((n) => { if (n > 0) app.log.info(`отправлено напоминаний: ${n}`); })
        .catch((e) => app.log.error({ err: e }, 'ошибка планировщика'));
    }, 60_000);
    app.log.info('push включён, планировщик запущен');
  } else {
    app.log.warn('VAPID-ключи не заданы — push отключён (остальное работает)');
  }

  await app.listen({ port: config.port, host: config.host });
}

async function shutdown(signal: string): Promise<void> {
  app.log.info(`получен ${signal}, останавливаемся`);
  if (schedulerTimer) clearInterval(schedulerTimer);
  try {
    await app.close();
    await closePool();
  } finally {
    process.exit(0);
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

start().catch((e) => {
  app.log.error({ err: e }, 'не удалось запустить сервер');
  process.exit(1);
});
