// Realizatsiyadan tovar qaytarish.
//
// Realizatsiyaga berilgan tovar sotilmasa qaytib keladi: ombor to'ladi va
// qarz shu summaga kamayadi. Ya'ni qarz pul bilan ham, tovar bilan ham
// yopilishi mumkin — kreditdan farqi aynan shunda.

import {
  idb,
  newId,
  nowIso,
  today,
  type GoodsReturn,
  type Invoice,
  type InvoiceItem,
} from '../schema';

export interface ReturnableItem extends InvoiceItem {
  /** Nakladnoy bo'yicha berilgan miqdor. */
  given: number;
  /** Allaqachon qaytarilgani. */
  returned: number;
  /** Hali qaytarilishi mumkin bo'lgani. */
  remaining: number;
}

function lineKey(item: InvoiceItem): string {
  // Katalogdan tashqari pozitsiyalar uchun nom kalit bo'ladi.
  return item.productId ?? `name:${item.name}`;
}

/** Nakladnoy bo'yicha nima qaytarilishi mumkinligini hisoblaydi. */
export async function returnableItems(invoiceId: string): Promise<ReturnableItem[]> {
  const invoice = await idb.invoices.get(invoiceId);
  if (!invoice) return [];

  const priorReturns = await idb.returns.where('invoiceId').equals(invoiceId).toArray();

  const returnedByKey = new Map<string, number>();
  for (const ret of priorReturns) {
    for (const item of ret.items) {
      const key = lineKey(item);
      returnedByKey.set(key, (returnedByKey.get(key) ?? 0) + item.qty);
    }
  }

  return invoice.items.map((item) => {
    const returned = returnedByKey.get(lineKey(item)) ?? 0;
    return {
      ...item,
      given: item.qty,
      returned,
      remaining: Math.max(0, item.qty - returned),
    };
  });
}

export interface ReturnLine {
  /** `returnableItems` dagi pozitsiya. */
  item: InvoiceItem;
  qty: number;
}

export interface ReturnResult {
  total: number;
  /** Qaytarishdan keyingi qarz qoldig'i. */
  debtRemaining: number;
  debtClosed: boolean;
  /**
   * Qaytarilgan tovar qiymati qolgan qarzdan oshib ketgan summa.
   * 0 dan katta bo'lsa — mijoz ortiqcha to'lagan, buni alohida hal qilish kerak.
   */
  overpaid: number;
}

/**
 * Tovarni qaytarib oladi.
 *
 * Ombor, qaytarish yozuvi va qarz bitta tranzaksiyada o'zgaradi —
 * yarim bajarilgan holat qolmaydi.
 */
export async function returnGoods(
  invoiceId: string,
  lines: ReturnLine[],
  date: string = today(),
): Promise<ReturnResult> {
  const invoice = await idb.invoices.get(invoiceId);
  if (!invoice) throw new Error('Накладная не найдена');
  if (invoice.paymentType !== 'consignment') {
    throw new Error('Возврат возможен только по накладной, выданной на реализацию');
  }

  const clean = lines.filter((l) => l.qty > 0);
  if (clean.length === 0) throw new Error('Укажите, что возвращается');

  // Fizik chegara: berilgandan ko'p qaytarib bo'lmaydi.
  const available = await returnableItems(invoiceId);
  const availableByKey = new Map(available.map((a) => [lineKey(a), a.remaining]));

  for (const line of clean) {
    const key = lineKey(line.item);
    const max = availableByKey.get(key) ?? 0;
    if (line.qty > max + 1e-9) {
      throw new Error(`«${line.item.name}»: можно вернуть не больше ${max}`);
    }
  }

  const debt = (await idb.debts.where('invoiceId').equals(invoiceId).toArray())[0];
  if (!debt) throw new Error('Долг по этой накладной не найден');

  const items: InvoiceItem[] = clean.map((l) => ({ ...l.item, qty: l.qty }));
  const total = items.reduce((s, i) => s + i.qty * i.price, 0);

  // Qaytarilgan tovar qiymati qolgan qarzdan oshsa — ortiqcha to'lov.
  const overpaid = Math.max(0, total - debt.remainingAmount);
  const nextRemaining = Math.max(0, debt.remainingAmount - total);
  const closed = nextRemaining === 0;

  const record: GoodsReturn = {
    id: newId(),
    invoiceId,
    debtId: debt.id,
    items,
    total,
    date,
    createdAt: nowIso(),
  };

  await idb.transaction('rw', [idb.returns, idb.products, idb.debts], async () => {
    await idb.returns.add(record);

    for (const item of items) {
      if (!item.productId) continue;
      const product = await idb.products.get(item.productId);
      if (!product) continue;
      await idb.products.update(item.productId, {
        quantity: product.quantity + item.qty,
        updatedAt: nowIso(),
      });
    }

    await idb.debts.update(debt.id, {
      remainingAmount: nextRemaining,
      status: closed ? 'closed' : 'open',
      closedAt: closed ? nowIso() : null,
    });
  });

  return { total, debtRemaining: nextRemaining, debtClosed: closed, overpaid };
}

export async function listReturns(invoiceId: string): Promise<GoodsReturn[]> {
  const rows = await idb.returns.where('invoiceId').equals(invoiceId).toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export async function listReturnsByDebt(debtId: string): Promise<GoodsReturn[]> {
  const rows = await idb.returns.where('debtId').equals(debtId).toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Qaytarishni bekor qiladi: tovar yana ketadi, qarz tiklanadi.
 * Xato bosilgan qaytarishni orqaga qaytarish uchun.
 */
export async function revertReturn(returnId: string): Promise<void> {
  const record = await idb.returns.get(returnId);
  if (!record) return;

  await idb.transaction('rw', [idb.returns, idb.products, idb.debts], async () => {
    for (const item of record.items) {
      if (!item.productId) continue;
      const product = await idb.products.get(item.productId);
      if (!product) continue;
      await idb.products.update(item.productId, {
        quantity: Math.max(0, product.quantity - item.qty),
        updatedAt: nowIso(),
      });
    }

    const debt = await idb.debts.get(record.debtId);
    if (debt) {
      const restored = Math.min(debt.originalAmount, debt.remainingAmount + record.total);
      await idb.debts.update(debt.id, {
        remainingAmount: restored,
        status: restored > 0 ? 'open' : 'closed',
        closedAt: restored > 0 ? null : debt.closedAt,
      });
    }

    await idb.returns.delete(returnId);
  });
}

/**
 * Nakladnoy o'chirilganda ombordan ayirilishi kerak bo'lgan miqdor.
 * Qaytarilgan tovar allaqachon omborga qaytgan — uni ikki marta
 * hisoblamaslik uchun berilgan miqdordan ayiriladi.
 */
export async function netGivenQuantities(
  invoice: Invoice,
): Promise<Array<{ productId: string; qty: number }>> {
  const available = await returnableItems(invoice.id);
  return available
    .filter((a): a is ReturnableItem & { productId: string } => a.productId !== null)
    .map((a) => ({ productId: a.productId, qty: a.remaining }));
}
