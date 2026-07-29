// Daromad va xarajat (TZ §6) — alohida jadvallar.
//
// Eski modelda ikkalasi bitta `transactions` jadvalida `type` maydoni bilan
// edi. TZ ularni alohida bo'lim sifatida talab qiladi, va analitikada
// ularning ma'nosi ham har xil (tushum vs xarajat), shuning uchun ajratildi.

import {
  idb,
  newId,
  nowIso,
  today,
  type Expense,
  type Goal,
  type Income,
  type IncomeSource,
  type PaymentMethod,
} from '../schema';
import { applyAutoFunding } from './goals';

// ===== DAROMAD =====

export interface IncomeInput {
  description: string;
  amount: number;
  /** Bo'sh bo'lsa bugungi sana (TZ: sana ixtiyoriy). */
  date?: string;
  category?: string;
  /** Pul kanali — naqd yoki o'tkazma. Ko'rsatilmasa naqd. */
  method?: PaymentMethod;
}

export interface AddIncomeResult {
  income: Income;
  /** Shu daromad tufayli bajarilgan maqsadlar — chaqiruvchi push yuboradi. */
  completedGoals: Goal[];
}

export async function addIncome(input: IncomeInput): Promise<AddIncomeResult> {
  return addIncomeInternal({ ...input, source: 'manual', refId: null });
}

/** Sotuv va qarz to'lovidan kelgan daromadlar shu kategoriyaga tushadi. */
export const CASH_CATEGORY = 'Касса';

/**
 * Tizim tomonidan yaratiladigan daromad (naqd sotuv yoki qarz to'lovi).
 * `refId` manba yozuvga havola qiladi — o'chirishda bog'liqlikni topish uchun.
 */
export async function addSystemIncome(params: {
  description: string;
  amount: number;
  date?: string;
  source: Exclude<IncomeSource, 'manual'>;
  refId: string;
  method?: PaymentMethod;
}): Promise<AddIncomeResult> {
  return addIncomeInternal({ ...params, category: CASH_CATEGORY });
}

async function addIncomeInternal(params: {
  description: string;
  amount: number;
  date?: string;
  category?: string;
  method?: PaymentMethod;
  source: IncomeSource;
  refId: string | null;
}): Promise<AddIncomeResult> {
  if (!(params.amount > 0)) throw new Error('Сумма дохода должна быть больше нуля');

  const income: Income = {
    id: newId(),
    description: params.description.trim(),
    amount: params.amount,
    date: params.date || today(),
    category: params.category?.trim() || 'Общий',
    method: params.method ?? 'cash',
    source: params.source,
    refId: params.refId,
    createdAt: nowIso(),
  };
  await idb.incomes.add(income);

  // Maqsadlarni avtomatik to'ldirish — daromad manbaidan qat'i nazar.
  const completedGoals = await applyAutoFunding(income.amount, income.date);

  return { income, completedGoals };
}

export async function listIncomes(
  { from, to }: { from?: string; to?: string } = {},
): Promise<Income[]> {
  let rows: Income[];
  if (from && to) rows = await idb.incomes.where('date').between(from, to, true, true).toArray();
  else rows = await idb.incomes.toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function deleteIncome(id: string): Promise<void> {
  const row = await idb.incomes.get(id);
  if (!row) return;
  // Sotuv yoki qarz to'lovidan kelgan daromadni qo'lda o'chirish bazani
  // nakladnoy/to'lov bilan rassinxron qiladi — manba yozuvni o'chirish kerak.
  if (row.source !== 'manual') {
    throw new Error(
      row.source === 'sale'
        ? 'Этот доход создан продажей — удалите накладную'
        : 'Этот доход создан оплатой долга — отмените оплату',
    );
  }
  await idb.incomes.delete(id);
}

/** Manba yozuv o'chirilganda unga bog'langan daromadni ham olib tashlaydi. */
export async function deleteIncomeByRef(refId: string): Promise<void> {
  await idb.incomes.where('refId').equals(refId).delete();
}

// ===== XARAJAT =====

export interface ExpenseInput {
  description: string;
  amount: number;
  date?: string;
  category?: string;
}

export async function addExpense(input: ExpenseInput): Promise<Expense> {
  if (!(input.amount > 0)) throw new Error('Сумма расхода должна быть больше нуля');

  const expense: Expense = {
    id: newId(),
    description: input.description.trim(),
    amount: input.amount,
    date: input.date || today(),
    category: input.category?.trim() || 'Прочее',
    createdAt: nowIso(),
  };
  await idb.expenses.add(expense);
  return expense;
}

export async function listExpenses(
  { from, to }: { from?: string; to?: string } = {},
): Promise<Expense[]> {
  let rows: Expense[];
  if (from && to) rows = await idb.expenses.where('date').between(from, to, true, true).toArray();
  else rows = await idb.expenses.toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function deleteExpense(id: string): Promise<void> {
  await idb.expenses.delete(id);
}

export async function updateExpense(
  id: string,
  changes: Partial<ExpenseInput>,
): Promise<void> {
  const patch: Partial<Expense> = {};
  if (changes.description !== undefined) patch.description = changes.description.trim();
  if (changes.amount !== undefined) {
    if (!(changes.amount > 0)) throw new Error('Сумма расхода должна быть больше нуля');
    patch.amount = changes.amount;
  }
  if (changes.date !== undefined) patch.date = changes.date || today();
  if (changes.category !== undefined) patch.category = changes.category.trim() || 'Прочее';
  await idb.expenses.update(id, patch);
}
