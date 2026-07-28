// Nakladnoylar: sotuv va kirim.
//
// Sotuv butun boshli operatsiya — nakladnoy + ombor qoldig'i + (naqd bo'lsa)
// daromad + (kredit bo'lsa) qarz. Hammasi bitta Dexie transaction ichida:
// birortasi xato bersa hech biri yozilmaydi. Eski kodda bu ketma-ket
// mustaqil yozuvlar edi, ya'ni yarim bajarilgan sotuv qolishi mumkin edi.

import {
  idb,
  newId,
  nowIso,
  today,
  type Goal,
  type Invoice,
  type InvoiceItem,
  type InvoiceKind,
  type PaymentType,
} from '../schema';
import { addSystemIncome, deleteIncomeByRef } from './finance';
import { createDebtFromInvoice } from './debts';

export interface CartLine {
  productId: string | null;
  name: string;
  unit: InvoiceItem['unit'];
  qty: number;
  price: number;
  purchasePrice: number;
}

export interface SaleInput {
  customer: string;
  items: CartLine[];
  paymentType: PaymentType;
  date?: string;
}

export interface SaleResult {
  invoice: Invoice;
  completedGoals: Goal[];
}

/** Keyingi nakladnoy raqami — turiga qarab alohida ketma-ketlik. */
export async function nextInvoiceNumber(kind: InvoiceKind = 'sale'): Promise<number> {
  const rows = await idb.invoices.where('kind').equals(kind).toArray();
  return rows.length === 0 ? 1 : Math.max(...rows.map((i) => i.number)) + 1;
}

function lineTotal(l: CartLine): number {
  return l.qty * l.price;
}

/**
 * Sotuvni yakunlaydi (TZ §1).
 *
 * naqd  → daromad darhol yoziladi;
 * kredit → daromad YOZILMAYDI, «Мне должны» ga qarz tushadi (TZ §4).
 */
export async function createSale(input: SaleInput): Promise<SaleResult> {
  if (input.items.length === 0) throw new Error('Добавьте хотя бы один товар');

  const customer = input.customer.trim() || 'Покупатель';
  if (input.paymentType === 'credit' && !input.customer.trim()) {
    // Kredit sotuvda qarz kimga yozilishi aniq bo'lishi shart.
    throw new Error('Для продажи в долг укажите имя покупателя');
  }

  const date = input.date || today();
  const total = input.items.reduce((s, l) => s + lineTotal(l), 0);

  let invoice!: Invoice;
  let debtId: string | null = null;

  await idb.transaction(
    'rw',
    [idb.invoices, idb.products, idb.debts, idb.incomes, idb.goals, idb.goalContributions],
    async () => {
      // Raqamni transaction ichida olamiz — ikkita sotuv bir vaqtda
      // yakunlansa ham bir xil raqam chiqmaydi.
      const number = await nextInvoiceNumber('sale');

      invoice = {
        id: newId(),
        number,
        kind: 'sale',
        customer,
        items: input.items.map((l) => ({
          productId: l.productId,
          name: l.name,
          unit: l.unit,
          qty: l.qty,
          price: l.price,
          purchasePrice: l.purchasePrice,
        })),
        total,
        paymentType: input.paymentType,
        date,
        createdAt: nowIso(),
      };
      await idb.invoices.add(invoice);

      // Ombor qoldig'i kamayadi.
      for (const line of input.items) {
        if (!line.productId) continue;
        const p = await idb.products.get(line.productId);
        if (!p) continue;
        await idb.products.update(line.productId, {
          quantity: Math.max(0, p.quantity - line.qty),
          updatedAt: nowIso(),
        });
      }

      if (input.paymentType === 'credit') {
        const debt = await createDebtFromInvoice(invoice, 'owed');
        debtId = debt.id;
      }
    },
  );

  // Daromad transaction'dan tashqarida — u maqsadlarni ham to'ldiradi va
  // bajarilgan maqsadlar ro'yxatini qaytaradi (push uchun kerak).
  let completedGoals: Goal[] = [];
  if (input.paymentType === 'cash') {
    const res = await addSystemIncome({
      description: `Накладная № ${invoice.number} — ${customer}`,
      amount: total,
      date,
      source: 'sale',
      refId: invoice.id,
    });
    completedGoals = res.completedGoals;
  }

  void debtId;
  return { invoice, completedGoals };
}

export interface PurchaseInput {
  supplier: string;
  items: CartLine[];
  paymentType: PaymentType;
  date?: string;
}

/**
 * Yetkazib beruvchidan kirim (TZ §4 «Men qarzdorman»).
 * Ombor ko'payadi; kredit bo'lsa «Я должен» qarzi yaratiladi.
 */
export async function createPurchase(input: PurchaseInput): Promise<Invoice> {
  if (input.items.length === 0) throw new Error('Добавьте хотя бы один товар');

  const supplier = input.supplier.trim();
  if (!supplier) throw new Error('Укажите поставщика');

  const date = input.date || today();
  const total = input.items.reduce((s, l) => s + lineTotal(l), 0);

  let invoice!: Invoice;

  await idb.transaction('rw', idb.invoices, idb.products, idb.debts, async () => {
    const number = await nextInvoiceNumber('purchase');

    invoice = {
      id: newId(),
      number,
      kind: 'purchase',
      customer: supplier,
      items: input.items.map((l) => ({
        productId: l.productId,
        name: l.name,
        unit: l.unit,
        qty: l.qty,
        // Kirimda «price» — xarid narxi; ikkalasi ham bir xil yoziladi,
        // shunda sotuvdagi COGS bilan bir xil o'qiladi.
        price: l.price,
        purchasePrice: l.purchasePrice || l.price,
      })),
      total,
      paymentType: input.paymentType,
      date,
      createdAt: nowIso(),
    };
    await idb.invoices.add(invoice);

    for (const line of input.items) {
      if (!line.productId) continue;
      const p = await idb.products.get(line.productId);
      if (!p) continue;
      await idb.products.update(line.productId, {
        quantity: p.quantity + line.qty,
        // Oxirgi xarid narxi katalogda yangilanadi.
        purchasePrice: line.purchasePrice || p.purchasePrice,
        updatedAt: nowIso(),
      });
    }

    if (input.paymentType === 'credit') {
      await createDebtFromInvoice(invoice, 'owe');
    }
  });

  return invoice;
}

export async function listInvoices(
  { kind, from, to }: { kind?: InvoiceKind; from?: string; to?: string } = {},
): Promise<Invoice[]> {
  let rows = kind
    ? await idb.invoices.where('kind').equals(kind).toArray()
    : await idb.invoices.toArray();

  if (from) rows = rows.filter((i) => i.date >= from);
  if (to) rows = rows.filter((i) => i.date <= to);

  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getInvoice(id: string): Promise<Invoice | undefined> {
  return idb.invoices.get(id);
}

/**
 * Nakladnoyni bekor qiladi: ombor qoldig'i tiklanadi, daromad va qarz
 * (to'lovlari bilan birga) olib tashlanadi.
 */
export async function deleteInvoice(id: string): Promise<void> {
  const invoice = await idb.invoices.get(id);
  if (!invoice) return;

  const debts = await idb.debts.where('invoiceId').equals(id).toArray();
  const paymentIds: string[] = [];
  for (const d of debts) {
    const payments = await idb.debtPayments.where('debtId').equals(d.id).toArray();
    paymentIds.push(...payments.map((p) => p.id));
  }

  await idb.transaction('rw', idb.invoices, idb.products, idb.debts, idb.debtPayments, async () => {
    for (const line of invoice.items) {
      if (!line.productId) continue;
      const p = await idb.products.get(line.productId);
      if (!p) continue;
      // Sotuv bekor qilinsa tovar omborga qaytadi; kirim bekor qilinsa chiqadi.
      const delta = invoice.kind === 'sale' ? line.qty : -line.qty;
      await idb.products.update(line.productId, {
        quantity: Math.max(0, p.quantity + delta),
        updatedAt: nowIso(),
      });
    }

    for (const d of debts) {
      await idb.debtPayments.where('debtId').equals(d.id).delete();
      await idb.debts.delete(d.id);
    }

    await idb.invoices.delete(id);
  });

  // Nakladnoydan kelgan daromad va qarz to'lovlaridan kelgan daromadlar.
  await deleteIncomeByRef(id);
  for (const pid of paymentIds) await deleteIncomeByRef(pid);
}
