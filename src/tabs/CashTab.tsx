import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ClipboardList, Copy, FileDown, Image as ImageIcon, Minus, PackageCheck, Plus,
  Send, Share2, Store, Trash2, TriangleAlert, User, X,
} from 'lucide-react';

import {
  idb, type Invoice, type InvoiceItem, type PaymentType, type Product,
} from '../db/schema';
import * as invoicesRepo from '../db/repo/invoices';
import { SENDER, fmtInvoiceNo } from '../config';
import { ProductPicker } from '../components/ProductPicker';
import { QuickProductDialog } from '../components/QuickProductDialog';
import { InvoiceActionsSheet } from '../components/InvoiceActionsSheet';
import {
  IssueGoodsSheet, PAYMENT_BG, PAYMENT_BORDER, PAYMENT_COLOR, PAYMENT_LABEL,
  PAYMENT_STAMP,
} from '../components/IssueGoodsSheet';
import { NumberField } from '../components/NumberField';
import { SectionExport } from '../components/SectionExport';
import { showError, showToast } from '../components/Toast';
import { useLongPress } from '../hooks/useLongPress';
import { notify } from '../lib/notify';
import { formatCurrency, formatDate, formatDateLong, formatQty } from '../lib/format';
import {
  generatePdf, invoiceText, toReceiptData, whatsappLink, type ReceiptData,
} from '../lib/receipt';

/** Savat qatori — nakladnoy pozitsiyasi + ombordagi qoldiq (chegara uchun). */
interface CartLine extends InvoiceItem {
  stock: number;
}

export function CashTab() {
  const [items, setItems] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState('');
  const [issueOpen, setIssueOpen] = useState(false);

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickName, setQuickName] = useState('');

  const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null);
  const [sheetInvoice, setSheetInvoice] = useState<Invoice | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfName, setPdfName] = useState('nakladnaya.pdf');
  const [receiptImg, setReceiptImg] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const invoices = useLiveQuery(
    () => idb.invoices.where('kind').equals('sale').toArray(),
    [], [],
  );

  const sorted = useMemo(
    () => [...invoices].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [invoices],
  );

  const nextNumber = useMemo(
    () => (invoices.length === 0 ? 1 : Math.max(...invoices.map((i) => i.number)) + 1),
    [invoices],
  );

  const total = items.reduce((s, i) => s + i.qty * i.price, 0);
  const today = () => new Date().toISOString().split('T')[0];

  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);

  // ===== SAVAT =====

  const addProduct = (p: Product) => {
    setItems((prev) => {
      const idx = prev.findIndex((l) => l.productId === p.id);
      if (idx !== -1) {
        const line = prev[idx];
        if (line.qty + 1 > line.stock) {
          showToast(`На складе только ${formatQty(line.stock)} ${line.unit}`, 'error');
          return prev;
        }
        const next = [...prev];
        next[idx] = { ...line, qty: line.qty + 1 };
        return next;
      }
      return [...prev, {
        productId: p.id,
        name: p.name,
        unit: p.unit,
        qty: 1,
        price: p.salePrice,
        // Tannarx snapshot — katalogdagi narx keyin o'zgarsa ham sof foyda
        // hisobi shu nakladnoy uchun to'g'ri qoladi.
        purchasePrice: p.purchasePrice,
        stock: p.quantity,
      }];
    });
    showToast(`${p.name} — добавлен`);
  };

  const setQty = (index: number, qty: number) => {
    setItems((prev) => {
      const line = prev[index];
      if (!line) return prev;
      if (qty <= 0) return prev.filter((_, i) => i !== index);
      if (line.productId && qty > line.stock) {
        showToast(`На складе только ${formatQty(line.stock)} ${line.unit}`, 'error');
        return prev.map((l, i) => (i === index ? { ...l, qty: line.stock } : l));
      }
      return prev.map((l, i) => (i === index ? { ...l, qty } : l));
    });
  };

  /** Savatdagi narxni o'zgartirish — narxsiz tovarlar uchun kerak. */
  const setPrice = (index: number, price: number) => {
    setItems((prev) => prev.map((l, i) => (i === index ? { ...l, price } : l)));
  };

  const clearAll = () => { setItems([]); setCustomer(''); };

  const finalizeSale = async (paymentType: PaymentType): Promise<Invoice | null> => {
    if (items.length === 0) return null;
    try {
      const { invoice, completedGoals } = await invoicesRepo.createSale({
        customer,
        items: items.map(({ stock: _stock, ...line }) => line),
        paymentType,
        date: today(),
      });

      clearAll();
      setIssueOpen(false);

      const done: Record<PaymentType, string> = {
        cash: `Чек ${fmtInvoiceNo(invoice.number)} · доход записан`,
        transfer: `Чек ${fmtInvoiceNo(invoice.number)} · перевод записан`,
        credit: `${fmtInvoiceNo(invoice.number)} · записан в долг`,
        consignment: `${fmtInvoiceNo(invoice.number)} · передан на реализацию`,
      };
      showToast(done[paymentType]);
      await notify('sale', '🧾 Продажа', `${fmtInvoiceNo(invoice.number)} — ${formatCurrency(invoice.total)}`);
      await notify('invoice', '📄 Накладная', `${fmtInvoiceNo(invoice.number)} создана`);
      for (const g of completedGoals) await notify('goal', `🎯 ${g.name}`, 'Цель достигнута!');

      return invoice;
    } catch (e) {
      showError(e);
      return null;
    }
  };

  // ===== PDF / ULASHISH =====

  /**
   * PDF va ulashish faqat rasmiylashtirilgan nakladnoy bo'yicha ishlaydi.
   * Ilgari savat jimgina yakunlanardi — endi «Выдать товар» yagona va aniq
   * harakat, chunki uning turi (naqd / realizatsiya / qarz) muhim.
   */
  const resolveData = (inv?: Invoice): ReceiptData | null => {
    if (inv) return toReceiptData(inv);
    return sorted[0] ? toReceiptData(sorted[0]) : null;
  };

  const downloadPdf = async (inv?: Invoice) => {
    if (generating) return;
    setGenerating(true);
    try {
      const data = resolveData(inv);
      if (!data) { showToast('Сначала выдайте товар', 'error'); return; }

      const pdf = await generatePdf(data);
      setReceiptImg(pdf.imageUrl);
      const url = URL.createObjectURL(pdf.blob);
      setPdfUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
      setPdfName(pdf.filename);

      const a = document.createElement('a');
      a.href = url;
      a.download = pdf.filename;
      a.click();

      showToast('PDF готов');
    } catch (e) {
      showError(e);
    } finally {
      setGenerating(false);
    }
  };

  const sharePdf = async (inv?: Invoice) => {
    if (generating) return;
    setGenerating(true);
    try {
      const data = resolveData(inv);
      if (!data) { showToast('Сначала выдайте товар', 'error'); return; }

      const pdf = await generatePdf(data);
      setReceiptImg(pdf.imageUrl);

      const file = new File([pdf.blob], pdf.filename, { type: 'application/pdf' });
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };

      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: `Накладная №${data.number}` });
        showToast('Накладная отправлена');
      } else {
        try { await navigator.clipboard.writeText(invoiceText(data)); } catch { /* ruxsat yo'q */ }
        showToast('Текст скопирован — вставьте в чат');
      }
    } catch (e) {
      showError(e);
    } finally {
      setGenerating(false);
    }
  };

  const copyText = async (data: ReceiptData) => {
    try {
      await navigator.clipboard.writeText(invoiceText(data));
      showToast('Текст накладной скопирован');
    } catch {
      showToast('Не удалось скопировать', 'error');
    }
  };

  const openWhatsapp = (data: ReceiptData) => {
    window.open(whatsappLink(data), '_blank', 'noopener,noreferrer');
  };

  const openInvoice = async (inv: Invoice) => {
    setViewInvoice(inv);
    setReceiptImg(null);
    try {
      const pdf = await generatePdf(toReceiptData(inv));
      setReceiptImg(pdf.imageUrl);
      const url = URL.createObjectURL(pdf.blob);
      setPdfUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
      setPdfName(pdf.filename);
    } catch {
      /* oldindan ko'rish ixtiyoriy */
    }
  };

  const removeInvoice = async (inv: Invoice) => {
    if (!confirm(`Удалить накладную ${fmtInvoiceNo(inv.number)}? Доход и долг по ней будут отменены, товар вернётся на склад.`)) return;
    try {
      await invoicesRepo.deleteInvoice(inv.id);
      setViewInvoice(null);
      showToast('Накладная удалена', 'error');
    } catch (e) {
      showError(e);
    }
  };

  /** Narxi qo'yilmagan qator bo'lsa chek pробilmaydi. */
  const missingPrice = items.some((i) => i.price <= 0);

  const buildSheets = async () => {
    const rows = await idb.invoices.where('kind').equals('sale').toArray();
    return [{
      name: 'Накладные',
      rows: rows.map((i) => ({
        'Номер': i.number,
        'Покупатель': i.customer,
        'Позиций': i.items.length,
        'Операция': PAYMENT_LABEL[i.paymentType],
        'Сумма': i.total,
        'Дата': formatDate(i.date),
      })),
    }];
  };

  return (
    <div className="pb-4 space-y-4">
      <div className="flex items-center justify-between animate-fade-in-down">
        <div className="flex items-center gap-3">
          <div className="glass-circle w-11 h-11 flex items-center justify-center animate-float">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Касса</h1>
            <p className="text-xs opacity-50">{SENDER} · {fmtInvoiceNo(nextNumber)}</p>
          </div>
        </div>
        {items.length > 0 && (
          <button
            onClick={clearAll}
            className="glass-pill px-3 py-2 rounded-full text-xs font-semibold opacity-60 hover:opacity-100 transition-all"
          >
            Очистить
          </button>
        )}
      </div>

      {/* Qidiruv — Lime uslubi */}
      <ProductPicker
        onPick={addProduct}
        onCreateRequest={(name) => { setQuickName(name); setQuickOpen(true); }}
      />

      {/* Savat */}
      {items.length > 0 && (
        <div className="glass-card rounded-[20px] p-4 stagger-children">
          <div className="space-y-2.5">
            {items.map((i, idx) => (
              <div key={`${i.productId ?? 'x'}-${idx}`} className="border-b border-white/5 last:border-0 pb-2.5 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{i.name}</div>
                    <div className={`text-[10px] ${i.price > 0 ? 'opacity-40' : 'text-amber-500'}`}>
                      {i.price > 0 ? `${formatCurrency(i.price)} / ${i.unit}` : 'укажите цену'}
                      {i.productId && ` · ост. ${formatQty(i.stock)}`}
                    </div>
                  </div>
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

                {/* Miqdorni o'zgartirish */}
                <div className="flex items-center gap-2 mt-2">
                  <button
                    onClick={() => setQty(idx, i.qty - 1)}
                    className="glass-pill w-8 h-8 rounded-xl flex items-center justify-center active:scale-90 transition-all"
                  >
                    <Minus className="w-3.5 h-3.5 opacity-60" />
                  </button>
                  <NumberField
                    value={i.qty}
                    min={0.001}
                    ariaLabel="Количество"
                    onCommit={(v) => setQty(idx, v)}
                    className="w-16 glass-input rounded-xl py-1.5 px-2 text-center text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500/40"
                  />
                  <button
                    onClick={() => setQty(idx, i.qty + 1)}
                    className="glass-pill w-8 h-8 rounded-xl flex items-center justify-center active:scale-90 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5 opacity-60" />
                  </button>
                  <span className="text-[10px] opacity-40 shrink-0">{i.unit}</span>

                  <span className="text-[10px] opacity-40 shrink-0 ml-1">×</span>
                  {/* Narx katalogda bo'lmasligi mumkin — shu yerda kiritiladi */}
                  <NumberField
                    value={i.price}
                    placeholder="цена"
                    ariaLabel="Цена"
                    onCommit={(v) => setPrice(idx, v)}
                    className={`flex-1 min-w-0 glass-input rounded-xl py-1.5 px-2 text-center text-sm font-bold outline-none focus:ring-2 placeholder:opacity-40 placeholder:font-normal ${
                      i.price > 0 ? 'focus:ring-purple-500/40' : 'ring-1 ring-amber-500/40 focus:ring-amber-500/40'
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-between items-center mt-3 pt-3 border-t border-white/10">
            <span className="text-sm opacity-60">ИТОГО</span>
            <span className="text-xl sm:text-2xl font-bold text-green-500 break-words">
              {formatCurrency(total)}
            </span>
          </div>
        </div>
      )}

      {/* Xaridor */}
      {items.length > 0 && (
        <div className="glass-card rounded-[20px] p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold opacity-60">
            <User className="w-3.5 h-3.5" /> Покупатель
          </div>
          <input
            type="text" value={customer} onChange={(e) => setCustomer(e.target.value)}
            placeholder="Имя покупателя"
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <div className="flex items-start gap-2 text-[10px] opacity-40 leading-relaxed">
            <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              Для реализации и долга имя обязательно — на него записывается
              задолженность.
            </span>
          </div>
        </div>
      )}

      {/* Klient talabi: tur nakladnoy tayyor bo'lgach tanlanadi */}
      {items.length > 0 && (
        <>
          <button
            onClick={() => setIssueOpen(true)}
            disabled={missingPrice}
            className="action-btn-3d action-btn-income w-full !py-4 !text-base disabled:opacity-40"
          >
            <PackageCheck className="w-5 h-5" />
            <span>Выдать товар · {formatCurrency(total)}</span>
          </button>
          {missingPrice && (
            <p className="text-[11px] text-amber-500 text-center -mt-2">
              Укажите цену у выделенных позиций
            </p>
          )}
        </>
      )}

      {(items.length > 0 || sorted.length > 0) && (
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => downloadPdf()} disabled={generating}
            className="py-3.5 rounded-2xl font-bold text-sm text-white bg-gradient-to-r from-green-500 to-emerald-500 hover:shadow-lg hover:shadow-green-500/20 transition-all active:scale-[0.97] disabled:opacity-30 flex items-center justify-center gap-2"
          >
            <FileDown className="w-4 h-4" /> PDF
          </button>
          <button
            onClick={() => sharePdf()} disabled={generating}
            className="py-3.5 rounded-2xl font-bold text-sm text-white bg-gradient-to-r from-purple-500 to-violet-500 hover:shadow-lg hover:shadow-purple-500/20 transition-all active:scale-[0.97] disabled:opacity-30 flex items-center justify-center gap-2"
          >
            <Share2 className="w-4 h-4" /> Отправить
          </button>
        </div>
      )}

      {generating && (
        <div className="text-center text-xs opacity-50 animate-pulse">Формируем накладную...</div>
      )}

      {/* ===== ARXIV ===== */}
      <div className="glass-card rounded-[20px] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <ClipboardList className="w-4 h-4 opacity-60" /> Архив накладных
          </h3>
          <span className="glass-pill px-2.5 py-1 rounded-full text-[10px] font-bold">{sorted.length}</span>
        </div>

        <SectionExport fileBase="nakladnye" buildSheets={buildSheets} />

        {sorted.length === 0 ? (
          <div className="text-center py-6 opacity-40">
            <ReceiptIcon />
            <p className="text-xs mt-2">Пока нет накладных</p>
          </div>
        ) : (
          <>
            <p className="text-[10px] opacity-30 text-center">
              Нажмите и удерживайте накладную для меню
            </p>
            <div className="space-y-2.5 stagger-children">
              {sorted.map((inv) => (
                <InvoiceCard
                  key={inv.id}
                  invoice={inv}
                  onOpen={() => openInvoice(inv)}
                  onLongPress={() => setSheetInvoice(inv)}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* ===== TUR TANLASH (klient talabi) ===== */}
      <IssueGoodsSheet
        open={issueOpen}
        total={total}
        hasCustomer={customer.trim().length > 0}
        onClose={() => setIssueOpen(false)}
        onPick={(type) => void finalizeSale(type)}
      />

      {/* ===== TEZ MAHSULOT ===== */}
      <QuickProductDialog
        open={quickOpen}
        prefillName={quickName}
        onClose={() => setQuickOpen(false)}
        onCreated={addProduct}
      />

      {/* ===== UZOQ BOSISH MENYUSI (TZ §5) ===== */}
      <InvoiceActionsSheet
        invoice={sheetInvoice}
        onClose={() => setSheetInvoice(null)}
        actions={{
          onOpen: () => sheetInvoice && openInvoice(sheetInvoice),
          onPdf: () => sheetInvoice && downloadPdf(sheetInvoice),
          onShare: () => sheetInvoice && sharePdf(sheetInvoice),
          onWhatsapp: () => sheetInvoice && openWhatsapp(toReceiptData(sheetInvoice)),
          onCopy: () => sheetInvoice && copyText(toReceiptData(sheetInvoice)),
          onDelete: () => sheetInvoice && removeInvoice(sheetInvoice),
        }}
      />

      {/* ===== NAKLADNOY MODALI ===== */}
      {viewInvoice && createPortal(
        <div
          className="fixed inset-0 z-[80] overflow-y-auto animate-fade-in-scale"
          onClick={() => setViewInvoice(null)}
          style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(10px)' }}
        >
          <div className="min-h-full flex items-end sm:items-center justify-center">
            <div
              className="glass-card-strong w-full max-w-md mx-0 sm:mx-3 my-0 sm:my-4 rounded-t-[26px] sm:rounded-[26px] p-4 sm:p-6 animate-slide-in-right relative"
              style={{ paddingBottom: 'calc(20px + var(--sab, 0px))' }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setViewInvoice(null)}
                className="absolute top-4 right-4 glass-circle w-9 h-9 flex items-center justify-center hover:scale-110 active:scale-95 transition-all z-10"
              >
                <X className="w-4 h-4 opacity-60" />
              </button>

              <div className="text-center pb-4 border-b-2 border-dashed border-white/15 mb-4 relative">
                <div className="inline-flex items-center gap-2 glass-pill px-3 py-1 rounded-full text-[10px] font-bold tracking-wider mb-2">
                  <Store className="w-3 h-3" /> {SENDER.toUpperCase()} · КАССА
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight break-words">
                  НАКЛАДНАЯ № {fmtInvoiceNo(viewInvoice.number)}
                </h2>
                <p className="text-[11px] sm:text-xs opacity-50 mt-1">
                  от {formatDateLong(viewInvoice.date)}
                </p>
                <div className={`absolute right-0 top-10 sm:top-8 rotate-12 border-2 rounded-md px-1.5 sm:px-2 py-0.5 text-[8px] sm:text-[10px] font-black tracking-widest opacity-80 ${PAYMENT_BORDER[viewInvoice.paymentType]}`}>
                  {PAYMENT_STAMP[viewInvoice.paymentType]}
                </div>
              </div>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-purple-500/15 text-purple-500 flex items-center justify-center font-bold shrink-0">
                  {viewInvoice.customer.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] opacity-40 uppercase tracking-wide">Покупатель</div>
                  <div className="text-sm font-bold truncate">{viewInvoice.customer}</div>
                </div>
              </div>

              <div className="space-y-2 mb-4">
                {viewInvoice.items.map((i, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 py-2 border-b border-white/5 last:border-0 animate-fade-in-up"
                    style={{ animationDelay: `${idx * 0.05}s` }}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{i.name}</div>
                      <div className="text-[10px] opacity-40">
                        {formatQty(i.qty)} {i.unit} × {formatCurrency(i.price)}
                      </div>
                    </div>
                    <span className="text-sm font-bold shrink-0">{formatCurrency(i.qty * i.price)}</span>
                  </div>
                ))}
              </div>

              <div className="glass-inner rounded-2xl p-3.5 sm:p-4 flex items-center justify-between mb-4 sm:mb-5">
                <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider opacity-60">Итого</span>
                <span className="text-xl sm:text-2xl font-extrabold text-green-500 break-words">
                  {formatCurrency(viewInvoice.total)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                <button
                  onClick={() => downloadPdf(viewInvoice)} disabled={generating}
                  className="py-2.5 sm:py-3 px-1 rounded-2xl text-[11px] sm:text-xs font-bold text-white bg-gradient-to-r from-green-500 to-emerald-500 active:scale-95 transition-all flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <FileDown className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">Создать PDF</span>
                </button>
                <button
                  onClick={() => sharePdf(viewInvoice)} disabled={generating}
                  className="py-2.5 sm:py-3 px-1 rounded-2xl text-[11px] sm:text-xs font-bold text-white bg-gradient-to-r from-purple-500 to-violet-500 active:scale-95 transition-all flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">Отправить</span>
                </button>
              </div>

              {generating && (
                <div className="text-center text-[10px] opacity-50 mt-2 animate-pulse">PDF формируется...</div>
              )}

              {receiptImg && (
                <div className="mt-4 animate-fade-in-up">
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-50 mb-2 flex items-center gap-1.5">
                    <ImageIcon className="w-3 h-3" /> Чек · нажмите и удерживайте для сохранения
                  </div>
                  <img
                    src={receiptImg} alt={`Накладная №${viewInvoice.number}`}
                    className="w-full rounded-2xl border border-white/10 shadow-lg select-none"
                    draggable={false}
                  />
                  <div className="grid grid-cols-2 gap-1.5 mt-2">
                    <a
                      href={receiptImg} download={`nakladnaya_${viewInvoice.number}.png`}
                      className="py-3 rounded-2xl font-bold text-xs text-white bg-gradient-to-r from-green-500 to-emerald-500 hover:shadow-lg hover:shadow-green-500/20 active:scale-[0.97] transition-all flex items-center justify-center gap-1.5"
                    >
                      <ImageIcon className="w-4 h-4" /> Сохранить
                    </a>
                    {pdfUrl ? (
                      <a
                        href={pdfUrl} download={pdfName}
                        className="py-3 rounded-2xl font-bold text-xs text-white bg-gradient-to-r from-purple-500 to-violet-500 hover:shadow-lg hover:shadow-purple-500/20 active:scale-[0.97] transition-all flex items-center justify-center gap-1.5"
                      >
                        <FileDown className="w-4 h-4" /> Скачать PDF
                      </a>
                    ) : (
                      <button
                        onClick={() => downloadPdf(viewInvoice)} disabled={generating}
                        className="py-3 rounded-2xl font-bold text-xs text-white bg-gradient-to-r from-purple-500 to-violet-500 active:scale-[0.97] transition-all flex items-center justify-center gap-1.5 disabled:opacity-40"
                      >
                        <FileDown className="w-4 h-4" /> Создать PDF
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5 mt-2">
                <button
                  onClick={() => copyText(toReceiptData(viewInvoice))}
                  className="py-3 rounded-2xl font-bold text-xs glass-pill active:scale-95 transition-all flex items-center justify-center gap-1.5"
                >
                  <Copy className="w-4 h-4" /> Копировать
                </button>
                <a
                  href={whatsappLink(toReceiptData(viewInvoice))}
                  target="_blank" rel="noopener noreferrer"
                  className="py-3 rounded-2xl font-bold text-xs glass-pill active:scale-95 transition-all flex items-center justify-center gap-1.5"
                >
                  <Send className="w-4 h-4" /> WhatsApp
                </a>
              </div>

              <button
                onClick={() => removeInvoice(viewInvoice)}
                className="w-full mt-2 py-3 rounded-2xl font-semibold text-xs text-red-400 bg-red-500/10 border border-red-500/20 hover:bg-red-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" /> Удалить накладную
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Arxivdagi bitta nakladnoy — bosish ochadi, uzoq bosish menyu chiqaradi. */
function InvoiceCard({
  invoice, onOpen, onLongPress,
}: {
  invoice: Invoice;
  onOpen: () => void;
  onLongPress: () => void;
}) {
  const { handlers, consumedRef } = useLongPress(onLongPress);

  return (
    <button
      {...handlers}
      onClick={() => {
        // Uzoq bosish menyuni ochgan bo'lsa, qo'yib yuborishdagi `click`
        // nakladnoyni ham ochib yubormasligi kerak.
        if (consumedRef.current) { consumedRef.current = false; return; }
        onOpen();
      }}
      className="glass-inner rounded-[16px] p-3 w-full flex items-center justify-between gap-2 text-left hover:scale-[1.02] active:scale-[0.99] transition-all duration-300 select-none group"
    >
      <div className="min-w-0 flex items-center gap-2">
        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 group-hover:scale-110 transition-all ${PAYMENT_BG[invoice.paymentType]}`}>
          <ReceiptIcon small />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-bold truncate group-hover:text-purple-500 transition-colors">
            {fmtInvoiceNo(invoice.number)} · {invoice.customer}
          </div>
          <div className="text-[10px] opacity-40">
            {formatDate(invoice.date)} · {invoice.items.length} поз.
            {invoice.paymentType !== 'cash' && ` · ${PAYMENT_LABEL[invoice.paymentType].toLowerCase()}`}
          </div>
        </div>
      </div>
      <span className={`text-sm font-bold shrink-0 ${PAYMENT_COLOR[invoice.paymentType]}`}>
        {formatCurrency(invoice.total)}
      </span>
    </button>
  );
}

function ReceiptIcon({ small }: { small?: boolean }) {
  return (
    <svg
      className={small ? 'w-4 h-4' : 'w-8 h-8 mx-auto opacity-50'}
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
    >
      <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
      <path d="M8 7h8M8 11h8M8 15h5" />
    </svg>
  );
}
