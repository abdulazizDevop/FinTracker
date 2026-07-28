import { createPortal } from 'react-dom';
import { Copy, Eye, FileDown, Send, Share2, Trash2, X } from 'lucide-react';

import type { Invoice } from '../db/schema';
import { fmtInvoiceNo } from '../config';
import { formatCurrency, formatDate } from '../lib/format';

export interface InvoiceActions {
  onOpen: () => void;
  onPdf: () => void;
  onShare: () => void;
  onWhatsapp: () => void;
  onCopy: () => void;
  onDelete: () => void;
}

interface Props {
  invoice: Invoice | null;
  onClose: () => void;
  actions: InvoiceActions;
}

/**
 * Nakladnoyni uzoq bosganda chiqadigan menyu (TZ §5).
 * Pastdan chiqadigan varaq — mobil qo'l bilan yetadigan joyda.
 */
export function InvoiceActionsSheet({ invoice, onClose, actions }: Props) {
  if (!invoice) return null;

  const items = [
    { icon: Eye, label: 'Открыть накладную', run: actions.onOpen },
    { icon: FileDown, label: 'Создать PDF', run: actions.onPdf },
    { icon: Share2, label: 'Отправить PDF', run: actions.onShare },
    { icon: Send, label: 'Отправить в WhatsApp', run: actions.onWhatsapp },
    { icon: Copy, label: 'Копировать текст', run: actions.onCopy },
  ];

  const run = (fn: () => void) => { onClose(); fn(); };

  return createPortal(
    <div
      className="fixed inset-0 z-[86] flex items-end justify-center animate-fade-in-scale"
      onClick={onClose}
      style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}
    >
      <div
        className="glass-card-strong w-full max-w-md rounded-t-[28px] p-4 animate-fade-in-up"
        style={{ paddingBottom: 'calc(16px + var(--sab, 0px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4" />

        <div className="flex items-center justify-between gap-2 px-2 pb-3 mb-2 border-b border-white/10">
          <div className="min-w-0">
            <div className="font-bold text-sm truncate">
              {fmtInvoiceNo(invoice.number)} · {invoice.customer}
            </div>
            <div className="text-[10px] opacity-40">
              {formatDate(invoice.date)} · {invoice.items.length} поз.
            </div>
          </div>
          <span className={`text-sm font-bold shrink-0 ${
            invoice.paymentType === 'credit' ? 'text-amber-500' : 'text-green-500'
          }`}>
            {formatCurrency(invoice.total)}
          </span>
        </div>

        <div className="space-y-0.5">
          {items.map(({ icon: Icon, label, run: fn }) => (
            <button
              key={label}
              onClick={() => run(fn)}
              className="w-full flex items-center gap-3 px-3 py-3.5 rounded-2xl hover:bg-white/5 active:bg-white/10 transition-colors text-left"
            >
              <Icon className="w-4.5 h-4.5 opacity-60 shrink-0" />
              <span className="text-sm font-medium">{label}</span>
            </button>
          ))}

          <button
            onClick={() => run(actions.onDelete)}
            className="w-full flex items-center gap-3 px-3 py-3.5 rounded-2xl hover:bg-red-500/10 active:bg-red-500/15 transition-colors text-left text-red-400"
          >
            <Trash2 className="w-4.5 h-4.5 shrink-0" />
            <span className="text-sm font-medium">Удалить накладную</span>
          </button>
        </div>

        <button
          onClick={onClose}
          className="w-full mt-2 py-3.5 glass-pill rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 active:scale-95 transition-all"
        >
          <X className="w-4 h-4" /> Закрыть
        </button>
      </div>
    </div>,
    document.body,
  );
}
