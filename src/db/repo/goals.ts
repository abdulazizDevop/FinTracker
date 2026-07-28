// Maqsadlar (TZ §11).

import {
  idb,
  newId,
  nowIso,
  today,
  type Goal,
  type GoalContribution,
} from '../schema';

/** Maqsad bajarilganda chiqadigan matn — TZ dan aynan olingan. */
export const GOAL_DONE_MESSAGE =
  'Имран! Поздравляю с достижением цели! Я горжусь тобой. ' +
  'Большая цель достигается маленькими шагами. Продолжай в том же духе!';

export interface GoalInput {
  name: string;
  description?: string;
  targetAmount: number;
  deadline?: string | null;
  /** Har daromaddan avtomatik ajratiladigan foiz (0–100). 0 = o'chirilgan. */
  autoFundPercent?: number;
}

export async function listGoals(
  { archived = false }: { archived?: boolean } = {},
): Promise<Goal[]> {
  const rows = await idb.goals.where('archived').equals(archived ? 1 : 0).toArray();
  // Faol maqsadlar oldinda, keyin muddat bo'yicha.
  return rows.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
    if (a.deadline) return -1;
    if (b.deadline) return 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export async function getGoal(id: string): Promise<Goal | undefined> {
  return idb.goals.get(id);
}

export async function createGoal(input: GoalInput): Promise<Goal> {
  const name = input.name.trim();
  if (!name) throw new Error('Название цели обязательно');
  if (!(input.targetAmount > 0)) throw new Error('Сумма цели должна быть больше нуля');

  const goal: Goal = {
    id: newId(),
    name,
    description: input.description?.trim() ?? '',
    targetAmount: input.targetAmount,
    currentAmount: 0,
    deadline: input.deadline || null,
    autoFundPercent: clampPercent(input.autoFundPercent ?? 0),
    status: 'active',
    archived: 0,
    completedAt: null,
    createdAt: nowIso(),
  };
  await idb.goals.add(goal);
  return goal;
}

function clampPercent(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

export async function updateGoal(id: string, changes: Partial<GoalInput>): Promise<void> {
  const patch: Partial<Goal> = {};
  if (changes.name !== undefined) {
    const name = changes.name.trim();
    if (!name) throw new Error('Название цели обязательно');
    patch.name = name;
  }
  if (changes.description !== undefined) patch.description = changes.description.trim();
  if (changes.targetAmount !== undefined) patch.targetAmount = changes.targetAmount;
  if (changes.deadline !== undefined) patch.deadline = changes.deadline || null;
  if (changes.autoFundPercent !== undefined) {
    patch.autoFundPercent = clampPercent(changes.autoFundPercent);
  }
  await idb.goals.update(id, patch);
}

export async function listContributions(goalId: string): Promise<GoalContribution[]> {
  const rows = await idb.goalContributions.where('goalId').equals(goalId).toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export interface ContributeResult {
  /** Shu to'ldirish natijasida maqsad **endigina** bajarildimi. */
  justCompleted: boolean;
  goal: Goal | undefined;
}

/**
 * Maqsadga mablag' qo'shadi. Ortiqcha summa qabul qilinmaydi — maqsad
 * summasidan oshib ketmaydi (foiz 100 dan katta ko'rinmasligi uchun).
 */
export async function contributeToGoal(
  goalId: string,
  amount: number,
  source: 'manual' | 'auto' = 'manual',
  date: string = today(),
): Promise<ContributeResult> {
  if (!(amount > 0)) return { justCompleted: false, goal: await getGoal(goalId) };

  let justCompleted = false;

  await idb.transaction('rw', idb.goals, idb.goalContributions, async () => {
    const goal = await idb.goals.get(goalId);
    if (!goal || goal.status === 'done') return;

    const room = goal.targetAmount - goal.currentAmount;
    const applied = Math.min(amount, room);
    if (applied <= 0) return;

    await idb.goalContributions.add({
      id: newId(),
      goalId,
      amount: applied,
      date,
      source,
      createdAt: nowIso(),
    });

    const next = goal.currentAmount + applied;
    const done = next >= goal.targetAmount;
    if (done) justCompleted = true;

    await idb.goals.update(goalId, {
      currentAmount: next,
      status: done ? 'done' : 'active',
      completedAt: done ? nowIso() : null,
    });
  });

  return { justCompleted, goal: await getGoal(goalId) };
}

/**
 * Daromad kiritilganda avtomatik to'ldirish (TZ §11: «daromaddan avtomatik»).
 * Bajarilgan maqsadlar ro'yxatini qaytaradi — chaqiruvchi push yuboradi.
 */
export async function applyAutoFunding(
  incomeAmount: number,
  date: string = today(),
): Promise<Goal[]> {
  if (!(incomeAmount > 0)) return [];

  const active = await idb.goals
    .where('archived')
    .equals(0)
    .filter((g) => g.status === 'active' && g.autoFundPercent > 0)
    .toArray();

  const completed: Goal[] = [];
  for (const goal of active) {
    const share = (incomeAmount * goal.autoFundPercent) / 100;
    const res = await contributeToGoal(goal.id, share, 'auto', date);
    if (res.justCompleted && res.goal) completed.push(res.goal);
  }
  return completed;
}

export async function archiveGoal(id: string): Promise<void> {
  await idb.goals.update(id, { archived: 1 });
}

export async function deleteGoal(id: string): Promise<void> {
  await idb.transaction('rw', idb.goals, idb.goalContributions, async () => {
    await idb.goalContributions.where('goalId').equals(id).delete();
    await idb.goals.delete(id);
  });
}

// ===== PROGNOZ =====

export interface GoalProgress {
  percent: number;
  remaining: number;
  /** Taxminiy tugash sanasi (YYYY-MM-DD) yoki null — tezlik aniqlanmasa. */
  forecastDate: string | null;
  /** Kuniga o'rtacha to'ldirish tezligi. */
  dailyRate: number;
}

/**
 * Oxirgi 90 kundagi to'ldirishlar tezligidan ekstrapolyatsiya.
 * Tarix yo'q bo'lsa (yoki hammasi bir kunda kiritilgan bo'lsa) — null,
 * chunki bitta nuqtadan trend chiqarish yolg'on aniqlik beradi.
 */
export function computeProgress(
  goal: Goal,
  contributions: GoalContribution[],
): GoalProgress {
  const percent = goal.targetAmount > 0
    ? Math.min(100, (goal.currentAmount / goal.targetAmount) * 100)
    : 0;
  const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);

  if (goal.status === 'done' || remaining === 0) {
    return { percent: 100, remaining: 0, forecastDate: null, dailyRate: 0 };
  }

  const cutoff = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const recent = contributions.filter((c) => c.date >= cutoff);
  if (recent.length === 0) {
    return { percent, remaining, forecastDate: null, dailyRate: 0 };
  }

  const dates = recent.map((c) => c.date).sort();
  const firstMs = new Date(dates[0]).getTime();
  const lastMs = new Date(dates[dates.length - 1]).getTime();
  const spanDays = Math.max(1, Math.round((lastMs - firstMs) / 86_400_000));

  // Hammasi bitta kunda kiritilgan bo'lsa trend yo'q.
  if (dates[0] === dates[dates.length - 1]) {
    return { percent, remaining, forecastDate: null, dailyRate: 0 };
  }

  const sum = recent.reduce((s, c) => s + c.amount, 0);
  const dailyRate = sum / spanDays;
  if (dailyRate <= 0) {
    return { percent, remaining, forecastDate: null, dailyRate: 0 };
  }

  const daysLeft = Math.ceil(remaining / dailyRate);
  const forecast = new Date(Date.now() + daysLeft * 86_400_000);
  return {
    percent,
    remaining,
    forecastDate: forecast.toISOString().slice(0, 10),
    dailyRate,
  };
}
