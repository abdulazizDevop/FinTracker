// Qarzlar (TZ §4).
//
// Ikki yo'nalish:
//   'owed' — menga qarzdor (kredit sotuv → mijoz qarzi)
//   'owe'  — men qarzdorman (yetkazib beruvchi nakladnoyi)
//
// Buxgalteriya qoidasi (kelishilgan): daromad **to'lov kelganda** yoziladi.
// Kredit sotuvning o'zi daromad yaratmaydi — faqat qarz.

import {
  idb,
  newId,
  nowIso,
  today,
  type Debt,
  type DebtDirection,
  type DebtPayment,
  type Goal,
  type Invoice,
  type PaymentMethod,
} from '../schema';
import { addSystemIncome, deleteIncomeByRef } from './finance';

export interface DebtInput {
  direction: DebtDirection;
  person: string;
  amount: number;
  note?: string;
  date?: string;
}

export async function listDebts(
  { direction, archived = false }: { direction?: DebtDirection; archived?: boolean } = {},
): Promise<Debt[]> {
  const flag = archived ? 1 : 0;
  const rows = direction
    ? await idb.debts.where('[direction+archived]').equals([direction, flag]).toArray()
    : await idb.debts.where('archived').equals(flag).toArray();

  // Ochiq qarzlar oldinda, keyin sana bo'yicha yangisidan.
  return rows.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    return b.date.localeCompare(a.date);
  });
}

export async function getDebt(id: string): Promise<Debt | undefined> {
  return idb.debts.get(id);
}

export async function createDebt(input: DebtInput): Promise<Debt> {
  const person = input.person.trim();
  if (!person) throw new Error('Укажите имя');
  if (!(input.amount > 0)) throw new Error('Сумма долга должна быть больше нуля');

  const debt: Debt = {
    id: newId(),
    direction: input.direction,
    person,
    invoiceId: null,
    note: input.note?.trim() ?? '',
    originalAmount: input.amount,
    remainingAmount: input.amount,
    status: 'open',
    archived: 0,
    date: input.date || today(),
    closedAt: null,
    createdAt: nowIso(),
  };
  await idb.debts.add(debt);
  return debt;
}

/**
 * Kredit nakladnoydan qarz yaratadi. `invoices.ts` dan transaction ichida
 * chaqiriladi — bu yerda o'z transaction'i ochilmaydi.
 */
export async function createDebtFromInvoice(
  invoice: Invoice,
  direction: DebtDirection = 'owed',
): Promise<Debt> {
  const debt: Debt = {
    id: newId(),
    direction,
    person: invoice.customer,
    invoiceId: invoice.id,
    note: `Накладная № ${invoice.number}`,
    originalAmount: invoice.total,
    remainingAmount: invoice.total,
    status: 'open',
    archived: 0,
    date: invoice.date,
    closedAt: null,
    createdAt: nowIso(),
  };
  await idb.debts.add(debt);
  return debt;
}

export async function listPayments(debtId: string): Promise<DebtPayment[]> {
  const rows = await idb.debtPayments.where('debtId').equals(debtId).toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export interface PayResult {
  /** To'lovdan keyin qolgan qarz. */
  remaining: number;
  closed: boolean;
  completedGoals: Goal[];
}

/**
 * Qisman yoki to'liq to'lov (TZ §4).
 *
 * 'owed' (menga qarzdor) → **daromad yoziladi**: pul endi keldi.
 *
 * 'owe' (men qarzdorman) → daromad ham, xarajat ham yozilmaydi. Tovar
 * tannarxi analitikaga sotuv paytida COGS orqali kiradi ([analytics]);
 * bu yerda yana xarajat yozsak, bir xil pul ikki marta hisoblanardi.
 * Yetkazib beruvchiga to'lov — qarzning kamayishi, xarajat emas.
 */
export async function payDebt(
  debtId: string,
  amount: number,
  date: string = today(),
  method: PaymentMethod = 'cash',
): Promise<PayResult> {
  if (!(amount > 0)) throw new Error('Сумма оплаты должна быть больше нуля');

  const debt = await idb.debts.get(debtId);
  if (!debt) throw new Error('Долг не найден');
  if (debt.status === 'closed') throw new Error('Долг уже закрыт');

  const applied = Math.min(amount, debt.remainingAmount);
  const remaining = debt.remainingAmount - applied;
  const closed = remaining <= 0;

  const payment: DebtPayment = {
    id: newId(),
    debtId,
    amount: applied,
    method,
    date,
    createdAt: nowIso(),
  };

  await idb.transaction('rw', idb.debts, idb.debtPayments, async () => {
    await idb.debtPayments.add(payment);
    await idb.debts.update(debtId, {
      remainingAmount: remaining,
      status: closed ? 'closed' : 'open',
      closedAt: closed ? nowIso() : null,
    });
  });

  let completedGoals: Goal[] = [];
  if (debt.direction === 'owed') {
    const res = await addSystemIncome({
      description: `Оплата долга — ${debt.person}`,
      amount: applied,
      date,
      source: 'debt_payment',
      refId: payment.id,
      method,
    });
    completedGoals = res.completedGoals;
  }

  return { remaining, closed, completedGoals };
}

/** Qolgan summani bir yo'la to'lash. */
export async function payDebtInFull(
  debtId: string,
  date: string = today(),
  method: PaymentMethod = 'cash',
): Promise<PayResult> {
  const debt = await idb.debts.get(debtId);
  if (!debt) throw new Error('Долг не найден');
  return payDebt(debtId, debt.remainingAmount, date, method);
}

/** To'lovni bekor qilish — qarz qoldig'i tiklanadi, daromad olib tashlanadi. */
export async function revertPayment(paymentId: string): Promise<void> {
  const payment = await idb.debtPayments.get(paymentId);
  if (!payment) return;

  await idb.transaction('rw', idb.debts, idb.debtPayments, async () => {
    const debt = await idb.debts.get(payment.debtId);
    if (debt) {
      const restored = Math.min(debt.originalAmount, debt.remainingAmount + payment.amount);
      await idb.debts.update(debt.id, {
        remainingAmount: restored,
        status: restored > 0 ? 'open' : 'closed',
        closedAt: restored > 0 ? null : debt.closedAt,
      });
    }
    await idb.debtPayments.delete(paymentId);
  });

  await deleteIncomeByRef(paymentId);
}

export async function archiveDebt(id: string): Promise<void> {
  await idb.debts.update(id, { archived: 1 });
}

export async function restoreDebt(id: string): Promise<void> {
  await idb.debts.update(id, { archived: 0 });
}

export async function deleteDebt(id: string): Promise<void> {
  const payments = await idb.debtPayments.where('debtId').equals(id).toArray();

  await idb.transaction('rw', idb.debts, idb.debtPayments, async () => {
    await idb.debtPayments.where('debtId').equals(id).delete();
    await idb.debts.delete(id);
  });

  // Bog'langan daromadlarni ham olib tashlaymiz, aks holda o'chirilgan
  // qarzning to'lovlari analitikada tushum bo'lib qolardi.
  for (const p of payments) await deleteIncomeByRef(p.id);
}

export interface DebtTotals {
  owed: number;
  owe: number;
  balance: number;
}

/** Faqat ochiq (arxivlanmagan) qarzlar bo'yicha yig'indi. */
export async function debtTotals(): Promise<DebtTotals> {
  const rows = await idb.debts.where('archived').equals(0).toArray();
  const open = rows.filter((d) => d.status === 'open');
  const owed = open.filter((d) => d.direction === 'owed').reduce((s, d) => s + d.remainingAmount, 0);
  const owe = open.filter((d) => d.direction === 'owe').reduce((s, d) => s + d.remainingAmount, 0);
  return { owed, owe, balance: owed - owe };
}
