// PostgreSQL ulanishi va migratsiyalar.
//
// Migratsiya oddiy: `migrations/*.sql` fayllari alifbo tartibida bir marta
// bajariladi va `schema_migrations` jadvalida belgilanadi. Bu hajmdagi
// loyihaga alohida migratsiya kutubxonasi ortiqcha.

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

import { config } from './config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
});

export async function migrate(log: (msg: string) => void): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  // dist/ dan ishga tushganda migrations papkasi bir pog'ona yuqorida.
  const candidates = [
    join(__dirname, '..', 'migrations'),
    join(__dirname, '..', '..', 'migrations'),
  ];

  let dir: string | null = null;
  for (const c of candidates) {
    try {
      await readdir(c);
      dir = c;
      break;
    } catch { /* keyingisini sinaymiz */ }
  }
  if (!dir) throw new Error('Папка migrations не найдена');

  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    const { rowCount } = await pool.query(
      'SELECT 1 FROM schema_migrations WHERE name = $1',
      [file],
    );
    if (rowCount) continue;

    const sql = await readFile(join(dir, file), 'utf8');
    const client = await pool.connect();
    try {
      // Har migratsiya o'z tranzaksiyasida — yarim qo'llangan holat qolmaydi.
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      log(`миграция применена: ${file}`);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
}

export async function closePool(): Promise<void> {
  await pool.end();
}
