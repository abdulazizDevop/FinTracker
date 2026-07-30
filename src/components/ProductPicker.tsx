import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { PackagePlus, Search, X } from 'lucide-react';

import { idb, type Product } from '../db/schema';
import { useDebounce } from '../hooks/useDebounce';
import { formatCurrency, formatQty } from '../lib/format';

interface Props {
  /** Mahsulot tanlanganda — nakladnoyga qo'shiladi. */
  onPick: (product: Product) => void;
  /** «Добавить товар» bosilganda; joriy qidiruv matni uzatiladi. */
  onCreateRequest: (prefillName: string) => void;
  /**
   * Sotuvda faqat omborda bori ko'rsatiladi (TZ §1). Yetkazib beruvchidan
   * kirimda esa aksincha — qoldig'i tugagan tovar aynan kerak bo'ladi.
   */
  onlyInStock?: boolean;
  placeholder?: string;
}

/**
 * Kassa qidiruvi — Lime'ning FuzzyDialog UX'i, FinTracker dizaynida.
 *
 * TZ §1: nom bo'yicha qidiruv; **faqat omborda mavjud** mahsulotlar;
 * bosilganda avtomatik nakladnoyga qo'shiladi; topilmasa — yaratish tugmasi.
 */
export function ProductPicker({
  onPick,
  onCreateRequest,
  onlyInStock = true,
  placeholder = 'Найти товар по названию…',
}: Props) {
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query, 200);

  // Butun katalog o'qiladi va xotirada filtrlanadi — bir kishilik biznesda
  // katalog bir necha yuz pozitsiya, bu tezroq va indeks murakkabligisiz.
  const products = useLiveQuery(
    () => idb.products.where('archived').equals(0).toArray(),
    [], [],
  );

  const results = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    if (!q) return [];

    const matched = products.filter(
      (p) => (!onlyInStock || p.quantity > 0) && p.nameLower.includes(q),
    );
    matched.sort((a, b) => {
      const aStarts = a.nameLower.startsWith(q) ? 0 : 1;
      const bStarts = b.nameLower.startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.name.localeCompare(b.name, 'ru');
    });
    return matched.slice(0, 30);
  }, [products, debounced, onlyInStock]);

  /** Qidiruv topmadi, lekin omborda tugagan bir xil nomli tovar bor. */
  const outOfStockHit = useMemo(() => {
    if (!onlyInStock) return null;
    const q = debounced.trim().toLowerCase();
    if (!q || results.length > 0) return null;
    return products.find((p) => p.quantity <= 0 && p.nameLower.includes(q)) ?? null;
  }, [products, debounced, results.length, onlyInStock]);

  // Tanlangandan keyin qidiruvni tozalaymiz — kassir darhol keyingisini yozadi.
  const handlePick = (p: Product) => {
    onPick(p);
    setQuery('');
  };

  const showEmpty = debounced.trim().length > 0 && results.length === 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2.5 glass-input rounded-2xl px-4 py-3">
        <Search className="w-4 h-4 opacity-30 shrink-0" />
        <input
          type="text"
          placeholder={placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:opacity-40"
        />
        {query && (
          <button onClick={() => setQuery('')} className="shrink-0">
            <X className="w-4 h-4 opacity-40" />
          </button>
        )}
      </div>

      {results.length > 0 && (
        <div className="glass-card rounded-[18px] overflow-hidden divide-y divide-white/5 max-h-72 overflow-y-auto">
          {results.map((p) => (
            <button
              key={p.id}
              onClick={() => handlePick(p)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-purple-500/10 active:bg-purple-500/15 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate">{p.name}</div>
                <div className={`text-[10px] ${p.quantity <= 0 ? 'text-amber-500' : 'opacity-40'}`}>
                  ост.: {formatQty(p.quantity)} {p.unit}
                </div>
              </div>
              <span className={`text-sm font-bold shrink-0 ${
                p.salePrice > 0 ? 'text-green-500' : 'text-amber-500 text-[11px]'
              }`}>
                {p.salePrice > 0 ? formatCurrency(p.salePrice) : 'цена не указана'}
              </span>
            </button>
          ))}
        </div>
      )}

      {showEmpty && (
        <div className="glass-card rounded-[18px] p-4 text-center animate-fade-in-scale">
          {outOfStockHit ? (
            <>
              <p className="text-xs opacity-60">
                «{outOfStockHit.name}» есть в справочнике, но остаток — 0
              </p>
              <p className="text-[10px] opacity-40 mt-1">
                Пополните остаток в разделе «Товары» или создайте новую позицию
              </p>
            </>
          ) : (
            <p className="text-xs opacity-50">Товар не найден</p>
          )}
          <button
            onClick={() => onCreateRequest(query.trim())}
            className="mt-3 w-full py-3 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white text-xs hover:shadow-lg hover:shadow-purple-500/20 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
          >
            <PackagePlus className="w-4 h-4" /> Добавить товар
          </button>
        </div>
      )}
    </div>
  );
}
