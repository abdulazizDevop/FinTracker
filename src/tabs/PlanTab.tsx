import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ClipboardList, Coins, Plus, Target, Trash2 } from 'lucide-react';

import { idb } from '../db/schema';
import * as budgetsRepo from '../db/repo/budgets';
import { GoalsSection } from '../components/GoalsSection';
import { TasksSection } from '../components/TasksSection';
import { showError, showToast } from '../components/Toast';
import { formatCurrency, getCurrentMonth, monthOf } from '../lib/format';

type View = 'goals' | 'tasks' | 'budgets';

export function PlanTab() {
  const [view, setView] = useState<View>('goals');

  return (
    <div className="pb-4 space-y-4">
      <div className="flex items-center gap-3 animate-fade-in-down">
        <div className="glass-circle w-11 h-11 flex items-center justify-center animate-float">
          <Target className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold">План</h1>
          <p className="text-xs opacity-50">Цели, задачи и бюджеты</p>
        </div>
      </div>

      <div className="glass-segmented rounded-xl p-1 flex">
        {([
          { id: 'goals' as const, label: 'Цели', icon: Target },
          { id: 'tasks' as const, label: 'Задачи', icon: ClipboardList },
          { id: 'budgets' as const, label: 'Бюджеты', icon: Coins },
        ]).map((t) => (
          <button
            key={t.id}
            onClick={() => setView(t.id)}
            className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
              view === t.id ? 'bg-purple-500 text-white shadow-lg shadow-purple-500/20' : 'opacity-40'
            }`}
          >
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {view === 'goals' && <GoalsSection />}
      {view === 'tasks' && <TasksSection />}
      {view === 'budgets' && <BudgetsSection />}
    </div>
  );
}

/**
 * Byudjetlar — TZ da yo'q, lekin mavjud ilovada bor edi va ma'lumot
 * yo'qotmaslik uchun saqlab qolindi.
 */
function BudgetsSection() {
  const [showAdd, setShowAdd] = useState(false);
  const [category, setCategory] = useState('');
  const [limit, setLimit] = useState('');

  const budgets = useLiveQuery(() => idb.budgets.toArray(), [], []);
  const expenses = useLiveQuery(() => idb.expenses.toArray(), [], []);

  const currentMonth = getCurrentMonth();
  const monthExpenses = useMemo(
    () => expenses.filter((e) => monthOf(e.date) === currentMonth),
    [expenses, currentMonth],
  );
  const monthBudgets = useMemo(
    () => budgets.filter((b) => b.month === currentMonth),
    [budgets, currentMonth],
  );

  const handleAdd = async () => {
    const value = parseFloat(limit.replace(',', '.'));
    if (!category.trim() || !Number.isFinite(value) || value <= 0) {
      showToast('Укажите категорию и лимит', 'error');
      return;
    }
    try {
      await budgetsRepo.addBudget({ category, limit: value, month: currentMonth });
      setCategory(''); setLimit(''); setShowAdd(false);
      showToast('Бюджет сохранён');
    } catch (e) {
      showError(e);
    }
  };

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-[20px] p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold text-sm">Лимиты на месяц</div>
          <div className="text-[10px] opacity-40 mt-0.5">
            Считаются по расходам текущего месяца
          </div>
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="glass-circle w-11 h-11 flex items-center justify-center hover:scale-110 active:scale-95 transition-all shrink-0"
        >
          <Plus className={`w-5 h-5 transition-transform duration-300 ${showAdd ? 'rotate-45' : ''}`} />
        </button>
      </div>

      {showAdd && (
        <div className="glass-card rounded-[20px] p-4 space-y-3 animate-fade-in-scale">
          <input
            type="text" placeholder="Категория" value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <input
            type="text" inputMode="decimal" placeholder="Лимит" value={limit}
            onChange={(e) => setLimit(e.target.value.replace(/[^\d.,]/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <button
            onClick={handleAdd}
            className="w-full py-3 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/20 transition-all active:scale-[0.98]"
          >
            Добавить бюджет
          </button>
        </div>
      )}

      <div className="space-y-2 stagger-children">
        {monthBudgets.length === 0 ? (
          <div className="glass-card rounded-[24px] p-10 text-center animate-fade-in-scale">
            <Coins className="w-10 h-10 mx-auto mb-3 opacity-30 animate-float" />
            <p className="text-sm font-semibold">Бюджетов нет</p>
            <p className="text-xs opacity-40 mt-1">Задайте лимит по категории расходов</p>
          </div>
        ) : (
          monthBudgets.map((b) => {
            const spent = monthExpenses
              .filter((e) => e.category === b.category)
              .reduce((s, e) => s + e.amount, 0);
            const pct = (spent / b.limit) * 100;
            const over = pct > 100;
            return (
              <div key={b.id} className="glass-card rounded-[18px] p-4 hover:scale-[1.02] transition-all duration-300">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Coins className="w-4 h-4 opacity-50 shrink-0" />
                    <span className="font-semibold text-sm truncate">{b.category}</span>
                    {over && (
                      <span className="px-1.5 py-0.5 rounded-md bg-red-500/15 text-red-400 text-[9px] font-bold shrink-0">
                        превышен
                      </span>
                    )}
                  </div>
                  <button onClick={() => budgetsRepo.deleteBudget(b.id)} className="shrink-0">
                    <Trash2 className="w-4 h-4 opacity-25 hover:opacity-100 transition-all" />
                  </button>
                </div>
                <div className="w-full progress-bg h-2 mb-2 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      over ? 'bg-red-500' : pct > 75 ? 'bg-yellow-500' : 'bg-green-500'
                    }`}
                    style={{ width: `${Math.min(pct, 100)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] opacity-40 gap-2">
                  <span className={over ? 'text-red-400 opacity-100' : ''}>
                    Потрачено: {formatCurrency(spent)}
                  </span>
                  <span className="shrink-0">Лимит: {formatCurrency(b.limit)}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
