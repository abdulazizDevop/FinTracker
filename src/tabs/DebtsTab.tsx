import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive, ArchiveRestore, Check, ChevronDown, HandCoins, Minus, PackageOpen,
  Plus, Trash2, TrendingDown, TrendingUp, Truck, Undo2, X,
} from 'lucide-react';

import {
  idb, type Debt, type DebtDirection, type PaymentMethod,
} from '../db/schema';
import * as debtsRepo from '../db/repo/debts';
import { SectionExport } from '../components/SectionExport';
import { ReturnGoodsDialog } from '../components/ReturnGoodsDialog';
import { SupplierReceiptDialog } from '../components/SupplierReceiptDialog';
import { showError, showToast } from '../components/Toast';
import { notify } from '../lib/notify';
import { formatCurrency, formatDate } from '../lib/format';

export function DebtsTab() {
  const [dir, setDir] = useState<DebtDirection>('owed');
  const [showArchive, setShowArchive] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);

  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);

  const [payingId, setPayingId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [returnDebt, setReturnDebt] = useState<Debt | null>(null);

  const all = useLiveQuery(() => idb.debts.toArray(), [], []);
  const payments = useLiveQuery(() => idb.debtPayments.toArray(), [], []);

  // Realizatsiya qarzlarini ajratish uchun — ularda tovarni qaytarish mumkin.
  const consignmentInvoiceIds = useLiveQuery(async () => {
    const rows = await idb.invoices.where('kind').equals('sale').toArray();
    return new Set(rows.filter((i) => i.paymentType === 'consignment').map((i) => i.id));
  }, [], new Set<string>());

  const totals = useMemo(() => {
    const open = all.filter((d) => d.archived === 0 && d.status === 'open');
    const owed = open.filter((d) => d.direction === 'owed').reduce((s, d) => s + d.remainingAmount, 0);
    const owe = open.filter((d) => d.direction === 'owe').reduce((s, d) => s + d.remainingAmount, 0);
    return { owed, owe, balance: owed - owe };
  }, [all]);

  const list = useMemo(() => {
    const flag = showArchive ? 1 : 0;
    return all
      .filter((d) => d.direction === dir && d.archived === flag)
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
        return b.date.localeCompare(a.date);
      });
  }, [all, dir, showArchive]);

  const paymentsByDebt = useMemo(() => {
    const map = new Map<string, typeof payments>();
    for (const p of payments) {
      const arr = map.get(p.debtId) ?? [];
      arr.push(p);
      map.set(p.debtId, arr);
    }
    for (const arr of map.values()) arr.sort((a, b) => b.date.localeCompare(a.date));
    return map;
  }, [payments]);

  const handleAdd = async () => {
    const value = parseFloat(amount.replace(',', '.'));
    if (!person.trim() || !Number.isFinite(value) || value <= 0) {
      showToast('Укажите имя и сумму', 'error');
      return;
    }
    try {
      await debtsRepo.createDebt({ direction: dir, person, amount: value, note, date });
      showToast(dir === 'owed' ? 'Долг записан: вам должны' : 'Долг записан: вы должны');
      setPerson(''); setAmount(''); setNote(''); setShowAdd(false);
    } catch (e) {
      showError(e);
    }
  };

  const handlePartial = async (debt: Debt) => {
    const value = parseFloat(payAmount.replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      showToast('Укажите сумму оплаты', 'error');
      return;
    }
    try {
      const applied = Math.min(value, debt.remainingAmount);
      const res = await debtsRepo.payDebt(debt.id, value, undefined, payMethod);
      setPayingId(null); setPayAmount(''); setPayMethod('cash');
      showToast(res.closed ? 'Долг закрыт!' : 'Платёж сохранён');
      await notify(
        'debtPaid',
        res.closed ? '✅ Долг закрыт' : '💵 Платёж принят',
        `${debt.person} — ${formatCurrency(applied)}`,
      );
      for (const g of res.completedGoals) await notify('goal', `🎯 ${g.name}`, 'Цель достигнута!');
    } catch (e) {
      showError(e);
    }
  };

  const handleFull = async (debt: Debt) => {
    try {
      const res = await debtsRepo.payDebtInFull(debt.id, undefined, 'cash');
      showToast('Долг закрыт');
      await notify('debtPaid', '✅ Долг закрыт', `${debt.person} — ${formatCurrency(debt.remainingAmount)}`);
      for (const g of res.completedGoals) await notify('goal', `🎯 ${g.name}`, 'Цель достигнута!');
    } catch (e) {
      showError(e);
    }
  };

  const handleRevert = async (paymentId: string, amountValue: number) => {
    if (!confirm(`Отменить платёж на ${formatCurrency(amountValue)}? Долг вырастет обратно, доход будет удалён.`)) return;
    try {
      await debtsRepo.revertPayment(paymentId);
      showToast('Платёж отменён', 'error');
    } catch (e) {
      showError(e);
    }
  };

  const handleArchive = async (debt: Debt) => {
    try {
      if (debt.archived === 1) {
        await debtsRepo.restoreDebt(debt.id);
        showToast('Возвращено из архива');
      } else {
        await debtsRepo.archiveDebt(debt.id);
        showToast('Перенесено в архив');
      }
    } catch (e) {
      showError(e);
    }
  };

  const handleDelete = async (debt: Debt) => {
    if (!confirm(`Удалить долг «${debt.person}» вместе с историей оплат?`)) return;
    try {
      await debtsRepo.deleteDebt(debt.id);
      showToast('Долг удалён', 'error');
    } catch (e) {
      showError(e);
    }
  };

  const buildSheets = async () => {
    const byId = new Map(all.map((d) => [d.id, d]));
    return [
      {
        name: 'Долги',
        rows: all.map((d) => ({
          'Направление': d.direction === 'owed' ? 'Мне должны' : 'Я должен',
          'Контрагент': d.person,
          'Сумма долга': d.originalAmount,
          'Оплачено': d.originalAmount - d.remainingAmount,
          'Остаток': d.remainingAmount,
          'Статус': d.status === 'closed' ? 'Закрыт' : 'Активен',
          'В архиве': d.archived === 1 ? 'да' : 'нет',
          'Заметка': d.note,
          'Дата': formatDate(d.date),
        })),
      },
      {
        name: 'Оплаты',
        rows: payments.map((p) => ({
          'Контрагент': byId.get(p.debtId)?.person ?? '—',
          'Направление': byId.get(p.debtId)?.direction === 'owe' ? 'Я должен' : 'Мне должны',
          'Сумма': p.amount,
          'Способ': p.method === 'transfer' ? 'Перевод' : 'Наличные',
          'Дата': formatDate(p.date),
        })),
      },
    ];
  };

  return (
    <div className="pb-4 space-y-4">
      <div className="flex items-center justify-between animate-fade-in-down">
        <div className="flex items-center gap-3">
          <div className="glass-circle w-11 h-11 flex items-center justify-center animate-float">
            <HandCoins className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Долги</h1>
            <p className="text-xs opacity-50">Кто кому должен</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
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
            onClick={() => setShowAdd(!showAdd)}
            className="glass-circle w-11 h-11 flex items-center justify-center hover:scale-110 active:scale-95 transition-all"
          >
            <Plus className={`w-5 h-5 transition-transform duration-300 ${showAdd ? 'rotate-45' : ''}`} />
          </button>
        </div>
      </div>

      <div className="glass-card rounded-[24px] p-5 stagger-children">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-green-500 text-xs mb-2 font-medium">
              <TrendingUp className="w-3.5 h-3.5" /> Мне должны
            </div>
            <div className="text-xl sm:text-2xl font-bold text-green-500 break-words">
              {formatCurrency(totals.owed)}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-red-400 text-xs mb-2 font-medium">
              <TrendingDown className="w-3.5 h-3.5" /> Я должен
            </div>
            <div className="text-xl sm:text-2xl font-bold text-red-400 break-words">
              {formatCurrency(totals.owe)}
            </div>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-white/10 flex justify-between items-center">
          <span className="text-xs opacity-50">Баланс долгов</span>
          <span className={`text-xl font-bold ${totals.balance >= 0 ? 'text-green-500' : 'text-red-400'}`}>
            {formatCurrency(totals.balance)}
          </span>
        </div>
      </div>

      <div className="glass-segmented rounded-xl p-1 flex">
        <button
          onClick={() => { setDir('owed'); setExpandedId(null); }}
          className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all ${
            dir === 'owed' ? 'bg-green-500 text-white shadow-lg shadow-green-500/20' : 'opacity-40'
          }`}
        >
          Мне должны
        </button>
        <button
          onClick={() => { setDir('owe'); setExpandedId(null); }}
          className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all ${
            dir === 'owe' ? 'bg-red-500 text-white shadow-lg shadow-red-500/20' : 'opacity-40'
          }`}
        >
          Я должен
        </button>
      </div>

      {/* Yetkazib beruvchidan kirim — faqat «Я должен» bo'limida (TZ §4) */}
      {dir === 'owe' && !showArchive && (
        <button
          onClick={() => setShowReceipt(true)}
          className="w-full py-3.5 glass-pill rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-95 transition-all"
        >
          <Truck className="w-4 h-4 text-purple-400" /> Приход от поставщика
        </button>
      )}

      <SectionExport fileBase="dolgi" buildSheets={buildSheets} />

      {showArchive && (
        <div className="glass-pill rounded-2xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2 text-purple-400">
          <Archive className="w-3.5 h-3.5" /> Показан архив
        </div>
      )}

      {showAdd && (
        <div className="glass-card rounded-[20px] p-4 space-y-3 animate-fade-in-scale max-w-full box-border">
          <input
            type="text" value={person} onChange={(e) => setPerson(e.target.value)}
            placeholder={dir === 'owed' ? 'Кто должен (имя)' : 'Кому должен (имя)'}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <input
            type="text" inputMode="decimal" placeholder="Сумма" value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <input
            type="text" placeholder="Заметка (необязательно)" value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <input
            type="date" value={date} onChange={(e) => setDate(e.target.value)}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40"
          />
          <button
            onClick={handleAdd}
            className="w-full py-3 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/20 transition-all active:scale-[0.98]"
          >
            Записать долг
          </button>
        </div>
      )}

      <div className="space-y-2.5 stagger-children">
        {list.length === 0 ? (
          <div className="glass-card rounded-[24px] p-10 text-center animate-fade-in-scale">
            <HandCoins className="w-10 h-10 mx-auto mb-3 opacity-30 animate-float" />
            <p className="text-sm font-semibold">{showArchive ? 'Архив пуст' : 'Долгов нет'}</p>
            <p className="text-xs opacity-40 mt-1">
              {showArchive
                ? 'Закрытые долги появятся здесь'
                : dir === 'owed' ? 'Вам никто не должен' : 'Вы никому не должны'}
            </p>
          </div>
        ) : (
          list.map((d) => {
            const paid = d.originalAmount - d.remainingAmount;
            const isClosed = d.status === 'closed';
            const hasPartial = paid > 0 && !isClosed;
            const history = paymentsByDebt.get(d.id) ?? [];
            const expanded = expandedId === d.id;

            return (
              <div
                key={d.id}
                className={`glass-card rounded-[18px] p-4 transition-all duration-300 ${isClosed ? 'opacity-60' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                      d.direction === 'owed' ? 'bg-green-500/15 text-green-500' : 'bg-red-400/15 text-red-400'
                    }`}>
                      {d.person.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`font-semibold text-sm truncate ${isClosed ? 'line-through' : ''}`}>
                          {d.person}
                        </span>
                        {d.invoiceId !== null && consignmentInvoiceIds.has(d.invoiceId) && (
                          <span className="px-1.5 py-0.5 rounded-md bg-blue-400/15 text-blue-400 text-[9px] font-bold shrink-0">
                            реализация
                          </span>
                        )}
                      </div>
                      <div className="text-xs opacity-40 truncate">
                        {d.note || formatDate(d.date)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className={`font-bold text-sm ${d.direction === 'owed' ? 'text-green-500' : 'text-red-400'}`}>
                      {formatCurrency(d.remainingAmount)}
                    </span>
                    <button
                      onClick={() => handleArchive(d)}
                      title={d.archived === 1 ? 'Вернуть из архива' : 'В архив'}
                      className="p-1.5 rounded-xl hover:bg-purple-500/10 transition-all"
                    >
                      {d.archived === 1
                        ? <ArchiveRestore className="w-4 h-4 opacity-40 hover:opacity-100" />
                        : <Archive className="w-4 h-4 opacity-30 hover:opacity-100" />}
                    </button>
                    <button
                      onClick={() => handleDelete(d)}
                      className="p-1.5 rounded-xl hover:bg-red-500/10 transition-all"
                    >
                      <Trash2 className="w-4 h-4 opacity-30 hover:opacity-100" />
                    </button>
                  </div>
                </div>

                {hasPartial && (
                  <div className="mt-3">
                    <div className="w-full progress-bg h-1.5 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-purple-500 to-violet-500 rounded-full transition-all duration-700"
                        style={{ width: `${Math.min(100, (paid / d.originalAmount) * 100)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] opacity-40 mt-1.5">
                      <span>Оплачено: {formatCurrency(paid)}</span>
                      <span>Всего: {formatCurrency(d.originalAmount)}</span>
                    </div>
                  </div>
                )}

                {!isClosed && (
                  <div className="flex gap-2 mt-3">
                    {payingId === d.id ? (
                      <div className="w-full space-y-2 animate-fade-in-scale">
                        <div className="flex gap-2">
                          <input
                            type="text" inputMode="decimal" placeholder="Сумма платежа"
                            value={payAmount} autoFocus
                            onChange={(e) => setPayAmount(e.target.value.replace(/[^\d.,]/g, ''))}
                            onKeyDown={(e) => e.key === 'Enter' && handlePartial(d)}
                            className="flex-1 min-w-0 glass-input rounded-xl py-2 px-3 text-xs outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
                          />
                          <button
                            onClick={() => handlePartial(d)}
                            className="px-3 py-2 rounded-xl bg-gradient-to-r from-purple-500 to-violet-500 text-white text-xs font-semibold active:scale-95 transition-all"
                          >
                            OK
                          </button>
                          <button
                            onClick={() => { setPayingId(null); setPayAmount(''); setPayMethod('cash'); }}
                            className="glass-pill w-8 h-8 flex items-center justify-center shrink-0"
                          >
                            <X className="w-3.5 h-3.5 opacity-50" />
                          </button>
                        </div>
                        {/* Pul qaysi kanal orqali keldi — sverka uchun */}
                        <div className="glass-segmented rounded-xl p-1 flex">
                          <button
                            onClick={() => setPayMethod('cash')}
                            className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                              payMethod === 'cash' ? 'bg-green-500 text-white' : 'opacity-40'
                            }`}
                          >
                            Наличными
                          </button>
                          <button
                            onClick={() => setPayMethod('transfer')}
                            className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                              payMethod === 'transfer' ? 'bg-emerald-500 text-white' : 'opacity-40'
                            }`}
                          >
                            Переводом
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          onClick={() => { setPayingId(d.id); setPayAmount(''); }}
                          className="glass-pill px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-all"
                        >
                          <Minus className="w-3 h-3" /> Частично
                        </button>
                        {/* Realizatsiyada qarzni tovar bilan ham yopish mumkin */}
                        {d.invoiceId !== null && consignmentInvoiceIds.has(d.invoiceId) && (
                          <button
                            onClick={() => setReturnDebt(d)}
                            className="glass-pill px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-all text-blue-400"
                          >
                            <PackageOpen className="w-3 h-3" /> Вернуть товар
                          </button>
                        )}
                        <button
                          onClick={() => handleFull(d)}
                          className="glass-pill px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-all text-green-500"
                        >
                          <Check className="w-3 h-3" /> Закрыть долг
                        </button>
                      </>
                    )}
                  </div>
                )}

                {isClosed && (
                  <div className="flex items-center gap-1.5 text-green-500 text-xs font-semibold mt-2">
                    <Check className="w-3.5 h-3.5" /> Долг закрыт · {formatCurrency(d.originalAmount)}
                  </div>
                )}

                {/* To'lovlar tarixi */}
                {history.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-white/5">
                    <button
                      onClick={() => setExpandedId(expanded ? null : d.id)}
                      className="w-full flex items-center justify-between gap-2 text-[11px] opacity-50 hover:opacity-100 transition-opacity"
                    >
                      <span>История оплат · {history.length}</span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                    </button>

                    {expanded && (
                      <div className="mt-2 space-y-1.5 animate-fade-in-scale">
                        {history.map((p) => (
                          <div
                            key={p.id}
                            className="glass-inner rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold">{formatCurrency(p.amount)}</div>
                              <div className="text-[10px] opacity-40">
                                {formatDate(p.date)}
                                {p.method === 'transfer' ? ' · переводом' : ' · наличными'}
                              </div>
                            </div>
                            <button
                              onClick={() => handleRevert(p.id, p.amount)}
                              title="Отменить платёж"
                              className="p-1.5 rounded-lg hover:bg-red-500/10 transition-all shrink-0"
                            >
                              <Undo2 className="w-3.5 h-3.5 opacity-40 hover:opacity-100 hover:text-red-400" />
                            </button>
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

      <SupplierReceiptDialog open={showReceipt} onClose={() => setShowReceipt(false)} />

      <ReturnGoodsDialog debt={returnDebt} onClose={() => setReturnDebt(null)} />
    </div>
  );
}
