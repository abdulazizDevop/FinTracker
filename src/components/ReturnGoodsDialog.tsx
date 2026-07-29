import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check, PackageOpen, RotateCcw, TriangleAlert, Undo2, X,
} from 'lucide-react';

import type { Debt, GoodsReturn } from '../db/schema';
import * as returnsRepo from '../db/repo/returns';
import { NumberField } from './NumberField';
import { showError, showToast } from './Toast';
import { notify } from '../lib/notify';
import { formatCurrency, formatDate, formatQty } from '../lib/format';

interface Props {
  /** Realizatsiya qarzi. `null` — oyna yopiq. */
  debt: Debt | null;
  onClose: () => void;
}

/**
 * Realizatsiyadan tovarni qaytarib olish.
 *
 * Har pozitsiya bo'yicha qancha qaytarish mumkinligi ko'rsatiladi:
 * berilgan − allaqachon qaytarilgan. Qaytarilgach ombor to'ladi va qarz
 * shu summaga kamayadi.
 */
export function ReturnGoodsDialog({ debt, onClose }: Props) {
  const [rows, setRows] = useState<returnsRepo.ReturnableItem[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<GoodsReturn[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const invoiceId = debt?.invoiceId ?? null;

  const load = useCallback(async () => {
    if (!invoiceId) return;
    setLoading(true);
    try {
      setRows(await returnsRepo.returnableItems(invoiceId));
      setHistory(await returnsRepo.listReturns(invoiceId));
      setQty({});
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => { if (debt) void load(); }, [debt, load]);

  if (!debt) return null;

  const key = (r: returnsRepo.ReturnableItem) => r.productId ?? `name:${r.name}`;
  const selectedTotal = rows.reduce((s, r) => s + (qty[key(r)] ?? 0) * r.price, 0);
  const anySelected = selectedTotal > 0;
  const returnable = rows.filter((r) => r.remaining > 0);

  const handleReturn = async () => {
    setSaving(true);
    try {
      const lines = rows
        .map((r) => ({ item: r, qty: qty[key(r)] ?? 0 }))
        .filter((l) => l.qty > 0);

      const res = await returnsRepo.returnGoods(debt.invoiceId!, lines);

      if (res.overpaid > 0) {
        // Qaytgan tovar qiymati qolgan qarzdan oshdi — mijoz ortiqcha
        // to'lagan. Buni avtomatik hal qilmaymiz, faqat aniq aytamiz.
        showToast(
          `Товар принят. Переплата ${formatCurrency(res.overpaid)} — верните покупателю`,
          'error',
        );
      } else {
        showToast(
          res.debtClosed
            ? 'Товар принят · долг закрыт'
            : `Товар принят · осталось ${formatCurrency(res.debtRemaining)}`,
        );
      }
      await notify('debtPaid', '📦 Возврат товара', `${debt.person} — ${formatCurrency(res.total)}`);

      if (res.debtClosed) onClose();
      else await load();
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const handleRevert = async (ret: GoodsReturn) => {
    if (!confirm(`Отменить возврат на ${formatCurrency(ret.total)}? Товар снова уйдёт со склада, долг вырастет.`)) return;
    try {
      await returnsRepo.revertReturn(ret.id);
      showToast('Возврат отменён', 'error');
      await load();
    } catch (e) {
      showError(e);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[84] overflow-y-auto animate-fade-in-scale"
      onClick={onClose}
      style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}
    >
      <div className="min-h-full flex items-end sm:items-center justify-center">
        <div
          className="glass-card-strong w-full max-w-lg mx-0 sm:mx-4 my-0 sm:my-4 rounded-t-[28px] sm:rounded-[28px] p-6 animate-slide-in-right box-border"
          style={{ paddingBottom: 'calc(24px + var(--sab, 0px))' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-1">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <PackageOpen className="w-5 h-5 text-blue-400" /> Вернуть товар
            </h2>
            <button
              onClick={onClose}
              className="w-9 h-9 glass-pill rounded-xl flex items-center justify-center hover:scale-110 transition-all"
            >
              <X className="w-5 h-5 opacity-50" />
            </button>
          </div>
          <p className="text-[11px] opacity-40 mb-4">
            {debt.person} · долг {formatCurrency(debt.remainingAmount)}
          </p>

          {loading ? (
            <div className="py-10 text-center">
              <div className="w-7 h-7 mx-auto mb-2 rounded-full border-2 border-purple-500 border-t-transparent animate-spin" />
              <p className="text-xs opacity-40">Загружаем накладную…</p>
            </div>
          ) : returnable.length === 0 ? (
            <div className="glass-inner rounded-2xl p-6 text-center">
              <Check className="w-8 h-8 mx-auto mb-2 text-green-500 opacity-60" />
              <p className="text-sm font-semibold">Весь товар уже вернули</p>
              <p className="text-[11px] opacity-40 mt-1">
                Остаток долга можно закрыть только оплатой
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {returnable.map((r) => {
                const k = key(r);
                const picked = qty[k] ?? 0;
                return (
                  <div key={k} className="glass-inner rounded-2xl p-3">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{r.name}</div>
                        <div className="text-[10px] opacity-40">
                          выдано {formatQty(r.given)} {r.unit}
                          {r.returned > 0 && ` · вернули ${formatQty(r.returned)}`}
                          {' · '}
                          <span className="text-blue-400">
                            можно вернуть {formatQty(r.remaining)}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold shrink-0">
                        {formatCurrency(picked * r.price)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <NumberField
                        value={picked}
                        placeholder="0"
                        ariaLabel={`Вернуть ${r.name}`}
                        onCommit={(v) => setQty((q) => ({ ...q, [k]: Math.min(v, r.remaining) }))}
                        className="w-20 glass-input rounded-xl py-2 px-2 text-center text-sm font-bold outline-none focus:ring-2 focus:ring-blue-400/40"
                      />
                      <span className="text-[10px] opacity-40">{r.unit}</span>
                      <button
                        onClick={() => setQty((q) => ({ ...q, [k]: r.remaining }))}
                        className="ml-auto glass-pill px-3 py-1.5 rounded-full text-[11px] font-semibold active:scale-95 transition-all"
                      >
                        Всё
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="flex justify-between items-center pt-2 border-t border-white/10">
                <span className="text-xs opacity-60">К возврату</span>
                <span className="text-xl font-bold text-blue-400">
                  {formatCurrency(selectedTotal)}
                </span>
              </div>

              {selectedTotal > debt.remainingAmount && (
                <div className="flex items-start gap-2 text-[10px] text-amber-500 leading-relaxed">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Стоимость возврата больше остатка долга на{' '}
                    {formatCurrency(selectedTotal - debt.remainingAmount)}.
                    Долг закроется, а переплату нужно вернуть покупателю.
                  </span>
                </div>
              )}

              <button
                onClick={handleReturn}
                disabled={saving || !anySelected}
                className="w-full py-4 bg-gradient-to-r from-blue-500 to-cyan-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-blue-500/30 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                {saving ? 'Принимаем…' : 'Принять возврат'}
              </button>
            </div>
          )}

          {/* Qaytarishlar tarixi */}
          {history.length > 0 && (
            <div className="mt-4 pt-3 border-t border-white/10">
              <div className="text-[10px] font-bold uppercase tracking-wider opacity-50 mb-2">
                Возвраты · {history.length}
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {history.map((ret) => (
                  <div
                    key={ret.id}
                    className="glass-inner rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{formatCurrency(ret.total)}</div>
                      <div className="text-[10px] opacity-40 truncate">
                        {formatDate(ret.date)} ·{' '}
                        {ret.items.map((i) => `${i.name} ×${formatQty(i.qty)}`).join(', ')}
                      </div>
                    </div>
                    <button
                      onClick={() => handleRevert(ret)}
                      title="Отменить возврат"
                      className="p-1.5 rounded-lg hover:bg-red-500/10 transition-all shrink-0"
                    >
                      <Undo2 className="w-3.5 h-3.5 opacity-40 hover:opacity-100 hover:text-red-400" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
