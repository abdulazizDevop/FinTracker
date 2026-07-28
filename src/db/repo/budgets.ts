// Byudjetlar — TZ da yo'q, lekin mavjud ilovada bor va ma'lumot
// yo'qotmaslik uchun saqlab qolindi.

import { idb, newId, nowIso, type Budget } from '../schema';

export async function listBudgets(month?: string): Promise<Budget[]> {
  const rows = month
    ? await idb.budgets.where('month').equals(month).toArray()
    : await idb.budgets.toArray();
  return rows.sort((a, b) => a.category.localeCompare(b.category, 'ru'));
}

export async function addBudget(input: {
  category: string;
  limit: number;
  month: string;
}): Promise<Budget> {
  const category = input.category.trim();
  if (!category) throw new Error('Укажите категорию');
  if (!(input.limit > 0)) throw new Error('Лимит должен быть больше нуля');

  const budget: Budget = {
    id: newId(),
    category,
    limit: input.limit,
    month: input.month,
    createdAt: nowIso(),
  };
  await idb.budgets.add(budget);
  return budget;
}

export async function deleteBudget(id: string): Promise<void> {
  await idb.budgets.delete(id);
}
