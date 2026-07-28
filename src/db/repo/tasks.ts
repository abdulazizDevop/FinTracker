// Vazifalar (TZ §10).
//
// Eski modelda muddat faqat sana edi (`dueDate`). TZ sana **va vaqt**
// talab qiladi, shuning uchun `dueAt` — to'liq ISO datetime.

import { idb, newId, nowIso, type Task, type TaskPriority } from '../schema';

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Низкий',
  normal: 'Обычный',
  high: 'Высокий',
};

const PRIORITY_ORDER: Record<TaskPriority, number> = { high: 0, normal: 1, low: 2 };

export interface TaskInput {
  title: string;
  description?: string;
  /** ISO datetime yoki null. */
  dueAt?: string | null;
  priority?: TaskPriority;
}

export async function listTasks(
  { archived = false }: { archived?: boolean } = {},
): Promise<Task[]> {
  const rows = await idb.tasks.where('archived').equals(archived ? 1 : 0).toArray();

  return rows.sort((a, b) => {
    // Ochiq vazifalar oldinda.
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    // Muddati borlar oldinda, yaqinrog'i birinchi.
    if (a.dueAt && b.dueAt) {
      const cmp = a.dueAt.localeCompare(b.dueAt);
      if (cmp !== 0) return cmp;
    } else if (a.dueAt) return -1;
    else if (b.dueAt) return 1;
    // Muddat teng bo'lsa — ustuvorlik.
    return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
  });
}

export async function getTask(id: string): Promise<Task | undefined> {
  return idb.tasks.get(id);
}

export async function createTask(input: TaskInput): Promise<Task> {
  const title = input.title.trim();
  if (!title) throw new Error('Название задачи обязательно');

  const task: Task = {
    id: newId(),
    title,
    description: input.description?.trim() ?? '',
    dueAt: input.dueAt || null,
    priority: input.priority ?? 'normal',
    status: 'open',
    archived: 0,
    completedAt: null,
    createdAt: nowIso(),
  };
  await idb.tasks.add(task);
  return task;
}

export async function updateTask(id: string, changes: TaskInput): Promise<void> {
  const patch: Partial<Task> = {};
  if (changes.title !== undefined) {
    const title = changes.title.trim();
    if (!title) throw new Error('Название задачи обязательно');
    patch.title = title;
  }
  if (changes.description !== undefined) patch.description = changes.description.trim();
  if (changes.dueAt !== undefined) patch.dueAt = changes.dueAt || null;
  if (changes.priority !== undefined) patch.priority = changes.priority;
  await idb.tasks.update(id, patch);
}

/**
 * Bajarildi deb belgilaydi va **arxivga o'tkazadi** (TZ §10).
 * Qaytarilgan qiymat — endigina bajarildimi (push uchun).
 */
export async function completeTask(id: string): Promise<boolean> {
  const task = await idb.tasks.get(id);
  if (!task || task.status === 'done') return false;
  await idb.tasks.update(id, {
    status: 'done',
    completedAt: nowIso(),
    archived: 1,
  });
  return true;
}

/** Arxivdan qaytaradi va yana ochiq qiladi. */
export async function reopenTask(id: string): Promise<void> {
  await idb.tasks.update(id, { status: 'open', completedAt: null, archived: 0 });
}

export async function deleteTask(id: string): Promise<void> {
  await idb.tasks.delete(id);
}

/**
 * Muddati kelgan yoki o'tgan ochiq vazifalar — lokal eslatma uchun.
 * (Server push Faza 5 da qo'shiladi.)
 */
export async function dueTasks(withinMinutes = 0): Promise<Task[]> {
  const limit = new Date(Date.now() + withinMinutes * 60_000).toISOString();
  const rows = await idb.tasks.where('archived').equals(0).toArray();
  return rows.filter((t) => t.status === 'open' && t.dueAt !== null && t.dueAt <= limit);
}

/**
 * Eslatma bosqichlari (TZ §10: «muddatdan oldin eslatma»).
 * Har bosqich bir marta ishlaydi — App.tsx yuborilganlarni belgilab boradi.
 */
export const REMINDER_STAGES = [
  { id: 'day', minutesBefore: 24 * 60, label: 'за сутки' },
  { id: 'hour', minutesBefore: 60, label: 'через час' },
  { id: 'due', minutesBefore: 0, label: 'сейчас' },
] as const;

export type ReminderStageId = (typeof REMINDER_STAGES)[number]['id'];

export interface DueReminder {
  task: Task;
  stage: ReminderStageId;
  label: string;
}

/**
 * Hozir yuborilishi kerak bo'lgan eslatmalarni qaytaradi.
 *
 * Har vazifa uchun eng yaqin (eng kech) o'tib ketgan bosqich tanlanadi:
 * ilova bir necha soat yopiq turgan bo'lsa, uch marta emas, bir marta
 * xabar beriladi.
 */
export async function pendingReminders(now: Date = new Date()): Promise<DueReminder[]> {
  const rows = await idb.tasks.where('archived').equals(0).toArray();
  const out: DueReminder[] = [];

  for (const task of rows) {
    if (task.status !== 'open' || !task.dueAt) continue;
    const dueMs = new Date(task.dueAt).getTime();
    const minutesLeft = (dueMs - now.getTime()) / 60_000;

    // Muddatdan bir sutkadan ko'p qolgan bo'lsa hali erta.
    if (minutesLeft > REMINDER_STAGES[0].minutesBefore) continue;

    // Bosqichlar kengdan torga tartiblangan, shuning uchun **oxirgi** mos
    // kelgani kerak: 30 daqiqa qolganda «bir sutka» emas, «bir soat».
    let stage: (typeof REMINDER_STAGES)[number] | null = null;
    for (const s of REMINDER_STAGES) {
      if (minutesLeft <= s.minutesBefore) stage = s;
    }
    if (stage) out.push({ task, stage: stage.id, label: stage.label });
  }

  return out;
}
