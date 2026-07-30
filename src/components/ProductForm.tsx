import type { KeyboardEvent } from 'react';

import { UNITS, type Product, type Unit } from '../db/schema';
import type { ProductInput } from '../db/repo/products';

export interface ProductFormValue {
  name: string;
  purchasePrice: string;
  salePrice: string;
  quantity: string;
  unit: Unit;
}

const EMPTY: ProductFormValue = {
  name: '', purchasePrice: '', salePrice: '', quantity: '', unit: 'шт',
};

export function toProductInput(v: ProductFormValue): ProductInput {
  return {
    name: v.name.trim(),
    unit: v.unit,
    purchasePrice: v.purchasePrice ? parseFloat(v.purchasePrice) : 0,
    salePrice: v.salePrice ? parseFloat(v.salePrice) : 0,
    quantity: v.quantity ? parseFloat(v.quantity) : 0,
  };
}

/**
 * Faqat nom majburiy.
 *
 * Narxlar ixtiyoriy (klient talabi): oyna biznesida narx ko'pincha o'lchamga
 * qarab sotuv paytida aniqlanadi, tovarni katalogga kiritishda esa hali
 * ma'lum bo'lmaydi. Narxsiz tovar kassaga tushadi va narxi savatda kiritiladi.
 */
export function isValid(v: ProductFormValue): boolean {
  return v.name.trim().length > 0;
}

interface Props {
  value: ProductFormValue;
  onChange: (v: ProductFormValue) => void;
  /** Enter bosilganda saqlash. */
  onSubmit?: () => void;
  autoFocus?: boolean;
}

/**
 * Mahsulot maydonlari (TZ §1) — «Товары» bo'limida ham, kassadagi tez
 * qo'shish oynasida ham bir xil forma ishlatiladi.
 * Majburiy: faqat nomi.
 */
export function ProductForm({ value, onChange, onSubmit, autoFocus }: Props) {
  const set = <K extends keyof ProductFormValue>(key: K, v: ProductFormValue[K]) =>
    onChange({ ...value, [key]: v });

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && onSubmit) onSubmit();
  };

  const num = (s: string) => s.replace(/[^\d.,]/g, '').replace(',', '.');

  return (
    <div className="space-y-3">
      <input
        type="text" placeholder="Название товара *" value={value.name}
        autoFocus={autoFocus}
        onChange={(e) => set('name', e.target.value)}
        onKeyDown={onKey}
        className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
      />

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] opacity-40 px-1 mb-1 block">Цена закупки</label>
          <input
            type="text" inputMode="decimal" placeholder="0" value={value.purchasePrice}
            onChange={(e) => set('purchasePrice', num(e.target.value))}
            onKeyDown={onKey}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-30"
          />
        </div>
        <div>
          <label className="text-[10px] opacity-40 px-1 mb-1 block">Цена продажи</label>
          <input
            type="text" inputMode="decimal" placeholder="0" value={value.salePrice}
            onChange={(e) => set('salePrice', num(e.target.value))}
            onKeyDown={onKey}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-30"
          />
        </div>
      </div>

      <p className="text-[10px] opacity-35 px-1 -mt-1 leading-relaxed">
        Цены можно не заполнять — тогда цену укажете при продаже
      </p>

      <div>
        <label className="text-[10px] opacity-40 px-1 mb-1 block">Количество</label>
        <input
          type="text" inputMode="decimal" placeholder="0" value={value.quantity}
          onChange={(e) => set('quantity', num(e.target.value))}
          onKeyDown={onKey}
          className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-30"
        />
      </div>

      <div>
        <label className="text-[10px] opacity-40 px-1 mb-1.5 block">Единица измерения</label>
        <div className="flex gap-1.5 flex-wrap">
          {UNITS.map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => set('unit', u)}
              className={`glass-pill px-3 py-2 rounded-xl text-xs font-semibold transition-all hover:scale-105 active:scale-95 ${
                value.unit === u
                  ? 'bg-purple-500/25 text-purple-400 border-purple-500/30'
                  : 'opacity-50 hover:opacity-100'
              }`}
            >
              {u}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function emptyProductForm(overrides: Partial<ProductFormValue> = {}): ProductFormValue {
  return { ...EMPTY, ...overrides };
}

export function productToForm(p: Product): ProductFormValue {
  return {
    name: p.name,
    purchasePrice: p.purchasePrice > 0 ? String(p.purchasePrice) : '',
    salePrice: String(p.salePrice),
    quantity: String(p.quantity),
    unit: p.unit,
  };
}
