import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive, ArchiveRestore, Check, ChevronDown, Coins, Pencil, Plus, Sparkles,
  Target, Trash2, X,
} from 'lucide-react';

import { idb, type Goal } from '../db/schema';
import * as goalsRepo from '../db/repo/goals';
import { SectionExport } from './SectionExport';
import { showError, showToast } from './Toast';
import { notify } from '../lib/notify';
import { formatCurrency, formatDate } from '../lib/format';

export function GoalsSection() {
  const [showArchive, setShowArchive] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [target, setTarget] = useState('');
  const [deadline, setDeadline] = useState('');
  const [autoPercent, setAutoPercent] = useState('');
  const [saving, setSaving] = useState(false);

  const [fundingId, setFundingId] = useState<string | null>(null);
  const [fundAmount, setFundAmount] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const all = useLiveQuery(() => idb.goals.toArray(), [], []);
  const contributions = useLiveQuery(() => idb.goalContributions.toArray(), [], []);

  const list = useMemo(() => {
    const flag = showArchive ? 1 : 0;
    return all
      .filter((g) => g.archived === flag)
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
        if (a.deadline) return -1;
        if (b.deadline) return 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [all, showArchive]);

  const contributionsByGoal = useMemo(() => {
    const map = new Map<string, typeof contributions>();
    for (const c of contributions) {
      const arr = map.get(c.goalId) ?? [];
      arr.push(c);
      map.set(c.goalId, arr);
    }
    for (const arr of map.values()) arr.sort((a, b) => b.date.localeCompare(a.date));
    return map;
  }, [contributions]);

  const active = all.filter((g) => g.archived === 0 && g.status === 'active');
  const totalTarget = active.reduce((s, g) => s + g.targetAmount, 0);
  const totalSaved = active.reduce((s, g) => s + g.currentAmount, 0);

  const openCreate = () => {
    setEditing(null);
    setName(''); setDescription(''); setTarget(''); setDeadline(''); setAutoPercent('');
    setFormOpen(true);
  };

  const openEdit = (g: Goal) => {
    setEditing(g);
    setName(g.name);
    setDescription(g.description);
    setTarget(String(g.targetAmount));
    setDeadline(g.deadline ?? '');
    setAutoPercent(g.autoFundPercent > 0 ? String(g.autoFundPercent) : '');
    setFormOpen(true);
  };

  const handleSave = async () => {
    const targetValue = parseFloat(target.replace(',', '.'));
    if (!name.trim() || !Number.isFinite(targetValue) || targetValue <= 0) {
      showToast('Укажите название и сумму цели', 'error');
      return;
    }
    setSaving(true);
    try {
      const input = {
        name,
        description,
        targetAmount: targetValue,
        deadline: deadline || null,
        autoFundPercent: autoPercent ? parseFloat(autoPercent.replace(',', '.')) : 0,
      };
      if (editing) {
        await goalsRepo.updateGoal(editing.id, input);
        showToast('Цель обновлена');
      } else {
        await goalsRepo.createGoal(input);
        showToast('Цель сохранена');
        await notify('goal', '🎯 Новая цель', name);
      }
      setFormOpen(false);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const handleFund = async (goal: Goal) => {
    const value = parseFloat(fundAmount.replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      showToast('Укажите сумму', 'error');
      return;
    }
    try {
      const res = await goalsRepo.contributeToGoal(goal.id, value, 'manual');
      setFundAmount(''); setFundingId(null);
      if (res.justCompleted) {
        showToast('🎉 Цель достигнута!');
        // Matn TZ dan aynan olingan.
        await notify('goal', `🎯 ${goal.name}`, goalsRepo.GOAL_DONE_MESSAGE);
      } else {
        showToast('Цель пополнена');
      }
    } catch (e) {
      showError(e);
    }
  };

  const buildSheets = async () => [
    {
      name: 'Цели',
      rows: all.map((g) => ({
        'Название': g.name,
        'Описание': g.description,
        'Цель': g.targetAmount,
        'Накоплено': g.currentAmount,
        'Осталось': Math.max(0, g.targetAmount - g.currentAmount),
        'Прогресс %': g.targetAmount > 0
          ? Number(((g.currentAmount / g.targetAmount) * 100).toFixed(1)) : 0,
        'Автопополнение %': g.autoFundPercent,
        'Дедлайн': g.deadline ? formatDate(g.deadline) : '',
        'Статус': g.status === 'done' ? 'Достигнута' : 'В работе',
      })),
    },
    {
      name: 'Пополнения',
      rows: contributions.map((c) => ({
        'Цель': all.find((g) => g.id === c.goalId)?.name ?? '—',
        'Сумма': c.amount,
        'Источник': c.source === 'auto' ? 'Автоматически с дохода' : 'Вручную',
        'Дата': formatDate(c.date),
      })),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-[24px] p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] opacity-40 mb-1">Накоплено по активным целям</div>
            <div className="text-2xl font-bold text-purple-400 break-words">
              {formatCurrency(totalSaved)}
            </div>
            {totalTarget > 0 && (
              <div className="text-[11px] opacity-40 mt-1">
                из {formatCurrency(totalTarget)} · {Math.round((totalSaved / totalTarget) * 100)}%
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

        {totalTarget > 0 && (
          <div className="w-full progress-bg h-2 mt-4 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-purple-500 to-violet-500 rounded-full transition-all duration-700"
              style={{ width: `${Math.min(100, (totalSaved / totalTarget) * 100)}%` }}
            />
          </div>
        )}
      </div>

      <SectionExport fileBase="celi" buildSheets={buildSheets} />

      {showArchive && (
        <div className="glass-pill rounded-2xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2 text-purple-400">
          <Archive className="w-3.5 h-3.5" /> Архив целей
        </div>
      )}

      <div className="space-y-2.5 stagger-children">
        {list.length === 0 ? (
          <div className="glass-card rounded-[24px] p-10 text-center animate-fade-in-scale">
            <Target className="w-10 h-10 mx-auto mb-3 opacity-30 animate-float" />
            <p className="text-sm font-semibold">
              {showArchive ? 'Архив пуст' : 'Целей нет'}
            </p>
            {!showArchive && (
              <button
                onClick={openCreate}
                className="mt-3 glass-pill px-4 py-2 rounded-full text-xs font-semibold hover:scale-105 active:scale-95 transition-all"
              >
                Поставить первую цель
              </button>
            )}
          </div>
        ) : (
          list.map((g) => {
            const history = contributionsByGoal.get(g.id) ?? [];
            const progress = goalsRepo.computeProgress(g, history);
            const done = g.status === 'done';
            const expanded = expandedId === g.id;

            return (
              <div key={g.id} className="glass-card rounded-[18px] p-4 transition-all duration-300">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Target className={`w-4 h-4 shrink-0 ${done ? 'text-green-500' : 'opacity-50'}`} />
                      <span className="font-semibold text-sm">{g.name}</span>
                      {g.autoFundPercent > 0 && !done && (
                        <span className="glass-pill px-2 py-0.5 rounded-full text-[9px] font-bold text-purple-400 flex items-center gap-1 shrink-0">
                          <Sparkles className="w-2.5 h-2.5" /> авто {g.autoFundPercent}%
                        </span>
                      )}
                    </div>
                    {g.description && (
                      <div className="text-[11px] opacity-40 mt-0.5">{g.description}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() => openEdit(g)}
                      className="p-1.5 rounded-xl hover:bg-purple-500/10 transition-all"
                    >
                      <Pencil className="w-4 h-4 opacity-25 hover:opacity-100" />
                    </button>
                    <button
                      onClick={async () => {
                        if (g.archived === 1) {
                          await idb.goals.update(g.id, { archived: 0 });
                          showToast('Возвращено из архива');
                        } else {
                          await goalsRepo.archiveGoal(g.id);
                          showToast('Перенесено в архив');
                        }
                      }}
                      title={g.archived === 1 ? 'Вернуть' : 'В архив'}
                      className="p-1.5 rounded-xl hover:bg-purple-500/10 transition-all"
                    >
                      {g.archived === 1
                        ? <ArchiveRestore className="w-4 h-4 opacity-40 hover:opacity-100" />
                        : <Archive className="w-4 h-4 opacity-25 hover:opacity-100" />}
                    </button>
                    <button
                      onClick={async () => {
                        if (!confirm(`Удалить цель «${g.name}» вместе с историей пополнений?`)) return;
                        await goalsRepo.deleteGoal(g.id);
                        showToast('Цель удалена', 'error');
                      }}
                      className="p-1.5 rounded-xl hover:bg-red-500/10 transition-all"
                    >
                      <Trash2 className="w-4 h-4 opacity-25 hover:opacity-100" />
                    </button>
                  </div>
                </div>

                <div className="w-full progress-bg h-2 mb-2 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      done ? 'bg-green-500' : 'bg-gradient-to-r from-purple-500 to-violet-500'
                    }`}
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>

                {/* TZ §11: maqsad summasi, yig'ilgan, qolgan, foiz, prognoz */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] mb-2">
                  <div className="flex justify-between gap-1">
                    <span className="opacity-40">Цель</span>
                    <span className="font-semibold opacity-70">{formatCurrency(g.targetAmount)}</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="opacity-40">Накоплено</span>
                    <span className="font-semibold text-purple-400">{formatCurrency(g.currentAmount)}</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="opacity-40">Осталось</span>
                    <span className="font-semibold opacity-70">{formatCurrency(progress.remaining)}</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="opacity-40">Прогресс</span>
                    <span className="font-semibold opacity-70">{Math.round(progress.percent)}%</span>
                  </div>
                  {g.deadline && (
                    <div className="flex justify-between gap-1">
                      <span className="opacity-40">Срок</span>
                      <span className="font-semibold opacity-70">{formatDate(g.deadline)}</span>
                    </div>
                  )}
                  {progress.forecastDate && (
                    <div className="flex justify-between gap-1">
                      <span className="opacity-40">Прогноз</span>
                      <span className={`font-semibold ${
                        g.deadline && progress.forecastDate > g.deadline ? 'text-amber-500' : 'text-green-500'
                      }`}>
                        ≈ {formatDate(progress.forecastDate)}
                      </span>
                    </div>
                  )}
                </div>

                {done ? (
                  <div className="flex items-center gap-1.5 text-green-500 text-xs font-semibold">
                    <Check className="w-3.5 h-3.5" /> Цель достигнута!
                  </div>
                ) : fundingId === g.id ? (
                  <div className="flex gap-2 animate-fade-in-scale">
                    <input
                      type="text" inputMode="decimal" placeholder="Сумма" value={fundAmount}
                      autoFocus
                      onChange={(e) => setFundAmount(e.target.value.replace(/[^\d.,]/g, ''))}
                      onKeyDown={(e) => e.key === 'Enter' && handleFund(g)}
                      className="flex-1 min-w-0 glass-input rounded-xl py-2 px-3 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
                    />
                    <button
                      onClick={() => handleFund(g)}
                      className="px-3 py-2 rounded-xl bg-gradient-to-r from-purple-500 to-violet-500 text-white text-xs font-semibold active:scale-95 transition-all"
                    >
                      Пополнить
                    </button>
                    <button
                      onClick={() => { setFundingId(null); setFundAmount(''); }}
                      className="glass-pill w-8 h-8 flex items-center justify-center shrink-0"
                    >
                      <X className="w-3.5 h-3.5 opacity-50" />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => { setFundingId(g.id); setFundAmount(''); }}
                    className="glass-pill px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-all"
                  >
                    <Coins className="w-3.5 h-3.5" /> Пополнить
                  </button>
                )}

                {/* Hissa tarixi */}
                {history.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-white/5">
                    <button
                      onClick={() => setExpandedId(expanded ? null : g.id)}
                      className="w-full flex items-center justify-between gap-2 text-[11px] opacity-50 hover:opacity-100 transition-opacity"
                    >
                      <span>История пополнений · {history.length}</span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                    </button>

                    {expanded && (
                      <div className="mt-2 space-y-1.5 animate-fade-in-scale max-h-48 overflow-y-auto">
                        {history.map((c) => (
                          <div
                            key={c.id}
                            className="glass-inner rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold">{formatCurrency(c.amount)}</div>
                              <div className="text-[10px] opacity-40">
                                {formatDate(c.date)}
                                {c.source === 'auto' && ' · автоматически с дохода'}
                              </div>
                            </div>
                            {c.source === 'auto' && (
                              <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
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
                  {editing ? 'Изменить цель' : 'Новая цель'}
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
                  type="text" placeholder="Название цели *" value={name} autoFocus
                  onChange={(e) => setName(e.target.value)}
                  className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
                />
                <input
                  type="text" inputMode="decimal" placeholder="Нужная сумма *" value={target}
                  onChange={(e) => setTarget(e.target.value.replace(/[^\d.,]/g, ''))}
                  className="w-full glass-input rounded-2xl py-3 px-4 text-lg font-bold outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-30 placeholder:font-normal placeholder:text-sm"
                />
                <input
                  type="text" placeholder="Описание (необязательно)" value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
                />

                <div>
                  <label className="text-[10px] opacity-40 px-1 mb-1 block">Срок выполнения</label>
                  <input
                    type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)}
                    className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40"
                  />
                </div>

                <div>
                  <label className="text-[10px] opacity-40 px-1 mb-1 block">
                    Автопополнение с каждого дохода, %
                  </label>
                  <input
                    type="text" inputMode="decimal" placeholder="0" value={autoPercent}
                    onChange={(e) => setAutoPercent(e.target.value.replace(/[^\d.,]/g, ''))}
                    className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-30"
                  />
                  <p className="text-[10px] opacity-40 mt-1.5 px-1 leading-relaxed">
                    Каждый доход — продажа, оплата долга или запись вручную — будет
                    автоматически откладывать этот процент. 0 — выключено.
                  </p>
                </div>

                <button
                  onClick={handleSave}
                  disabled={saving || !name.trim() || !target}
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
