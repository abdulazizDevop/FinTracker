import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, PackagePlus, X } from 'lucide-react';

import type { Product } from '../db/schema';
import * as productsRepo from '../db/repo/products';
import {
  ProductForm, emptyProductForm, isValid, toProductInput, type ProductFormValue,
} from './ProductForm';
import { showError, showToast } from './Toast';
import { notify } from '../lib/notify';

interface Props {
  open: boolean;
  /** Qidiruvda yozilgan matn — nom maydoniga oldindan qo'yiladi. */
  prefillName: string;
  onClose: () => void;
  /** Saqlangan mahsulot — chaqiruvchi uni nakladnoyga qo'shadi. */
  onCreated: (product: Product) => void;
}

/**
 * Kassadan chiqmasdan yangi mahsulot yaratish (TZ §1).
 *
 * Lime'dagi ManualItemDialog'dan muhim farqi: u yerda qo'lda kiritilgan tovar
 * faqat chekka tushardi, bu yerda esa saqlangandan keyin **ham omborga, ham
 * joriy nakladnoyga** qo'shiladi.
 */
export function QuickProductDialog({ open, prefillName, onClose, onCreated }: Props) {
  const [form, setForm] = useState<ProductFormValue>(emptyProductForm());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      // Miqdor bo'sh qolsa 0 bo'lardi va tovar darhol «нет в наличии» bo'lib
      // qolardi — kassada sotilayotgani uchun kamida 1 mantiqan to'g'ri.
      setForm(emptyProductForm({ name: prefillName, quantity: '1' }));
    }
  }, [open, prefillName]);

  const handleSave = async () => {
    if (!isValid(form)) {
      showToast('Укажите название и цену продажи', 'error');
      return;
    }
    setSaving(true);
    try {
      const input = toProductInput(form);

      // Bir xil nomli tovar bo'lsa yangisini yaratmaymiz — mavjudini
      // ishlatamiz, aks holda ombor ikkiga bo'linib ketardi.
      const existing = await productsRepo.findByName(input.name);
      if (existing) {
        showToast('Товар уже есть — добавлен в накладную');
        onCreated(existing);
        onClose();
        return;
      }

      const created = await productsRepo.createProduct(input);
      showToast('Товар создан и добавлен в накладную');
      await notify('productSaved', '📦 Товар сохранён', created.name);
      onCreated(created);
      onClose();
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[85] overflow-y-auto animate-fade-in-scale"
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
              <PackagePlus className="w-5 h-5 text-purple-400" /> Новый товар
            </h2>
            <button
              onClick={onClose}
              className="w-9 h-9 glass-pill rounded-xl flex items-center justify-center hover:scale-110 transition-all"
            >
              <X className="w-5 h-5 opacity-50" />
            </button>
          </div>
          <p className="text-[11px] opacity-40 mb-5">
            Товар попадёт на склад и сразу в текущую накладную
          </p>

          <ProductForm value={form} onChange={setForm} onSubmit={handleSave} autoFocus />

          <button
            onClick={handleSave}
            disabled={saving || !isValid(form)}
            className="w-full mt-5 py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" /> {saving ? 'Сохраняем…' : 'Сохранить и добавить'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
