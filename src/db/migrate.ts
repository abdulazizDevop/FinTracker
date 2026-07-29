// localStorage → IndexedDB bir martalik ko'chirish.
//
// Eski baza (`fintracker_db`) **o'chirilmaydi** — ko'chirish noto'g'ri ketsa
// qaytish uchun joyida qoladi. Takroriy ishga tushirishdan bayroq himoya qiladi.

import {
  idb,
  newId,
  nowIso,
  normalizeUnit,
  defaultNotifyPrefs,
  type Budget,
  type Debt,
  type Expense,
  type Goal,
  type Income,
  type Invoice,
  type Settings,
  type Task,
} from './schema';
import { makeSecret } from '../lib/crypto';
import { DEFAULT_PASSWORD } from './repo/settings';

const OLD_DB_KEY = 'fintracker_db';
const MIGRATED_KEY = 'imran_migrated_at';

/** Eski app dagi «Касса» kategoriyasi — sotuvdan yaratilgan daromadlar. */
const CASH_CATEGORY = 'Касса';

interface OldTransaction {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  description: string;
  date: string;
  createdAt: string;
}

interface OldGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  createdAt: string;
}

interface OldBudget {
  id: string;
  category: string;
  limit: number;
  month: string;
  createdAt: string;
}

interface OldTask {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  createdAt: string;
  dueDate?: string;
}

interface OldDebt {
  id: string;
  direction: 'owe' | 'owed';
  person: string;
  amount: number;
  note: string;
  date: string;
  paid: boolean;
  createdAt: string;
}

interface OldInvoiceItem {
  name: string;
  qty: number;
  price: number;
}

interface OldInvoice {
  id: string;
  number: number;
  customer: string;
  items: OldInvoiceItem[];
  total: number;
  date: string;
  createdAt: string;
}

interface OldDB {
  transactions?: OldTransaction[];
  goals?: OldGoal[];
  budgets?: OldBudget[];
  tasks?: OldTask[];
  debts?: OldDebt[];
  invoices?: OldInvoice[];
  settings?: { password?: string };
}

export interface MigrationReport {
  ran: boolean;
  reason?: 'already-migrated' | 'no-old-data' | 'db-not-empty';
  incomes: number;
  expenses: number;
  invoices: number;
  debts: number;
  goals: number;
  tasks: number;
  budgets: number;
}

const EMPTY: Omit<MigrationReport, 'ran' | 'reason'> = {
  incomes: 0, expenses: 0, invoices: 0, debts: 0, goals: 0, tasks: 0, budgets: 0,
};

function readOldDB(): OldDB | null {
  try {
    const raw = localStorage.getItem(OLD_DB_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as OldDB;
  } catch {
    return null;
  }
}

/** Eski `dueDate` (YYYY-MM-DD) → mahalliy vaqt bo'yicha soat 09:00 ISO. */
function dueDateToIso(dueDate: string | undefined): string | null {
  if (!dueDate) return null;
  const [y, m, d] = dueDate.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 9, 0, 0).toISOString();
}

/** `Накладная №12 — Иван` dan 12 ni ajratadi. */
function invoiceNumberFromDescription(desc: string): number | null {
  const m = desc.match(/№\s*(\d+)/);
  return m ? Number(m[1]) : null;
}

/**
 * Ko'chirishni bajaradi. Idempotent: bayroq qo'yilgan bo'lsa yoki IndexedDB
 * bo'sh bo'lmasa qayta ishlamaydi.
 */
export async function runMigration(): Promise<MigrationReport> {
  if (localStorage.getItem(MIGRATED_KEY)) {
    return { ran: false, reason: 'already-migrated', ...EMPTY };
  }

  const old = readOldDB();
  if (!old) {
    // Eski ma'lumot yo'q — sozlamalar baribir yaratilishi kerak.
    await ensureSettingsRow(undefined);
    localStorage.setItem(MIGRATED_KEY, nowIso());
    return { ran: false, reason: 'no-old-data', ...EMPTY };
  }

  // IndexedDB allaqachon to'ldirilgan bo'lsa ustiga yozmaymiz.
  const existingCount = await idb.invoices.count() + await idb.incomes.count();
  if (existingCount > 0) {
    localStorage.setItem(MIGRATED_KEY, nowIso());
    return { ran: false, reason: 'db-not-empty', ...EMPTY };
  }

  const invoices: Invoice[] = (old.invoices ?? []).map((inv) => ({
    id: inv.id || newId(),
    number: inv.number,
    kind: 'sale' as const,
    customer: inv.customer || 'Покупатель',
    items: (inv.items ?? []).map((it) => ({
      // Eski nakladnoylarda katalog yo'q edi — pozitsiyalar katalogdan tashqari.
      productId: null,
      name: it.name,
      unit: normalizeUnit('шт'),
      qty: it.qty,
      price: it.price,
      // Tannarx noma'lum — 0. Analitikada bu nakladnoy 100% marja ko'rsatadi,
      // shuning uchun eski davrlar bo'yicha foyda taxminiy.
      purchasePrice: 0,
    })),
    total: inv.total,
    paymentType: 'cash' as const,
    date: inv.date,
    createdAt: inv.createdAt || nowIso(),
  }));

  const invoiceByNumber = new Map(invoices.map((i) => [i.number, i]));

  const incomes: Income[] = [];
  const expenses: Expense[] = [];

  for (const t of old.transactions ?? []) {
    if (t.type === 'income') {
      // «Касса» kategoriyali daromad — sotuvdan kelgan. Nakladnoy bilan
      // bog'laymiz, aks holda uni o'chirish nakladnoyni yetim qoldirardi.
      const num = t.category === CASH_CATEGORY
        ? invoiceNumberFromDescription(t.description ?? '')
        : null;
      const linked = num !== null ? invoiceByNumber.get(num) : undefined;

      incomes.push({
        id: t.id || newId(),
        description: t.description || t.category || 'Доход',
        amount: t.amount,
        date: t.date,
        category: t.category || 'Общий',
        // Eski ilovada o'tkazma tanlovi yo'q edi — hammasi naqd deb belgilanadi.
        method: 'cash' as const,
        source: linked ? 'sale' : 'manual',
        refId: linked ? linked.id : null,
        createdAt: t.createdAt || nowIso(),
      });
    } else {
      expenses.push({
        id: t.id || newId(),
        description: t.description || t.category || 'Расход',
        amount: t.amount,
        date: t.date,
        category: t.category || 'Прочее',
        createdAt: t.createdAt || nowIso(),
      });
    }
  }

  const debts: Debt[] = (old.debts ?? []).map((d) => ({
    id: d.id || newId(),
    direction: d.direction,
    person: d.person,
    invoiceId: null,
    note: d.note ?? '',
    // Eski modelda qisman to'lov `amount` ni to'g'ridan-to'g'ri kamaytirardi,
    // shuning uchun asl summa saqlanmagan — bor qiymatni asl deb olamiz.
    originalAmount: d.paid ? d.amount || 0 : d.amount,
    remainingAmount: d.paid ? 0 : d.amount,
    status: d.paid ? ('closed' as const) : ('open' as const),
    // Yopilgan qarz ham ro'yxatda qoladi — arxivlashni foydalanuvchi hal qiladi.
    archived: 0 as const,
    date: d.date,
    closedAt: d.paid ? d.createdAt || nowIso() : null,
    createdAt: d.createdAt || nowIso(),
  }));

  const goals: Goal[] = (old.goals ?? []).map((g) => {
    const done = g.targetAmount > 0 && g.currentAmount >= g.targetAmount;
    return {
      id: g.id || newId(),
      name: g.name,
      description: '',
      targetAmount: g.targetAmount,
      currentAmount: g.currentAmount,
      deadline: g.deadline || null,
      autoFundPercent: 0,
      status: done ? ('done' as const) : ('active' as const),
      archived: 0 as const,
      completedAt: done ? g.createdAt || nowIso() : null,
      createdAt: g.createdAt || nowIso(),
    };
  });

  const tasks: Task[] = (old.tasks ?? []).map((t) => ({
    id: t.id || newId(),
    title: t.title,
    description: t.description ?? '',
    dueAt: dueDateToIso(t.dueDate),
    priority: 'normal' as const,
    status: t.completed ? ('done' as const) : ('open' as const),
    archived: t.completed ? (1 as const) : (0 as const),
    completedAt: t.completed ? t.createdAt || nowIso() : null,
    createdAt: t.createdAt || nowIso(),
  }));

  const budgets: Budget[] = (old.budgets ?? []).map((b) => ({
    id: b.id || newId(),
    category: b.category,
    limit: b.limit,
    month: b.month,
    createdAt: b.createdAt || nowIso(),
  }));

  await idb.transaction(
    'rw',
    [idb.invoices, idb.incomes, idb.expenses, idb.debts, idb.goals, idb.tasks, idb.budgets],
    async () => {
      if (invoices.length) await idb.invoices.bulkAdd(invoices);
      if (incomes.length) await idb.incomes.bulkAdd(incomes);
      if (expenses.length) await idb.expenses.bulkAdd(expenses);
      if (debts.length) await idb.debts.bulkAdd(debts);
      if (goals.length) await idb.goals.bulkAdd(goals);
      if (tasks.length) await idb.tasks.bulkAdd(tasks);
      if (budgets.length) await idb.budgets.bulkAdd(budgets);
    },
  );

  await ensureSettingsRow(old.settings?.password);

  localStorage.setItem(MIGRATED_KEY, nowIso());

  return {
    ran: true,
    incomes: incomes.length,
    expenses: expenses.length,
    invoices: invoices.length,
    debts: debts.length,
    goals: goals.length,
    tasks: tasks.length,
    budgets: budgets.length,
  };
}

/**
 * Eski ochiq matnli parolni hash holida ko'chiradi.
 * Parol default (8088) bo'lsa — o'zgartirish talab qilinadi.
 */
async function ensureSettingsRow(oldPassword: string | undefined): Promise<void> {
  const existing = await idb.settings.get('app');
  if (existing) return;

  const password = oldPassword || DEFAULT_PASSWORD;
  const { salt, hash } = await makeSecret(password);

  const row: Settings = {
    id: 'app',
    passwordHash: hash,
    passwordSalt: salt,
    pinHash: null,
    pinSalt: null,
    mustChangePassword: password === DEFAULT_PASSWORD ? 1 : 0,
    failedAttempts: 0,
    lockedUntil: null,
    notifications: defaultNotifyPrefs(),
    pushSubscription: null,
    lastBackupAt: null,
    updatedAt: nowIso(),
  };
  await idb.settings.put(row);
}
