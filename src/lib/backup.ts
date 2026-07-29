// JSON zaxira / tiklash va Excel eksport (TZ §3).
//
// Eski ilovada «zaxira» o'sha localStorage ichida edi — brauzer ma'lumotini
// tozalasa asl nusxa bilan birga yo'qolardi. Endi zaxira **fayl** sifatida
// yuklab olinadi.
//
// `xlsx` (SheetJS) dinamik import qilinadi — u faqat eksport bosilganda kerak.

import { idb } from '../db/schema';
import { formatDate, formatDateTime } from './format';

const BACKUP_VERSION = 1;

interface BackupFile {
  version: number;
  app: 'imran-okna';
  createdAt: string;
  data: Record<string, unknown[]>;
}

const TABLE_NAMES = [
  'products', 'invoices', 'returns', 'debts', 'debtPayments', 'incomes',
  'expenses', 'budgets', 'tasks', 'goals', 'goalContributions',
] as const;

/** Butun bazani JSON'ga yig'adi (sozlamalar — parol hash'i kirmaydi). */
export async function buildBackup(): Promise<BackupFile> {
  const data: Record<string, unknown[]> = {};
  for (const name of TABLE_NAMES) {
    data[name] = await idb.table(name).toArray();
  }
  return {
    version: BACKUP_VERSION,
    app: 'imran-okna',
    createdAt: new Date().toISOString(),
    data,
  };
}

export async function exportBackupJson(): Promise<string> {
  return JSON.stringify(await buildBackup(), null, 2);
}

export interface RestoreResult {
  restored: Record<string, number>;
  total: number;
}

/**
 * Zaxiradan tiklaydi — **mavjud ma'lumot to'liq almashtiriladi**.
 * Hammasi bitta transaction ichida: yarim tiklangan holat qolmaydi.
 */
export async function restoreBackupJson(json: string): Promise<RestoreResult> {
  let parsed: BackupFile;
  try {
    parsed = JSON.parse(json) as BackupFile;
  } catch {
    throw new Error('Файл повреждён — это не JSON');
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.data) {
    throw new Error('Неверный формат резервной копии');
  }
  if (parsed.app && parsed.app !== 'imran-okna') {
    throw new Error('Резервная копия от другого приложения');
  }

  const tables = TABLE_NAMES.map((n) => idb.table(n));
  const restored: Record<string, number> = {};

  await idb.transaction('rw', tables, async () => {
    for (const name of TABLE_NAMES) {
      const rows = parsed.data[name];
      await idb.table(name).clear();
      if (Array.isArray(rows) && rows.length > 0) {
        await idb.table(name).bulkAdd(rows);
        restored[name] = rows.length;
      } else {
        restored[name] = 0;
      }
    }
  });

  return {
    restored,
    total: Object.values(restored).reduce((s, n) => s + n, 0),
  };
}

/** Brauzerda faylni yuklab olishga majbur qiladi. */
export function downloadFile(filename: string, content: BlobPart, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  // Klik navbatga qo'yilgandan keyin bo'shatamiz.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

// ===== EXCEL =====

export interface SheetSpec {
  name: string;
  rows: Record<string, string | number>[];
}

/** Bir nechta varaqli .xlsx yasaydi va yuklab beradi. */
export async function downloadExcel(filename: string, sheets: SheetSpec[]): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  for (const sheet of sheets) {
    const ws = XLSX.utils.json_to_sheet(sheet.rows.length > 0 ? sheet.rows : [{}]);
    // Excel varaq nomi 31 belgidan oshmasligi kerak.
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  downloadFile(
    filename,
    out,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
}

/** Butun baza bo'yicha Excel — har bo'lim alohida varaq. */
export async function buildAllSheets(): Promise<SheetSpec[]> {
  const [products, invoices, debts, payments, incomes, expenses, tasks, goals] =
    await Promise.all([
      idb.products.toArray(),
      idb.invoices.toArray(),
      idb.debts.toArray(),
      idb.debtPayments.toArray(),
      idb.incomes.toArray(),
      idb.expenses.toArray(),
      idb.tasks.toArray(),
      idb.goals.toArray(),
    ]);

  const debtById = new Map(debts.map((d) => [d.id, d]));

  return [
    {
      name: 'Товары',
      rows: products.map((p) => ({
        'Наименование': p.name,
        'Ед. изм.': p.unit,
        'Цена закупки': p.purchasePrice,
        'Цена продажи': p.salePrice,
        'Остаток': p.quantity,
        'В архиве': p.archived === 1 ? 'да' : 'нет',
      })),
    },
    {
      name: 'Накладные',
      rows: invoices.map((i) => ({
        'Номер': i.number,
        'Тип': i.kind === 'sale' ? 'Продажа' : 'Приход',
        'Контрагент': i.customer,
        'Позиций': i.items.length,
        'Операция': i.paymentType === 'credit' ? 'В долг'
          : i.paymentType === 'consignment' ? 'Реализация' : 'Наличные',
        'Сумма': i.total,
        'Дата': formatDate(i.date),
      })),
    },
    {
      name: 'Доходы',
      rows: incomes.map((i) => ({
        'Описание': i.description,
        'Категория': i.category,
        'Сумма': i.amount,
        'Источник': i.source === 'sale' ? 'Продажа'
          : i.source === 'debt_payment' ? 'Оплата долга' : 'Вручную',
        'Дата': formatDate(i.date),
      })),
    },
    {
      name: 'Расходы',
      rows: expenses.map((e) => ({
        'Описание': e.description,
        'Категория': e.category,
        'Сумма': e.amount,
        'Дата': formatDate(e.date),
      })),
    },
    {
      name: 'Долги',
      rows: debts.map((d) => ({
        'Направление': d.direction === 'owed' ? 'Мне должны' : 'Я должен',
        'Контрагент': d.person,
        'Сумма долга': d.originalAmount,
        'Оплачено': d.originalAmount - d.remainingAmount,
        'Остаток': d.remainingAmount,
        'Статус': d.status === 'closed' ? 'Закрыт' : 'Активен',
        'В архиве': d.archived === 1 ? 'да' : 'нет',
        'Заметка': d.note,
        'Дата': formatDate(d.date),
      })),
    },
    {
      name: 'Оплаты долгов',
      rows: payments.map((p) => ({
        'Контрагент': debtById.get(p.debtId)?.person ?? '—',
        'Сумма': p.amount,
        'Дата': formatDate(p.date),
      })),
    },
    {
      name: 'Задачи',
      rows: tasks.map((t) => ({
        'Название': t.title,
        'Описание': t.description,
        'Приоритет': t.priority === 'high' ? 'Высокий'
          : t.priority === 'low' ? 'Низкий' : 'Обычный',
        'Статус': t.status === 'done' ? 'Выполнена' : 'Активна',
        'Срок': t.dueAt ? formatDateTime(t.dueAt) : '',
      })),
    },
    {
      name: 'Цели',
      rows: goals.map((g) => ({
        'Название': g.name,
        'Описание': g.description,
        'Цель': g.targetAmount,
        'Накоплено': g.currentAmount,
        'Осталось': Math.max(0, g.targetAmount - g.currentAmount),
        'Прогресс %': g.targetAmount > 0
          ? Number(((g.currentAmount / g.targetAmount) * 100).toFixed(1))
          : 0,
        'Автопополнение %': g.autoFundPercent,
        'Дедлайн': g.deadline ? formatDate(g.deadline) : '',
        'Статус': g.status === 'done' ? 'Достигнута' : 'В работе',
      })),
    },
  ];
}
