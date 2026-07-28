import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Book, Briefcase, Car, Coffee, CreditCard, Gift, Heart, Home, Pencil, Plane,
  Plus, Search, ShoppingBag, Tag, Trash2, TrendingDown, TrendingUp, X,
  type LucideIcon,
} from 'lucide-react';

import type { Expense, Income } from '../db/schema';
import * as finance from '../db/repo/finance';
import { SectionExport } from './SectionExport';
import { showError, showToast } from './Toast';
import { notify } from '../lib/notify';
import {
  availableMonths, formatCurrency, formatDate, formatMonthShort, getCurrentMonth, monthOf,
} from '../lib/format';

export const EXPENSE_CATS: Array<{ name: string; icon: LucideIcon }> = [
  { name: 'Еда', icon: Coffee }, { name: 'Транспорт', icon: Car },
  { name: 'Жильё', icon: Home }, { name: 'Развлечения', icon: Heart },
  { name: 'Здоровье', icon: Heart }, { name: 'Одежда', icon: ShoppingBag },
  { name: 'Образование', icon: Book }, { name: 'Путешествия', icon: Plane },
  { name: 'Материалы', icon: ShoppingBag }, { name: 'Прочее', icon: Tag },
];

export const INCOME_CATS: Array<{ name: string; icon: LucideIcon }> = [
  { name: 'Касса', icon: CreditCard }, { name: 'Зарплата', icon: Briefcase },
  { name: 'Фриланс', icon: CreditCard }, { name: 'Инвестиции', icon: TrendingUp },
  { name: 'Подарок', icon: Gift }, { name: 'Бизнес', icon: Briefcase },
  { name: 'Общий', icon: Tag },
];

/** Ikkala bo'lim uchun umumiy qator ko'rinishi. */
interface Row {
  id: string;
  amount: number;
  category: string;
  description: string;
  date: string;
  /** Sotuv/qarz to'lovidan kelgan — qo'lda o'chirib bo'lmaydi. */
  locked: boolean;
  sourceLabel: string | null;
}

interface Props {
  kind: 'income' | 'expense';
  incomes: Income[];
  expenses: Expense[];
}

/**
 * «Доходы» va «Расходы» — TZ §6 bo'yicha mustaqil bo'limlar: har birining
 * o'z ro'yxati, o'z formasi, o'z eksporti va oylik guruhlashi bor.
 * Bitta komponent, chunki mantiq bir xil — farqi maydonlar va ranglarda.
 */
export function FinanceSection({ kind, incomes, expenses }: Props) {
  const isIncome = kind === 'income';

  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonth());
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);

  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [saving, setSaving] = useState(false);

  const cats = isIncome ? INCOME_CATS : EXPENSE_CATS;
  const accent = isIncome ? 'text-green-500' : 'text-red-400';
  const accentBg = isIncome ? 'bg-green-500/15 text-green-500' : 'bg-red-400/15 text-red-400';

  const rows = useMemo<Row[]>(() => {
    const source: Row[] = isIncome
      ? incomes.map((i) => ({
          id: i.id,
          amount: i.amount,
          category: i.category,
          description: i.description,
          date: i.date,
          locked: i.source !== 'manual',
          sourceLabel: i.source === 'sale' ? 'продажа'
            : i.source === 'debt_payment' ? 'оплата долга' : null,
        }))
      : expenses.map((e) => ({
          id: e.id,
          amount: e.amount,
          category: e.category,
          description: e.description,
          date: e.date,
          locked: false,
          sourceLabel: null,
        }));
    return source.sort((a, b) => b.date.localeCompare(a.date));
  }, [isIncome, incomes, expenses]);

  const allMonths = useMemo(() => availableMonths(rows.map((r) => r.date)), [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (monthOf(r.date) !== selectedMonth) return false;
      if (!q) return true;
      return r.description.toLowerCase().includes(q) || r.category.toLowerCase().includes(q);
    });
  }, [rows, selectedMonth, search]);

  const monthTotal = filtered.reduce((s, r) => s + r.amount, 0);
  const allTimeTotal = rows.reduce((s, r) => s + r.amount, 0);

  /** Kategoriya kesimi — shu oy uchun. */
  const byCategory = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of filtered) map[r.category] = (map[r.category] ?? 0) + r.amount;
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [filtered]);

  // ===== FORMA =====
  const openCreate = () => {
    setEditing(null);
    setAmount(''); setCategory(''); setDescription('');
    setDate(new Date().toISOString().split('T')[0]);
    setShowForm(true);
  };

  const openEdit = (row: Row) => {
    if (isIncome) return; // daromadni tahrirlash yo'q — manba yozuvga bog'liq
    const e = expenses.find((x) => x.id === row.id);
    if (!e) return;
    setEditing(e);
    setAmount(String(e.amount));
    setCategory(e.category);
    setDescription(e.description);
    setDate(e.date);
    setShowForm(true);
  };

  const handleSave = async () => {
    const value = parseFloat(amount.replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      showToast('Укажите сумму', 'error');
      return;
    }
    setSaving(true);
    try {
      if (isIncome) {
        const { completedGoals } = await finance.addIncome({
          description, amount: value, date, category: category || 'Общий',
        });
        showToast('Доход сохранён');
        await notify('paymentReceived', '💰 Доход', `${formatCurrency(value)} — ${category || 'Общий'}`);
        for (const g of completedGoals) {
          await notify('goal', `🎯 ${g.name}`, 'Цель достигнута!');
        }
      } else if (editing) {
        await finance.updateExpense(editing.id, {
          description, amount: value, date, category: category || 'Прочее',
        });
        showToast('Расход обновлён');
      } else {
        await finance.addExpense({
          description, amount: value, date, category: category || 'Прочее',
        });
        showToast('Расход сохранён');
        await notify('paymentReceived', '💸 Расход', `${formatCurrency(value)} — ${category || 'Прочее'}`);
      }
      setShowForm(false);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: Row) => {
    try {
      if (isIncome) await finance.deleteIncome(row.id);
      else await finance.deleteExpense(row.id);
      showToast('Удалено', 'error');
    } catch (e) {
      showError(e);
    }
  };

  const buildSheets = async () => [{
    name: isIncome ? 'Доходы' : 'Расходы',
    rows: rows.map((r) => ({
      'Описание': r.description,
      'Категория': r.category,
      'Сумма': r.amount,
      ...(isIncome ? { 'Источник': r.sourceLabel ?? 'вручную' } : {}),
      'Дата': formatDate(r.date),
    })),
  }];

  return (
    <div className="space-y-4">
      {/* Yig'indi */}
      <div className="glass-card rounded-[24px] p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className={`flex items-center gap-1.5 text-xs mb-2 font-medium ${accent}`}>
              {isIncome ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
              {isIncome ? 'Доход за месяц' : 'Расход за месяц'}
            </div>
            <div className={`text-2xl font-bold break-words animate-count-up ${accent}`}>
              {formatCurrency(monthTotal)}
            </div>
          </div>
          <button
            onClick={openCreate}
            className={`glass-circle w-12 h-12 flex items-center justify-center hover:scale-110 active:scale-95 transition-all shrink-0 ${accent}`}
          >
            <Plus className="w-6 h-6" />
          </button>
        </div>
        <div className="mt-4 pt-4 border-t border-white/10 flex justify-between items-center">
          <span className="text-xs opacity-50">За всё время</span>
          <span className="text-sm font-bold opacity-70">{formatCurrency(allTimeTotal)}</span>
        </div>
      </div>

      {/* Oylar */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
        {allMonths.map((m) => (
          <button
            key={m}
            onClick={() => setSelectedMonth(m)}
            className={`px-4 py-2.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-300 ${
              selectedMonth === m
                ? 'bg-gradient-to-r from-purple-500 to-violet-500 text-white shadow-lg shadow-purple-500/25 scale-105'
                : 'glass-pill hover:scale-105 active:scale-95'
            }`}
          >
            {formatMonthShort(m)}
          </button>
        ))}
      </div>

      <SectionExport fileBase={isIncome ? 'dohody' : 'rashody'} buildSheets={buildSheets} />

      {/* Kategoriya kesimi */}
      {byCategory.length > 0 && (
        <div className="glass-card rounded-[20px] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-50 mb-3">
            По категориям за месяц
          </div>
          <div className="space-y-2">
            {byCategory.map(([cat, amt]) => (
              <div key={cat}>
                <div className="flex justify-between text-[11px] mb-1 gap-2">
                  <span className="font-medium truncate">{cat}</span>
                  <span className="opacity-50 shrink-0">{formatCurrency(amt)}</span>
                </div>
                <div className="w-full progress-bg h-1.5">
                  <div
                    className={`h-1.5 rounded-full transition-all duration-700 ${
                      isIncome ? 'bg-green-500' : 'bg-red-400'
                    }`}
                    style={{ width: `${(amt / byCategory[0][1]) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Qidiruv */}
      <div className="flex items-center gap-2.5 glass-input rounded-2xl px-4 py-3">
        <Search className="w-4 h-4 opacity-30 shrink-0" />
        <input
          type="text" placeholder="Поиск по описанию…" value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:opacity-40"
        />
        {search && (
          <button onClick={() => setSearch('')} className="shrink-0">
            <X className="w-4 h-4 opacity-40" />
          </button>
        )}
      </div>

      {/* Ro'yxat */}
      <div className="space-y-2.5 stagger-children">
        {filtered.length === 0 ? (
          <div className="glass-card rounded-[24px] p-10 text-center animate-fade-in-scale">
            {isIncome
              ? <TrendingUp className="w-10 h-10 mx-auto mb-3 opacity-20 animate-float" />
              : <TrendingDown className="w-10 h-10 mx-auto mb-3 opacity-20 animate-float" />}
            <p className="text-sm font-semibold">
              {isIncome ? 'Нет доходов' : 'Нет расходов'}
            </p>
            <p className="text-xs opacity-40 mt-1">за выбранный период</p>
          </div>
        ) : (
          filtered.map((r, idx) => {
            const Icon = cats.find((c) => c.name === r.category)?.icon ?? Tag;
            return (
              <div
                key={r.id}
                className="glass-card rounded-[20px] p-4 flex items-center justify-between gap-2 hover:scale-[1.02] transition-all duration-300 group"
                style={{ animationDelay: `${idx * 0.04}s` }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 group-hover:scale-110 transition-all ${accentBg}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">
                      {r.description || r.category}
                    </div>
                    <div className="text-xs opacity-40 truncate">
                      {r.category} · {formatDate(r.date)}
                      {r.sourceLabel && ` · ${r.sourceLabel}`}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className={`font-bold text-sm ${accent}`}>
                    {isIncome ? '+' : '−'}{formatCurrency(r.amount)}
                  </span>
                  {!isIncome && (
                    <button
                      onClick={() => openEdit(r)}
                      className="p-1.5 rounded-xl hover:bg-purple-500/10 transition-all"
                    >
                      <Pencil className="w-4 h-4 opacity-25 hover:opacity-100" />
                    </button>
                  )}
                  <button
                    onClick={() => handleDelete(r)}
                    title={r.locked ? 'Создано продажей или оплатой долга' : 'Удалить'}
                    className="p-1.5 rounded-xl hover:bg-red-500/10 transition-all"
                  >
                    <Trash2 className={`w-4 h-4 transition-all ${
                      r.locked ? 'opacity-15' : 'opacity-30 hover:opacity-100 hover:text-red-400'
                    }`} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ===== FORMA ===== */}
      {showForm && createPortal(
        <div
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center animate-fade-in-scale"
          onClick={() => setShowForm(false)}
          style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(8px)' }}
        >
          <div
            className="glass-card-strong w-full max-w-lg mx-0 sm:mx-4 rounded-t-[28px] sm:rounded-[28px] p-6 animate-slide-in-right box-border"
            style={{ paddingBottom: 'calc(24px + var(--sab, 0px))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-lg font-bold">
                {editing ? 'Изменить расход' : isIncome ? 'Новый доход' : 'Новый расход'}
              </h2>
              <button
                onClick={() => setShowForm(false)}
                className="w-9 h-9 glass-pill rounded-xl flex items-center justify-center hover:scale-110 transition-all"
              >
                <X className="w-5 h-5 opacity-50" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                type="text" inputMode="decimal" placeholder="Сумма" value={amount}
                autoFocus
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                className={`w-full glass-input rounded-2xl py-4 px-5 text-2xl font-bold outline-none focus:ring-2 placeholder:opacity-30 ${
                  isIncome ? 'focus:ring-green-500/40' : 'focus:ring-red-500/40'
                }`}
              />

              <div className="flex gap-2 flex-wrap">
                {cats.map((cat) => (
                  <button
                    key={cat.name}
                    onClick={() => setCategory(cat.name)}
                    className={`glass-pill px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-all hover:scale-105 active:scale-95 ${
                      category === cat.name
                        ? 'bg-purple-500/20 text-purple-400 border-purple-500/30'
                        : 'opacity-60 hover:opacity-100'
                    }`}
                  >
                    <cat.icon className="w-3.5 h-3.5" /> {cat.name}
                  </button>
                ))}
              </div>

              <input
                type="text" placeholder="Описание" value={description}
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                className="w-full glass-input rounded-2xl py-3 px-5 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
              />

              <div>
                <label className="text-[10px] opacity-40 px-1 mb-1 block">
                  Дата (необязательно — по умолчанию сегодня)
                </label>
                <input
                  type="date" value={date} onChange={(e) => setDate(e.target.value)}
                  className="w-full glass-input rounded-2xl py-3 px-5 text-sm outline-none focus:ring-2 focus:ring-purple-500/40"
                />
              </div>

              <button
                onClick={handleSave}
                disabled={saving}
                className="w-full py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" /> {saving ? 'Сохраняем…' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
