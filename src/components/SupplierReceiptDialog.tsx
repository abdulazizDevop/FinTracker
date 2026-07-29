import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check, Minus, PackagePlus, Plus, Truck, TriangleAlert, X,
} from 'lucide-react';

import type { InvoiceItem, PaymentType, Product } from '../db/schema';
import * as invoicesRepo from '../db/repo/invoices';
import { NumberField } from './NumberField';
import { ProductPicker } from './ProductPicker';
import { QuickProductDialog } from './QuickProductDialog';
import { showError, showToast } from './Toast';
import { notify } from '../lib/notify';
import { formatCurrency } from '../lib/format';

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * Yetkazib beruvchidan kirim (TZ §4 «Я должен»).
 *
 * Ombor ko'payadi; «в долг» tanlansa «Я должен» qarzi yaratiladi.
 *
 * Muhim: kirim **xarajat sifatida yozilmaydi** — tovar tannarxi foyda
 * hisobiga sotilgan paytda COGS orqali kiradi. Aks holda bir xil pul ikki
 * marta hisoblanardi va tovar ko'p olingan oy sun'iy zararli ko'rinardi.
 */
export function SupplierReceiptDialog({ open, onClose }: Props) {
  const [supplier, setSupplier] = useState('');
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [paymentType, setPaymentType] = useState<PaymentType>('credit');
  const [saving, setSaving] = useState(false);

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickName, setQuickName] = useState('');

  const total = items.reduce((s, i) => s + i.qty * i.price, 0);

  const addProduct = (p: Product) => {
    setItems((prev) => {
      const idx = prev.findIndex((l) => l.productId === p.id);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, {
        productId: p.id,
        name: p.name,
        unit: p.unit,
        qty: 1,
        // Kirimda narx — xarid narxi. Katalogdagi oxirgi xarid narxi
        // taklif qilinadi, foydalanuvchi o'zgartirishi mumkin.
        price: p.purchasePrice || 0,
        purchasePrice: p.purchasePrice || 0,
      }];
    });
    showToast(`${p.name} — добавлен`);
  };

  const patchLine = (index: number, patch: Partial<InvoiceItem>) => {
    setItems((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  };

  const reset = () => {
    setSupplier(''); setItems([]); setPaymentType('credit');
  };

  const handleSave = async () => {
    if (!supplier.trim()) { showToast('Укажите поставщика', 'error'); return; }
    if (items.length === 0) { showToast('Добавьте хотя бы один товар', 'error'); return; }
    if (items.some((i) => i.price <= 0)) {
      showToast('У всех позиций должна быть цена закупки', 'error');
      return;
    }

    setSaving(true);
    try {
      const invoice = await invoicesRepo.createPurchase({
        supplier,
        items: items.map((i) => ({ ...i, purchasePrice: i.price })),
        paymentType,
      });
      showToast(
        paymentType === 'credit'
          ? `Приход записан · долг ${formatCurrency(invoice.total)}`
          : `Приход записан · оплачено ${paymentType === 'transfer' ? 'переводом' : 'наличными'}`,
      );
      await notify('invoice', '📦 Приход товара', `${supplier} — ${formatCurrency(invoice.total)}`);
      reset();
      onClose();
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[82] overflow-y-auto animate-fade-in-scale"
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
                <Truck className="w-5 h-5 text-purple-400" /> Приход от поставщика
              </h2>
              <button
                onClick={onClose}
                className="w-9 h-9 glass-pill rounded-xl flex items-center justify-center hover:scale-110 transition-all"
              >
                <X className="w-5 h-5 opacity-50" />
              </button>
            </div>
            <p className="text-[11px] opacity-40 mb-5">
              Склад пополнится, а при оплате «в долг» появится запись в «Я должен»
            </p>

            <input
              type="text" placeholder="Поставщик *" value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40 mb-3"
            />

            {/* Kirimda qoldig'i tugagan tovar ham kerak */}
            <ProductPicker
              onPick={addProduct}
              onCreateRequest={(name) => { setQuickName(name); setQuickOpen(true); }}
              onlyInStock={false}
              placeholder="Найти товар для прихода…"
            />

            {items.length > 0 && (
              <div className="glass-card rounded-[18px] p-3 mt-3 space-y-3">
                {items.map((i, idx) => (
                  <div key={`${i.productId}-${idx}`} className="border-b border-white/5 last:border-0 pb-3 last:pb-0">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="text-sm font-medium truncate min-w-0">{i.name}</div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-bold">{formatCurrency(i.qty * i.price)}</span>
                        <button
                          onClick={() => setItems(items.filter((_, j) => j !== idx))}
                          className="p-1 rounded-lg hover:bg-red-500/10 transition-all"
                        >
                          <X className="w-3.5 h-3.5 opacity-40" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => patchLine(idx, { qty: Math.max(0.001, i.qty - 1) })}
                        className="glass-pill w-8 h-8 rounded-xl flex items-center justify-center active:scale-90 transition-all shrink-0"
                      >
                        <Minus className="w-3.5 h-3.5 opacity-60" />
                      </button>
                      <NumberField
                        value={i.qty}
                        min={0.001}
                        ariaLabel="Количество"
                        onCommit={(v) => patchLine(idx, { qty: v })}
                        className="w-16 glass-input rounded-xl py-1.5 px-2 text-center text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500/40"
                      />
                      <button
                        onClick={() => patchLine(idx, { qty: i.qty + 1 })}
                        className="glass-pill w-8 h-8 rounded-xl flex items-center justify-center active:scale-90 transition-all shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5 opacity-60" />
                      </button>
                      <span className="text-[10px] opacity-40 shrink-0">{i.unit}</span>

                      <span className="text-[10px] opacity-40 shrink-0 ml-1">×</span>
                      <NumberField
                        value={i.price}
                        placeholder="цена"
                        ariaLabel="Цена закупки"
                        onCommit={(v) => patchLine(idx, { price: v })}
                        className="flex-1 min-w-0 glass-input rounded-xl py-1.5 px-2 text-center text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-30 placeholder:font-normal"
                      />
                    </div>
                  </div>
                ))}

                <div className="flex justify-between items-center pt-2 border-t border-white/10">
                  <span className="text-xs opacity-60">ИТОГО</span>
                  <span className="text-xl font-bold text-purple-400">{formatCurrency(total)}</span>
                </div>
              </div>
            )}

            <div className="glass-segmented rounded-xl p-1 flex mt-3">
              <button
                onClick={() => setPaymentType('credit')}
                className={`flex-1 py-2.5 rounded-xl text-[11px] font-semibold transition-all ${
                  paymentType === 'credit' ? 'bg-red-500 text-white shadow-lg shadow-red-500/20' : 'opacity-40'
                }`}
              >
                В долг
              </button>
              <button
                onClick={() => setPaymentType('cash')}
                className={`flex-1 py-2.5 rounded-xl text-[11px] font-semibold transition-all ${
                  paymentType === 'cash' ? 'bg-green-500 text-white shadow-lg shadow-green-500/20' : 'opacity-40'
                }`}
              >
                Наличными
              </button>
              <button
                onClick={() => setPaymentType('transfer')}
                className={`flex-1 py-2.5 rounded-xl text-[11px] font-semibold transition-all ${
                  paymentType === 'transfer' ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' : 'opacity-40'
                }`}
              >
                Переводом
              </button>
            </div>

            <div className="flex items-start gap-2 text-[10px] opacity-50 leading-relaxed mt-3">
              <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-purple-400" />
              <span>
                Закупка не попадёт в «Расходы»: себестоимость товара учитывается
                в прибыли в момент его продажи. Иначе месяц крупной закупки
                выглядел бы убыточным.
              </span>
            </div>

            <button
              onClick={handleSave}
              disabled={saving || items.length === 0 || !supplier.trim()}
              className="w-full mt-4 py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
            >
              {items.length === 0
                ? <><PackagePlus className="w-4 h-4" /> Добавьте товар</>
                : <><Check className="w-4 h-4" /> {saving ? 'Сохраняем…' : `Оприходовать · ${formatCurrency(total)}`}</>}
            </button>
          </div>
        </div>
      </div>

      <QuickProductDialog
        open={quickOpen}
        prefillName={quickName}
        onClose={() => setQuickOpen(false)}
        onCreated={addProduct}
      />
    </>,
    document.body,
  );
}
