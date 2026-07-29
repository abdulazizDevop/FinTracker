import { createPortal } from 'react-dom';
import {
  Banknote, ChevronRight, CreditCard, Handshake, HandCoins, X,
} from 'lucide-react';

import type { PaymentType } from '../db/schema';
import { formatCurrency } from '../lib/format';

interface Option {
  type: PaymentType;
  icon: typeof Banknote;
  title: string;
  hint: string;
  /** Tanlangach nima bo'lishini bir jumlada aytadi. */
  effect: string;
  accent: string;
  ring: string;
}

const OPTIONS: Option[] = [
  {
    type: 'cash',
    icon: Banknote,
    title: 'Наличные',
    hint: 'Оплачено сразу',
    effect: 'Сумма попадёт в доходы, товар спишется со склада',
    accent: 'text-green-500',
    ring: 'hover:border-green-500/40 active:bg-green-500/10',
  },
  {
    type: 'transfer',
    icon: CreditCard,
    title: 'Перевод',
    hint: 'Оплачено на карту или счёт',
    effect: 'Как наличные, но в отчётах видно, что деньги пришли переводом',
    accent: 'text-emerald-400',
    ring: 'hover:border-emerald-400/40 active:bg-emerald-400/10',
  },
  {
    type: 'consignment',
    icon: Handshake,
    title: 'Реализация',
    hint: 'На продажу, непроданное вернут',
    effect: 'Долг создастся, но его можно закрыть и деньгами, и возвратом товара',
    accent: 'text-blue-400',
    ring: 'hover:border-blue-400/40 active:bg-blue-400/10',
  },
  {
    type: 'credit',
    icon: HandCoins,
    title: 'В долг',
    hint: 'Оплатит позже',
    effect: 'Долг создастся на сумму накладной, доход запишется при оплате',
    accent: 'text-amber-500',
    ring: 'hover:border-amber-500/40 active:bg-amber-500/10',
  },
];

interface Props {
  open: boolean;
  total: number;
  /** Ism kiritilmagan bo'lsa qarz/realizatsiya tanlovlari bloklanadi. */
  hasCustomer: boolean;
  onClose: () => void;
  onPick: (type: PaymentType) => void;
}

/**
 * «Выдать товар» — operatsiya turini tanlash.
 *
 * Klient talabi: tur nakladnoy rasmiylashtirilgandan **keyin**, katta
 * tugmalar orqali tanlansin. Kassir shoshib turganda uchta yirik nishon
 * segmentli pereklyuchateldan tez va xatosizroq.
 */
export function IssueGoodsSheet({ open, total, hasCustomer, onClose, onPick }: Props) {
  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[86] flex items-end sm:items-center justify-center animate-fade-in-scale"
      onClick={onClose}
      style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(10px)' }}
    >
      <div
        className="glass-card-strong w-full max-w-md rounded-t-[28px] sm:rounded-[28px] p-4 sm:p-5 animate-fade-in-up"
        style={{ paddingBottom: 'calc(16px + var(--sab, 0px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-2 mb-1">
          <h2 className="text-lg font-bold">Выдать товар</h2>
          <button
            onClick={onClose}
            className="w-9 h-9 glass-pill rounded-xl flex items-center justify-center hover:scale-110 transition-all shrink-0"
          >
            <X className="w-5 h-5 opacity-50" />
          </button>
        </div>
        <p className="text-2xl font-extrabold text-green-500 mb-4">{formatCurrency(total)}</p>

        <div className="space-y-2">
          {OPTIONS.map((o) => {
            const blocked = !hasCustomer && o.type !== 'cash' && o.type !== 'transfer';
            return (
              <button
                key={o.type}
                onClick={() => !blocked && onPick(o.type)}
                disabled={blocked}
                className={`w-full glass-inner rounded-2xl p-4 flex items-center gap-3 text-left border border-transparent transition-all ${
                  blocked ? 'opacity-35' : `${o.ring} active:scale-[0.98]`
                }`}
              >
                <o.icon className={`w-6 h-6 shrink-0 ${o.accent}`} />
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-sm">{o.title}</div>
                  <div className="text-[11px] opacity-50 mt-0.5">{o.hint}</div>
                  <div className="text-[10px] opacity-35 mt-1 leading-relaxed">
                    {blocked ? 'Сначала укажите имя покупателя' : o.effect}
                  </div>
                </div>
                {!blocked && <ChevronRight className="w-4 h-4 opacity-25 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Nakladnoyda va ro'yxatlarda ishlatiladigan yorliq. */
export const PAYMENT_LABEL: Record<PaymentType, string> = {
  cash: 'Наличные',
  transfer: 'Перевод',
  credit: 'В долг',
  consignment: 'Реализация',
};

/** Chekdagi shtamp matni. */
export const PAYMENT_STAMP: Record<PaymentType, string> = {
  cash: 'ОПЛАЧЕНО',
  transfer: 'ОПЛАЧЕНО ПЕРЕВОДОМ',
  credit: 'В ДОЛГ',
  consignment: 'РЕАЛИЗАЦИЯ',
};

export const PAYMENT_COLOR: Record<PaymentType, string> = {
  cash: 'text-green-500',
  transfer: 'text-emerald-400',
  credit: 'text-amber-500',
  consignment: 'text-blue-400',
};

export const PAYMENT_BG: Record<PaymentType, string> = {
  cash: 'bg-green-500/15 text-green-500',
  transfer: 'bg-emerald-400/15 text-emerald-400',
  credit: 'bg-amber-500/15 text-amber-500',
  consignment: 'bg-blue-400/15 text-blue-400',
};

export const PAYMENT_BORDER: Record<PaymentType, string> = {
  cash: 'border-green-500/60 text-green-500',
  transfer: 'border-emerald-400/60 text-emerald-400',
  credit: 'border-amber-500/60 text-amber-500',
  consignment: 'border-blue-400/60 text-blue-400',
};
