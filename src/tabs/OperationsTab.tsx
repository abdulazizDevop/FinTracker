import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { TrendingDown, TrendingUp, Wallet } from 'lucide-react';

import { idb } from '../db/schema';
import { FinanceSection } from '../components/FinanceSection';
import { formatCurrency, getCurrentMonth, monthOf } from '../lib/format';

/**
 * TZ §6: daromad va xarajat — alohida bo'limlar. Ular bitta tabda, lekin
 * mustaqil ekranlar sifatida: har birining o'z ro'yxati, formasi, kategoriya
 * kesimi va eksporti bor. Umumiy balans yuqorida qoladi, chunki kundalik
 * savol «bu oy nima qoldi?» — ikkala raqamsiz javob bermaydi.
 */
export function OperationsTab() {
  const [kind, setKind] = useState<'income' | 'expense'>('income');

  const incomes = useLiveQuery(() => idb.incomes.toArray(), [], []);
  const expenses = useLiveQuery(() => idb.expenses.toArray(), [], []);

  const month = getCurrentMonth();
  const monthIncome = incomes
    .filter((i) => monthOf(i.date) === month)
    .reduce((s, i) => s + i.amount, 0);
  const monthExpense = expenses
    .filter((e) => monthOf(e.date) === month)
    .reduce((s, e) => s + e.amount, 0);
  const balance = monthIncome - monthExpense;

  return (
    <div className="pb-4 space-y-4">
      <div className="flex items-center justify-between animate-fade-in-down">
        <div className="flex items-center gap-3">
          <div className="glass-circle w-11 h-11 flex items-center justify-center animate-float">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Операции</h1>
            <p className="text-xs opacity-50">Доходы и расходы</p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] opacity-40">Баланс месяца</div>
          <div className={`text-sm font-bold ${balance >= 0 ? 'text-green-500' : 'text-red-400'}`}>
            {formatCurrency(balance)}
          </div>
        </div>
      </div>

      {/* Bo'lim tanlash */}
      <div className="glass-segmented rounded-xl p-1 flex">
        <button
          onClick={() => setKind('income')}
          className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-1.5 ${
            kind === 'income' ? 'bg-green-500 text-white shadow-lg shadow-green-500/20' : 'opacity-40'
          }`}
        >
          <TrendingUp className="w-4 h-4" /> Доходы
        </button>
        <button
          onClick={() => setKind('expense')}
          className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-1.5 ${
            kind === 'expense' ? 'bg-red-500 text-white shadow-lg shadow-red-500/20' : 'opacity-40'
          }`}
        >
          <TrendingDown className="w-4 h-4" /> Расходы
        </button>
      </div>

      {/* `key` — bo'lim almashganda ichki holat (oy, qidiruv) tozalanadi */}
      <FinanceSection key={kind} kind={kind} incomes={incomes} expenses={expenses} />
    </div>
  );
}
