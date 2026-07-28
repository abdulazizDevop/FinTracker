import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive, ArchiveRestore, Check, ClipboardList, Pencil, Plus, Trash2, X,
} from 'lucide-react';

import { idb, type Task, type TaskPriority } from '../db/schema';
import * as tasksRepo from '../db/repo/tasks';
import { PRIORITY_LABELS } from '../db/repo/tasks';
import { SectionExport } from './SectionExport';
import { showError, showToast } from './Toast';
import { notify } from '../lib/notify';
import { formatDateTime, fromDatetimeLocal, toDatetimeLocal } from '../lib/format';

const PRIORITIES: TaskPriority[] = ['low', 'normal', 'high'];

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  high: 'bg-red-500/15 text-red-400',
  normal: 'bg-purple-500/15 text-purple-400',
  low: 'bg-white/10 opacity-60',
};

/** Muddat holati — rang va matn uchun. */
function dueState(task: Task, now: number): { label: string; tone: string } | null {
  if (!task.dueAt) return null;
  const due = new Date(task.dueAt).getTime();
  const minutes = (due - now) / 60_000;

  if (minutes < 0) return { label: 'просрочено', tone: 'text-red-400' };
  if (minutes < 60) return { label: 'меньше часа', tone: 'text-red-400' };
  if (minutes < 24 * 60) return { label: 'сегодня', tone: 'text-amber-500' };
  if (minutes < 48 * 60) return { label: 'завтра', tone: 'text-amber-500' };
  return null;
}

export function TasksSection() {
  const [showArchive, setShowArchive] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [saving, setSaving] = useState(false);

  const all = useLiveQuery(() => idb.tasks.toArray(), [], []);
  const now = Date.now();

  const list = useMemo(() => {
    const order: Record<TaskPriority, number> = { high: 0, normal: 1, low: 2 };
    const flag = showArchive ? 1 : 0;
    return all
      .filter((t) => t.archived === flag)
      .sort((a, b) => {
        if (showArchive) return (b.completedAt ?? b.createdAt).localeCompare(a.completedAt ?? a.createdAt);
        // Muddati borlar oldinda, yaqinrog'i birinchi.
        if (a.dueAt && b.dueAt) {
          const cmp = a.dueAt.localeCompare(b.dueAt);
          if (cmp !== 0) return cmp;
        } else if (a.dueAt) return -1;
        else if (b.dueAt) return 1;
        return order[a.priority] - order[b.priority];
      });
  }, [all, showArchive]);

  const activeCount = all.filter((t) => t.archived === 0).length;
  const overdueCount = all.filter(
    (t) => t.archived === 0 && t.status === 'open' && t.dueAt !== null && new Date(t.dueAt).getTime() < now,
  ).length;

  const openCreate = () => {
    setEditing(null);
    setTitle(''); setDescription(''); setDueAt(''); setPriority('normal');
    setFormOpen(true);
  };

  const openEdit = (t: Task) => {
    setEditing(t);
    setTitle(t.title);
    setDescription(t.description);
    setDueAt(toDatetimeLocal(t.dueAt));
    setPriority(t.priority);
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!title.trim()) { showToast('Укажите название задачи', 'error'); return; }
    setSaving(true);
    try {
      const input = {
        title, description, dueAt: fromDatetimeLocal(dueAt), priority,
      };
      if (editing) {
        await tasksRepo.updateTask(editing.id, input);
        showToast('Задача обновлена');
      } else {
        await tasksRepo.createTask(input);
        showToast('Задача сохранена');
        await notify('task', '📋 Новая задача', title);
      }
      setFormOpen(false);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const handleComplete = async (t: Task) => {
    try {
      const done = await tasksRepo.completeTask(t.id);
      if (done) {
        showToast('Выполнено · перенесено в архив');
        await notify('task', '✅ Задача выполнена', t.title);
      }
    } catch (e) {
      showError(e);
    }
  };

  const buildSheets = async () => [{
    name: 'Задачи',
    rows: all.map((t) => ({
      'Название': t.title,
      'Описание': t.description,
      'Приоритет': PRIORITY_LABELS[t.priority],
      'Срок': t.dueAt ? formatDateTime(t.dueAt) : '',
      'Статус': t.status === 'done' ? 'Выполнена' : 'Активна',
      'Выполнена': t.completedAt ? formatDateTime(t.completedAt) : '',
    })),
  }];

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-[24px] p-5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] opacity-40 mb-1">Активных задач</div>
          <div className="text-2xl font-bold">{activeCount}</div>
          {overdueCount > 0 && (
            <div className="text-[11px] text-red-400 font-semibold mt-1">
              просрочено: {overdueCount}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setShowArchive(!showArchive)}
            title={showArchive ? 'Показать активные' : 'Показать архив'}
            className={`glass-circle w-11 h-11 flex items-center justify-center hover:scale-110 active:scale-95 transition-all ${
              showArchive ? 'text-purple-400' : ''
            }`}
          >
            <Archive className="w-5 h-5" />
          </button>
          <button
            onClick={openCreate}
            className="glass-circle w-12 h-12 flex items-center justify-center hover:scale-110 active:scale-95 transition-all text-purple-400"
          >
            <Plus className="w-6 h-6" />
          </button>
        </div>
      </div>

      <SectionExport fileBase="zadachi" buildSheets={buildSheets} />

      {showArchive && (
        <div className="glass-pill rounded-2xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2 text-purple-400">
          <Archive className="w-3.5 h-3.5" /> Выполненные задачи
        </div>
      )}

      <div className="space-y-2 stagger-children">
        {list.length === 0 ? (
          <div className="glass-card rounded-[24px] p-10 text-center animate-fade-in-scale">
            <ClipboardList className="w-10 h-10 mx-auto mb-3 opacity-30 animate-float" />
            <p className="text-sm font-semibold">
              {showArchive ? 'Архив пуст' : 'Задач нет'}
            </p>
            {!showArchive && (
              <button
                onClick={openCreate}
                className="mt-3 glass-pill px-4 py-2 rounded-full text-xs font-semibold hover:scale-105 active:scale-95 transition-all"
              >
                Добавить задачу
              </button>
            )}
          </div>
        ) : (
          list.map((t) => {
            const due = dueState(t, now);
            const done = t.status === 'done';
            return (
              <div
                key={t.id}
                className={`glass-card rounded-[18px] p-4 flex items-start gap-3 transition-all duration-300 ${
                  done ? 'opacity-60' : 'hover:scale-[1.02]'
                }`}
              >
                <button
                  onClick={() => (done ? tasksRepo.reopenTask(t.id) : handleComplete(t))}
                  title={done ? 'Вернуть в работу' : 'Выполнено'}
                  className={`w-6 h-6 rounded-xl border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-all ${
                    done
                      ? 'bg-purple-500 border-purple-500'
                      : 'border-white/20 hover:border-purple-500'
                  }`}
                >
                  {done && <Check className="w-3.5 h-3.5 text-white" />}
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-semibold text-sm ${done ? 'line-through opacity-60' : ''}`}>
                      {t.title}
                    </span>
                    {t.priority !== 'normal' && !done && (
                      <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold shrink-0 ${PRIORITY_STYLE[t.priority]}`}>
                        {PRIORITY_LABELS[t.priority]}
                      </span>
                    )}
                  </div>

                  {t.description && (
                    <div className="text-xs opacity-40 mt-0.5">{t.description}</div>
                  )}

                  {t.dueAt && (
                    <div className={`text-[10px] mt-1 ${due && !done ? due.tone : 'opacity-30'}`}>
                      📅 {formatDateTime(t.dueAt)}
                      {due && !done && ` · ${due.label}`}
                    </div>
                  )}

                  {done && t.completedAt && (
                    <div className="text-[10px] opacity-30 mt-1">
                      ✅ выполнено {formatDateTime(t.completedAt)}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {done ? (
                    <button
                      onClick={() => tasksRepo.reopenTask(t.id)}
                      title="Вернуть в работу"
                      className="p-1.5 rounded-xl hover:bg-purple-500/10 transition-all"
                    >
                      <ArchiveRestore className="w-4 h-4 opacity-40 hover:opacity-100" />
                    </button>
                  ) : (
                    <button
                      onClick={() => openEdit(t)}
                      className="p-1.5 rounded-xl hover:bg-purple-500/10 transition-all"
                    >
                      <Pencil className="w-4 h-4 opacity-25 hover:opacity-100" />
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      if (!confirm(`Удалить задачу «${t.title}»?`)) return;
                      await tasksRepo.deleteTask(t.id);
                      showToast('Задача удалена', 'error');
                    }}
                    className="p-1.5 rounded-xl hover:bg-red-500/10 transition-all"
                  >
                    <Trash2 className="w-4 h-4 opacity-25 hover:opacity-100" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ===== FORMA ===== */}
      {formOpen && createPortal(
        <div
          className="fixed inset-0 z-[80] overflow-y-auto animate-fade-in-scale"
          onClick={() => setFormOpen(false)}
          style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}
        >
          <div className="min-h-full flex items-end sm:items-center justify-center">
            <div
              className="glass-card-strong w-full max-w-lg mx-0 sm:mx-4 my-0 sm:my-4 rounded-t-[28px] sm:rounded-[28px] p-6 animate-slide-in-right box-border"
              style={{ paddingBottom: 'calc(24px + var(--sab, 0px))' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center mb-5">
                <h2 className="text-lg font-bold">
                  {editing ? 'Изменить задачу' : 'Новая задача'}
                </h2>
                <button
                  onClick={() => setFormOpen(false)}
                  className="w-9 h-9 glass-pill rounded-xl flex items-center justify-center hover:scale-110 transition-all"
                >
                  <X className="w-5 h-5 opacity-50" />
                </button>
              </div>

              <div className="space-y-3">
                <input
                  type="text" placeholder="Название задачи *" value={title} autoFocus
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                  className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
                />
                <input
                  type="text" placeholder="Описание (необязательно)" value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
                />

                <div>
                  <label className="text-[10px] opacity-40 px-1 mb-1 block">
                    Срок — дата и время
                  </label>
                  <input
                    type="datetime-local" value={dueAt}
                    onChange={(e) => setDueAt(e.target.value)}
                    className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40"
                  />
                  <p className="text-[10px] opacity-40 mt-1.5 px-1">
                    Напомним за сутки, за час и в момент срока
                  </p>
                </div>

                <div>
                  <label className="text-[10px] opacity-40 px-1 mb-1.5 block">Приоритет</label>
                  <div className="glass-segmented rounded-xl p-1 flex">
                    {PRIORITIES.map((p) => (
                      <button
                        key={p}
                        onClick={() => setPriority(p)}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                          priority === p
                            ? p === 'high'
                              ? 'bg-red-500 text-white shadow-lg shadow-red-500/20'
                              : p === 'low'
                                ? 'bg-white/20'
                                : 'bg-purple-500 text-white shadow-lg shadow-purple-500/20'
                            : 'opacity-40'
                        }`}
                      >
                        {PRIORITY_LABELS[p]}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  onClick={handleSave}
                  disabled={saving || !title.trim()}
                  className="w-full py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" /> {saving ? 'Сохраняем…' : 'Сохранить'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
