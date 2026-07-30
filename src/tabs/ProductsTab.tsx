import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive, ArchiveRestore, Boxes, Check, FileSpreadsheet, Package, Pencil,
  Plus, Search, Trash2, TriangleAlert, X,
} from 'lucide-react';

import { idb, type Product } from '../db/schema';
import * as productsRepo from '../db/repo/products';
import { useDebounce } from '../hooks/useDebounce';
import {
  ProductForm, emptyProductForm, isValid, productToForm, toProductInput,
  type ProductFormValue,
} from '../components/ProductForm';
import { SectionExport } from '../components/SectionExport';
import { showError, showToast } from '../components/Toast';
import { notify } from '../lib/notify';
import { formatCurrency, formatQty } from '../lib/format';
import { FIELD_LABELS, downloadImportTemplate, parseProductsFile } from '../lib/excel';

type ImportState =
  | { phase: 'idle' }
  | { phase: 'parsing' }
  | { phase: 'preview'; plan: productsRepo.ImportPlan; mapping: Record<string, string>; fileName: string }
  | { phase: 'applying' };

export function ProductsTab() {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 200);
  const [showArchived, setShowArchived] = useState(false);

  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<ProductFormValue>(emptyProductForm());
  const [saving, setSaving] = useState(false);

  const [importState, setImportState] = useState<ImportState>({ phase: 'idle' });
  const fileRef = useRef<HTMLInputElement>(null);

  const all = useLiveQuery(() => idb.products.toArray(), [], []);

  const list = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const flag = showArchived ? 1 : 0;
    return all
      .filter((p) => p.archived === flag && (!q || p.nameLower.includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [all, debouncedQuery, showArchived]);

  const stats = useMemo(() => {
    const active = all.filter((p) => p.archived === 0);
    return {
      total: active.length,
      outOfStock: active.filter((p) => p.quantity <= 0).length,
      stockValue: active.reduce((s, p) => s + p.quantity * p.purchasePrice, 0),
    };
  }, [all]);

  // ===== SAQLASH =====
  const openCreate = () => { setForm(emptyProductForm()); setCreating(true); setEditing(null); };
  const openEdit = (p: Product) => { setForm(productToForm(p)); setEditing(p); setCreating(false); };
  const closeForm = () => { setCreating(false); setEditing(null); };

  const handleSave = async () => {
    if (!isValid(form)) {
      showToast('Укажите название товара', 'error');
      return;
    }
    setSaving(true);
    try {
      const input = toProductInput(form);
      if (editing) {
        await productsRepo.updateProduct(editing.id, input);
        showToast('Товар обновлён');
        await notify('productUpdated', '✏️ Товар изменён', input.name);
      } else {
        // Bir xil nomli mahsulot bo'lsa ogohlantiramiz — ombor ikkiga bo'linib
        // ketmasligi kerak.
        const existing = await productsRepo.findByName(input.name);
        if (existing) {
          showToast('Товар с таким названием уже есть', 'error');
          setSaving(false);
          return;
        }
        await productsRepo.createProduct(input);
        showToast('Товар сохранён');
        await notify('productSaved', '📦 Товар сохранён', input.name);
      }
      closeForm();
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (p: Product) => {
    try {
      if (p.archived === 1) {
        await productsRepo.restoreProduct(p.id);
        showToast('Товар возвращён');
      } else {
        await productsRepo.archiveProduct(p.id);
        showToast('Товар в архиве');
      }
    } catch (e) {
      showError(e);
    }
  };

  // ===== IMPORT =====
  const handleFile = async (file: File) => {
    setImportState({ phase: 'parsing' });
    try {
      const parsed = await parseProductsFile(file);
      if (parsed.headerMissing) {
        showToast('Не найдена строка заголовков — проверьте файл', 'error');
        setImportState({ phase: 'idle' });
        return;
      }
      if (parsed.rows.length === 0) {
        showToast('В файле нет строк с товарами', 'error');
        setImportState({ phase: 'idle' });
        return;
      }
      const plan = await productsRepo.planImport(parsed.rows);
      setImportState({
        phase: 'preview',
        plan,
        mapping: parsed.mapping as Record<string, string>,
        fileName: file.name,
      });
    } catch (e) {
      showError(e);
      setImportState({ phase: 'idle' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const applyImport = async () => {
    if (importState.phase !== 'preview') return;
    const { plan } = importState;
    setImportState({ phase: 'applying' });
    try {
      const res = await productsRepo.applyImport(plan);
      showToast(`Добавлено ${res.created}, обновлено ${res.updated}`);
      await notify('productSaved', '📦 Импорт', `${res.created + res.updated} товаров`);
      setImportState({ phase: 'idle' });
    } catch (e) {
      showError(e);
      setImportState({ phase: 'idle' });
    }
  };

  const buildSheets = async () => {
    const rows = await idb.products.toArray();
    return [{
      name: 'Товары',
      rows: rows.map((p) => ({
        'Наименование': p.name,
        'Цена закупки': p.purchasePrice,
        'Цена продажи': p.salePrice,
        'Единица измерения': p.unit,
        'Количество': p.quantity,
        'В архиве': p.archived === 1 ? 'да' : 'нет',
      })),
    }];
  };

  const formOpen = creating || editing !== null;

  return (
    <div className="pb-4 space-y-4">
      <div className="flex items-center justify-between animate-fade-in-down">
        <div className="flex items-center gap-3">
          <div className="glass-circle w-11 h-11 flex items-center justify-center animate-float">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Товары</h1>
            <p className="text-xs opacity-50">Склад и цены</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowArchived(!showArchived)}
            title={showArchived ? 'Показать активные' : 'Показать архив'}
            className={`glass-circle w-11 h-11 flex items-center justify-center hover:scale-110 active:scale-95 transition-all ${
              showArchived ? 'text-purple-400' : ''
            }`}
          >
            <Archive className="w-5 h-5" />
          </button>
          <button
            onClick={openCreate}
            className="glass-circle w-11 h-11 flex items-center justify-center hover:scale-110 active:scale-95 transition-all"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Statistika */}
      <div className="glass-card rounded-[24px] p-5">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <div className="text-[10px] opacity-40 mb-1.5">Позиций</div>
            <div className="text-lg font-bold">{stats.total}</div>
          </div>
          <div>
            <div className="text-[10px] opacity-40 mb-1.5">Нет в наличии</div>
            <div className={`text-lg font-bold ${stats.outOfStock > 0 ? 'text-amber-500' : ''}`}>
              {stats.outOfStock}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[10px] opacity-40 mb-1.5">Склад по закупке</div>
            <div className="text-lg font-bold text-green-500 truncate">
              {formatCurrency(stats.stockValue)}
            </div>
          </div>
        </div>
      </div>

      {/* Import / eksport */}
      <div className="glass-card rounded-[20px] p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold opacity-60">
          <FileSpreadsheet className="w-3.5 h-3.5" /> Массовый импорт из Excel
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => fileRef.current?.click()}
            disabled={importState.phase !== 'idle'}
            className="py-3 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white text-xs hover:shadow-lg hover:shadow-purple-500/20 transition-all active:scale-[0.98] disabled:opacity-40"
          >
            {importState.phase === 'parsing' ? 'Читаем файл…' : 'Выбрать файл'}
          </button>
          <button
            onClick={() => downloadImportTemplate().catch(showError)}
            className="py-3 glass-pill rounded-2xl font-semibold text-xs hover:scale-[1.02] active:scale-95 transition-all"
          >
            Скачать шаблон
          </button>
        </div>
        <input
          ref={fileRef} type="file" className="hidden"
          accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
          }}
        />
        <SectionExport fileBase="tovary" buildSheets={buildSheets} />
      </div>

      {/* Qidiruv */}
      <div className="flex items-center gap-2.5 glass-input rounded-2xl px-4 py-3">
        <Search className="w-4 h-4 opacity-30 shrink-0" />
        <input
          type="text" placeholder="Поиск по названию…" value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:opacity-40"
        />
        {query && (
          <button onClick={() => setQuery('')} className="shrink-0">
            <X className="w-4 h-4 opacity-40" />
          </button>
        )}
      </div>

      {showArchived && (
        <div className="glass-pill rounded-2xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2 text-purple-400">
          <Archive className="w-3.5 h-3.5" /> Показан архив
        </div>
      )}

      {/* Ro'yxat */}
      <div className="space-y-2 stagger-children">
        {list.length === 0 ? (
          <div className="glass-card rounded-[24px] p-10 text-center animate-fade-in-scale">
            <Boxes className="w-10 h-10 mx-auto mb-3 opacity-30 animate-float" />
            <p className="text-sm font-semibold">
              {debouncedQuery ? 'Ничего не найдено' : showArchived ? 'Архив пуст' : 'Товаров нет'}
            </p>
            {!debouncedQuery && !showArchived && (
              <button
                onClick={openCreate}
                className="mt-3 glass-pill px-4 py-2 rounded-full text-xs font-semibold hover:scale-105 active:scale-95 transition-all"
              >
                Добавить первый товар
              </button>
            )}
          </div>
        ) : (
          list.map((p) => {
            const margin = p.purchasePrice > 0
              ? ((p.salePrice - p.purchasePrice) / p.purchasePrice) * 100
              : null;
            return (
              <div key={p.id} className="glass-card rounded-[18px] p-4 hover:scale-[1.02] transition-all duration-300">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm truncate">{p.name}</div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <span className={`text-xs font-bold ${
                        p.salePrice > 0 ? 'text-green-500' : 'text-amber-500'
                      }`}>
                        {p.salePrice > 0 ? formatCurrency(p.salePrice) : 'цена не указана'}
                      </span>
                      {p.purchasePrice > 0 && (
                        <span className="text-[10px] opacity-40">
                          закуп {formatCurrency(p.purchasePrice)}
                        </span>
                      )}
                      {margin !== null && (
                        <span className={`text-[10px] font-semibold ${
                          margin > 0 ? 'text-purple-400' : 'text-red-400'
                        }`}>
                          {margin > 0 ? '+' : ''}{margin.toFixed(0)}%
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => openEdit(p)}
                      className="p-1.5 rounded-xl hover:bg-purple-500/10 transition-all"
                    >
                      <Pencil className="w-4 h-4 opacity-30 hover:opacity-100" />
                    </button>
                    <button
                      onClick={() => handleArchive(p)}
                      title={p.archived === 1 ? 'Вернуть' : 'В архив'}
                      className="p-1.5 rounded-xl hover:bg-purple-500/10 transition-all"
                    >
                      {p.archived === 1
                        ? <ArchiveRestore className="w-4 h-4 opacity-40 hover:opacity-100" />
                        : <Archive className="w-4 h-4 opacity-30 hover:opacity-100" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between mt-2.5 pt-2.5 border-t border-white/5">
                  <span className="text-[10px] opacity-40">Остаток</span>
                  <span className={`text-xs font-bold ${
                    p.quantity <= 0 ? 'text-amber-500' : 'text-white/80'
                  }`}>
                    {p.quantity <= 0 ? 'нет в наличии' : `${formatQty(p.quantity)} ${p.unit}`}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ===== FORMA ===== */}
      {formOpen && createPortal(
        <div
          className="fixed inset-0 z-[80] overflow-y-auto animate-fade-in-scale"
          onClick={closeForm}
          style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}
        >
          <div className="min-h-full flex items-end sm:items-center justify-center">
            <div
              className="glass-card-strong w-full max-w-lg mx-0 sm:mx-4 my-0 sm:my-4 rounded-t-[28px] sm:rounded-[28px] p-6 animate-slide-in-right box-border"
              style={{ paddingBottom: 'calc(24px + var(--sab, 0px))' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center mb-5">
                <h2 className="text-lg font-bold">
                  {editing ? 'Изменить товар' : 'Новый товар'}
                </h2>
                <button
                  onClick={closeForm}
                  className="w-9 h-9 glass-pill rounded-xl flex items-center justify-center hover:scale-110 transition-all"
                >
                  <X className="w-5 h-5 opacity-50" />
                </button>
              </div>

              <ProductForm value={form} onChange={setForm} onSubmit={handleSave} autoFocus />

              <div className="flex gap-2 mt-5">
                {editing && (
                  <button
                    onClick={async () => {
                      if (!confirm(`Удалить «${editing.name}»? Товар исчезнет из склада, но старые накладные сохранятся.`)) return;
                      await productsRepo.archiveProduct(editing.id);
                      closeForm();
                      showToast('Товар в архиве');
                    }}
                    className="px-4 py-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 active:scale-95 transition-all"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  onClick={handleSave}
                  disabled={saving || !isValid(form)}
                  className="flex-1 py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" /> {saving ? 'Сохраняем…' : 'Сохранить'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* ===== IMPORT OLDINDAN KO'RISH ===== */}
      {(importState.phase === 'preview' || importState.phase === 'applying') && createPortal(
        <div
          className="fixed inset-0 z-[80] overflow-y-auto animate-fade-in-scale"
          style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(10px)' }}
        >
          <div className="min-h-full flex items-end sm:items-center justify-center">
            <div
              className="glass-card-strong w-full max-w-lg mx-0 sm:mx-4 my-0 sm:my-4 rounded-t-[28px] sm:rounded-[28px] p-6 animate-slide-in-right box-border"
              style={{ paddingBottom: 'calc(24px + var(--sab, 0px))' }}
            >
              <h2 className="text-lg font-bold mb-1">Проверьте импорт</h2>
              {importState.phase === 'preview' && (
                <p className="text-xs opacity-40 mb-4 truncate">{importState.fileName}</p>
              )}

              {importState.phase === 'preview' && (
                <>
                  <div className="grid grid-cols-3 gap-2 mb-4">
                    <div className="glass-inner rounded-2xl p-3 text-center">
                      <div className="text-xl font-bold text-green-500">{importState.plan.created.length}</div>
                      <div className="text-[10px] opacity-40 mt-0.5">новых</div>
                    </div>
                    <div className="glass-inner rounded-2xl p-3 text-center">
                      <div className="text-xl font-bold text-purple-400">{importState.plan.updated.length}</div>
                      <div className="text-[10px] opacity-40 mt-0.5">обновятся</div>
                    </div>
                    <div className="glass-inner rounded-2xl p-3 text-center">
                      <div className={`text-xl font-bold ${
                        importState.plan.invalid.length > 0 ? 'text-amber-500' : 'opacity-30'
                      }`}>
                        {importState.plan.invalid.length}
                      </div>
                      <div className="text-[10px] opacity-40 mt-0.5">пропустим</div>
                    </div>
                  </div>

                  {/* Qaysi ustunlar tanildi */}
                  <div className="glass-inner rounded-2xl p-3 mb-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider opacity-50 mb-2">
                      Распознанные столбцы
                    </div>
                    <div className="space-y-1">
                      {Object.entries(importState.mapping).map(([field, label]) => (
                        <div key={field} className="flex justify-between text-[11px] gap-2">
                          <span className="opacity-50 shrink-0">{FIELD_LABELS[field] ?? field}</span>
                          <span className="font-medium truncate">«{label}»</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {importState.plan.invalid.length > 0 && (
                    <div className="glass-inner rounded-2xl p-3 mb-3 border border-amber-500/20">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-500 mb-2">
                        <TriangleAlert className="w-3 h-3" /> Пропущенные строки
                      </div>
                      <div className="space-y-1 max-h-28 overflow-y-auto">
                        {importState.plan.invalid.slice(0, 12).map((x, i) => (
                          <div key={i} className="flex justify-between text-[11px] gap-2">
                            <span className="truncate">{x.row.name || '(без названия)'}</span>
                            <span className="opacity-50 shrink-0">{x.reason}</span>
                          </div>
                        ))}
                        {importState.plan.invalid.length > 12 && (
                          <div className="text-[10px] opacity-40 pt-1">
                            …и ещё {importState.plan.invalid.length - 12}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {importState.plan.updated.length > 0 && (
                    <p className="text-[10px] opacity-50 leading-relaxed mb-4 px-1">
                      Товары с совпадающим названием будут перезаписаны: цены и остаток
                      возьмутся из файла.
                    </p>
                  )}
                </>
              )}

              <div className="flex gap-2">
                <button
                  onClick={() => setImportState({ phase: 'idle' })}
                  disabled={importState.phase === 'applying'}
                  className="flex-1 py-4 glass-pill rounded-2xl font-semibold text-sm hover:scale-[1.02] transition-all disabled:opacity-40"
                >
                  Отмена
                </button>
                <button
                  onClick={applyImport}
                  disabled={importState.phase === 'applying'}
                  className="flex-1 py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white text-sm hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40"
                >
                  {importState.phase === 'applying' ? 'Импортируем…' : 'Импортировать'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
