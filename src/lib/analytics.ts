// Analitika (TZ §6) — sof funksiyalar, ma'lumot bazasiga bog'liq emas.
//
// ===== Hisob usuli =====
//
// Daromad **pul kelganda** tan olinadi (kelishilgan qaror). Shu sababli
// tannarx (COGS) ham xuddi shunday tan olinishi kerak, aks holda kreditga
// sotilgan oy zararli, to'lov kelgan oy esa sof foydali ko'rinardi.
//
//   naqd sotuv     → daromad = summa, COGS = to'liq tannarx (sotuv sanasida)
//   kredit sotuv   → hech narsa
//   qarz to'lovi   → daromad = to'lov, COGS = tannarx × (to'lov / nakladnoy)
//
// Tovar sotib olish (kirim) xarajat emas — u pulni tovarga aylantiradi.
// Analitikada u alohida «Закупки» qatorida ko'rsatiladi, foydadan
// ayirilmaydi.

import type {
  Debt, DebtPayment, Expense, GoodsReturn, Income, Invoice, Product,
} from '../db/schema';
import { monthOf } from './format';

export interface MonthMetrics {
  month: string;
  /**
   * Sotilgan tovar hajmi: naqd va kredit nakladnoylari.
   * Realizatsiya bu yerga **kirmaydi** — u hali sotuv emas, tovar qaytishi
   * mumkin. U `consignmentGiven` da alohida ko'rsatiladi.
   */
  sales: number;
  /** Kassaga real kelgan pul. */
  revenue: number;
  /** Sotilgan tovarlar tannarxi. */
  cogs: number;
  /** Tushumning naqd kelgan qismi. */
  revenueCash: number;
  /** Tushumning o'tkazma bilan kelgan qismi. */
  revenueTransfer: number;
  /** Xarajatlar (tovar sotib olish kirmaydi). */
  expenses: number;
  /** Tovarga sarflangan pul — ma'lumot uchun, foydadan ayirilmaydi. */
  purchases: number;
  /** Yalpi foyda: tushum − tannarx. */
  grossProfit: number;
  /** Sof foyda: tushum − tannarx − xarajat. */
  netProfit: number;
  /** Shu oyda kreditga berilgan summa. */
  creditGiven: number;
  /** Realizatsiyaga berilgan summa (qaytarilganlari ayirilgan). */
  consignmentGiven: number;
  /** Realizatsiyadan qaytgan tovar qiymati. */
  goodsReturned: number;
}

export function emptyMonth(month: string): MonthMetrics {
  return {
    month, sales: 0, revenue: 0, revenueCash: 0, revenueTransfer: 0,
    cogs: 0, expenses: 0, purchases: 0,
    grossProfit: 0, netProfit: 0, creditGiven: 0, consignmentGiven: 0,
    goodsReturned: 0,
  };
}

export interface AnalyticsInput {
  invoices: Invoice[];
  incomes: Income[];
  expenses: Expense[];
  debts: Debt[];
  payments: DebtPayment[];
  /** Realizatsiyadan qaytgan tovarlar. Bo'lmasa bo'sh massiv. */
  returns?: GoodsReturn[];
}

/** Bitta nakladnoyning to'liq tannarxi. */
function invoiceCogs(inv: Invoice): number {
  return inv.items.reduce((s, i) => s + i.qty * i.purchasePrice, 0);
}

/**
 * Oylar kesimidagi ko'rsatkichlar — yangisidan eskisiga tartiblangan.
 */
export function monthlyMetrics(input: AnalyticsInput): MonthMetrics[] {
  const byMonth = new Map<string, MonthMetrics>();

  const touch = (month: string): MonthMetrics => {
    let m = byMonth.get(month);
    if (!m) { m = emptyMonth(month); byMonth.set(month, m); }
    return m;
  };

  const salesById = new Map<string, Invoice>();
  for (const inv of input.invoices) {
    const m = touch(monthOf(inv.date));
    if (inv.kind !== 'sale') {
      m.purchases += inv.total;
      continue;
    }

    salesById.set(inv.id, inv);

    if (inv.paymentType === 'consignment') {
      // Realizatsiya hali sotuv emas — tovar qaytishi mumkin.
      m.consignmentGiven += inv.total;
    } else if (inv.paymentType === 'credit') {
      m.sales += inv.total;
      m.creditGiven += inv.total;
    } else {
      m.sales += inv.total;
      // Naqd sotuv — tannarx darhol tan olinadi.
      m.cogs += invoiceCogs(inv);
    }
  }

  // Qaytgan tovar realizatsiya hajmini kamaytiradi.
  for (const ret of input.returns ?? []) {
    const m = touch(monthOf(ret.date));
    m.goodsReturned += ret.total;
    m.consignmentGiven -= ret.total;
  }

  for (const inc of input.incomes) {
    const m = touch(monthOf(inc.date));
    m.revenue += inc.amount;
    // Eski yozuvlarda `method` bo'lmasligi mumkin — naqd deb hisoblaymiz.
    if (inc.method === 'transfer') m.revenueTransfer += inc.amount;
    else m.revenueCash += inc.amount;
  }

  for (const exp of input.expenses) {
    touch(monthOf(exp.date)).expenses += exp.amount;
  }

  // Kredit sotuv tannarxi to'lovlarga proporsional taqsimlanadi.
  const debtById = new Map(input.debts.map((d) => [d.id, d]));
  for (const pay of input.payments) {
    const debt = debtById.get(pay.debtId);
    // Faqat mijoz qarzi (bizga qarzdor) sotuv bilan bog'liq.
    if (!debt || debt.direction !== 'owed' || !debt.invoiceId) continue;

    const inv = salesById.get(debt.invoiceId);
    if (!inv || inv.total <= 0) continue;

    const share = pay.amount / inv.total;
    touch(monthOf(pay.date)).cogs += invoiceCogs(inv) * share;
  }

  for (const m of byMonth.values()) {
    m.grossProfit = m.revenue - m.cogs;
    m.netProfit = m.revenue - m.cogs - m.expenses;
  }

  return Array.from(byMonth.values()).sort((a, b) => b.month.localeCompare(a.month));
}

export interface Summary {
  months: MonthMetrics[];
  /** Sof foyda bo'yicha eng yaxshi oy. */
  bestMonth: MonthMetrics | null;
  /** Sof foyda bo'yicha eng yomon oy. */
  worstMonth: MonthMetrics | null;
  /** Oxirgi oyning oldingisiga nisbatan o'sishi, %. null — solishtirish yo'q. */
  growthPercent: number | null;
  /** Barcha davr bo'yicha jami. */
  totals: Omit<MonthMetrics, 'month'>;
  /** O'rtacha marja, % (yalpi foyda / tushum). */
  marginPercent: number | null;
}

export function summarize(months: MonthMetrics[]): Summary {
  if (months.length === 0) {
    return {
      months: [], bestMonth: null, worstMonth: null, growthPercent: null,
      totals: { ...emptyMonth('') },
      marginPercent: null,
    };
  }

  const best = months.reduce((b, m) => (m.netProfit > b.netProfit ? m : b));
  const worst = months.reduce((w, m) => (m.netProfit < w.netProfit ? m : w));

  // months yangisidan eskisiga tartiblangan.
  let growthPercent: number | null = null;
  if (months.length >= 2) {
    const current = months[0].netProfit;
    const previous = months[1].netProfit;
    if (previous !== 0) {
      growthPercent = ((current - previous) / Math.abs(previous)) * 100;
    } else if (current !== 0) {
      // Oldingi oy nolga teng — foizli o'sish ma'nosiz, faqat yo'nalish.
      growthPercent = current > 0 ? 100 : -100;
    }
  }

  const totals = months.reduce((acc, m) => ({
    sales: acc.sales + m.sales,
    revenue: acc.revenue + m.revenue,
    revenueCash: acc.revenueCash + m.revenueCash,
    revenueTransfer: acc.revenueTransfer + m.revenueTransfer,
    cogs: acc.cogs + m.cogs,
    expenses: acc.expenses + m.expenses,
    purchases: acc.purchases + m.purchases,
    grossProfit: acc.grossProfit + m.grossProfit,
    netProfit: acc.netProfit + m.netProfit,
    creditGiven: acc.creditGiven + m.creditGiven,
    consignmentGiven: acc.consignmentGiven + m.consignmentGiven,
    goodsReturned: acc.goodsReturned + m.goodsReturned,
  }), { ...emptyMonth('') } as Omit<MonthMetrics, 'month'>);

  const marginPercent = totals.revenue > 0
    ? (totals.grossProfit / totals.revenue) * 100
    : null;

  return { months, bestMonth: best, worstMonth: worst, growthPercent, totals, marginPercent };
}

// ===== TAVSIYALAR (TZ §6) =====
//
// Qoidaga asoslangan, AI emas — har bir tavsiya raqamdan kelib chiqadi va
// foydalanuvchiga «nega» degan javob beriladi.

export type TipKind = 'profit' | 'expense' | 'stock' | 'debt' | 'warning';

export interface Tip {
  kind: TipKind;
  title: string;
  detail: string;
}

export interface TipsInput extends AnalyticsInput {
  products: Product[];
  summary: Summary;
  /** Hisoblash sanasi — testlarda barqarorlik uchun uzatiladi. */
  now?: Date;
}

const DAY = 86_400_000;

export function buildTips(input: TipsInput): Tip[] {
  const { summary, products, expenses, debts, invoices } = input;
  const now = input.now ?? new Date();
  const tips: Tip[] = [];

  const current = summary.months[0];

  // 1. Zarar — eng muhim signal, birinchi o'rinda.
  if (current && current.netProfit < 0) {
    tips.push({
      kind: 'warning',
      title: 'Текущий месяц в минусе',
      detail: `Расходы и себестоимость превышают поступления на ${fmt(-current.netProfit)}. `
        + 'Проверьте крупные расходы и соберите долги — ниже видно, кто не заплатил.',
    });
  }

  // 2. Marja pastligi.
  if (summary.marginPercent !== null && summary.marginPercent < 15 && summary.totals.revenue > 0) {
    tips.push({
      kind: 'profit',
      title: `Низкая наценка — ${summary.marginPercent.toFixed(0)}%`,
      detail: 'На каждые 100 ₽ поступлений остаётся меньше 15 ₽ до расходов. '
        + 'Поднимите цены или найдите поставщика дешевле.',
    });
  }

  // 3. Eng katta xarajat moddasi (joriy oy).
  if (current) {
    const monthExpenses = expenses.filter((e) => monthOf(e.date) === current.month);
    const byCat = new Map<string, number>();
    for (const e of monthExpenses) byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount);

    if (byCat.size > 0) {
      const [cat, amount] = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1])[0];
      const share = current.expenses > 0 ? (amount / current.expenses) * 100 : 0;
      if (share >= 30) {
        tips.push({
          kind: 'expense',
          title: `«${cat}» — ${share.toFixed(0)}% всех расходов`,
          detail: `За месяц ${fmt(amount)}. Это самая крупная статья — начните сокращение с неё.`,
        });
      }
    }
  }

  // 4. Xarajat ketma-ket o'smoqda.
  if (summary.months.length >= 3) {
    const [m0, m1, m2] = summary.months;
    if (m0.expenses > m1.expenses && m1.expenses > m2.expenses && m2.expenses > 0) {
      const growth = ((m0.expenses - m2.expenses) / m2.expenses) * 100;
      tips.push({
        kind: 'expense',
        title: 'Расходы растут третий месяц подряд',
        detail: `С ${fmt(m2.expenses)} до ${fmt(m0.expenses)} — рост на ${growth.toFixed(0)}%. `
          + 'Если выручка растёт медленнее, прибыль будет съедена.',
      });
    }
  }

  // 5. Marjasi past yoki manfiy tovarlar.
  const priced = products.filter((p) => p.archived === 0 && p.purchasePrice > 0);
  const lowMargin = priced
    .map((p) => ({ p, margin: ((p.salePrice - p.purchasePrice) / p.purchasePrice) * 100 }))
    .filter((x) => x.margin < 10)
    .sort((a, b) => a.margin - b.margin);

  if (lowMargin.length > 0) {
    const worst = lowMargin[0];
    tips.push({
      kind: 'profit',
      title: worst.margin < 0
        ? `«${worst.p.name}» продаётся себе в убыток`
        : `${lowMargin.length} товар(ов) с наценкой меньше 10%`,
      detail: worst.margin < 0
        ? `Закупка ${fmt(worst.p.purchasePrice)}, продажа ${fmt(worst.p.salePrice)}. `
          + 'Каждая продажа уменьшает прибыль.'
        : `Хуже всего «${worst.p.name}» — ${worst.margin.toFixed(0)}%. Пересмотрите цены.`,
    });
  }

  // 6. Sotilmayotgan ombor qoldig'i.
  const soldProductIds = new Set<string>();
  const cutoff = new Date(now.getTime() - 90 * DAY).toISOString().slice(0, 10);
  for (const inv of invoices) {
    if (inv.kind !== 'sale' || inv.date < cutoff) continue;
    for (const item of inv.items) if (item.productId) soldProductIds.add(item.productId);
  }

  const stale = products.filter(
    (p) => p.archived === 0 && p.quantity > 0 && p.purchasePrice > 0 && !soldProductIds.has(p.id),
  );
  if (stale.length > 0) {
    const frozen = stale.reduce((s, p) => s + p.quantity * p.purchasePrice, 0);
    if (frozen > 0) {
      tips.push({
        kind: 'stock',
        title: `${fmt(frozen)} заморожено в непродаваемом товаре`,
        detail: `${stale.length} позиций не продавались 3 месяца, например «${stale[0].name}». `
          + 'Скидка или распродажа вернут деньги в оборот.',
      });
    }
  }

  // 7. Kechikkan qarzlar.
  const overdueCutoff = new Date(now.getTime() - 30 * DAY).toISOString().slice(0, 10);
  const overdue = debts.filter(
    (d) => d.direction === 'owed' && d.status === 'open' && d.archived === 0 && d.date < overdueCutoff,
  );
  if (overdue.length > 0) {
    const sum = overdue.reduce((s, d) => s + d.remainingAmount, 0);
    tips.push({
      kind: 'debt',
      title: `${fmt(sum)} не возвращают больше месяца`,
      detail: `${overdue.length} должник(ов), дольше всех — «${overdue.sort((a, b) => a.date.localeCompare(b.date))[0].person}». `
        + 'Это ваши деньги, которые не работают.',
    });
  }

  // 8. Ombor tugagan, lekin sotilayotgan tovarlar.
  const outOfStockButSelling = products.filter(
    (p) => p.archived === 0 && p.quantity <= 0 && soldProductIds.has(p.id),
  );
  if (outOfStockButSelling.length > 0) {
    tips.push({
      kind: 'stock',
      title: `${outOfStockButSelling.length} ходовых товаров закончились`,
      detail: `Например «${outOfStockButSelling[0].name}» — продавался, но остаток 0. `
        + 'Каждый день без товара — упущенная продажа.',
    });
  }

  // 9. Hammasi joyida bo'lsa ham bitta ijobiy signal.
  if (tips.length === 0 && current && current.netProfit > 0) {
    tips.push({
      kind: 'profit',
      title: 'Месяц идёт в плюс',
      detail: `Чистая прибыль ${fmt(current.netProfit)}`
        + (summary.marginPercent !== null ? `, наценка ${summary.marginPercent.toFixed(0)}%.` : '.')
        + ' Слабых мест по цифрам не видно.',
    });
  }

  return tips;
}

function fmt(n: number): string {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'RUB',
    minimumFractionDigits: 0, maximumFractionDigits: 0,
  }).format(n);
}

// ===== DAVR BO'YICHA HISOBOT (TZ §7) =====

export interface PeriodFilter {
  /** ISO datetime — boshlanish (kiritilgan). */
  from: string;
  /** ISO datetime — tugash (kiritilgan). */
  to: string;
  /**
   * 'date' — biznes sanasi bo'yicha (kun aniqligida);
   * 'time' — yozuv yaratilgan vaqt bo'yicha (daqiqa aniqligida).
   */
  mode: 'date' | 'time';
}

export interface PeriodReport {
  salesCount: number;
  sales: number;
  revenue: number;
  revenueCash: number;
  revenueTransfer: number;
  cogs: number;
  expenses: number;
  purchases: number;
  grossProfit: number;
  netProfit: number;
  debtGiven: number;
  debtCollected: number;
  consignmentGiven: number;
  goodsReturned: number;
}

/** Yozuv davrga tushadimi. */
function inPeriod(
  filter: PeriodFilter,
  businessDate: string,
  createdAt: string,
): boolean {
  if (filter.mode === 'time') {
    return createdAt >= filter.from && createdAt <= filter.to;
  }
  // Kun aniqligi: ISO chegaralaridan sanani ajratamiz.
  const fromDay = filter.from.slice(0, 10);
  const toDay = filter.to.slice(0, 10);
  return businessDate >= fromDay && businessDate <= toDay;
}

export function periodReport(input: AnalyticsInput, filter: PeriodFilter): PeriodReport {
  const r: PeriodReport = {
    salesCount: 0, sales: 0, revenue: 0, revenueCash: 0, revenueTransfer: 0,
    cogs: 0, expenses: 0,
    purchases: 0, grossProfit: 0, netProfit: 0, debtGiven: 0, debtCollected: 0,
    consignmentGiven: 0, goodsReturned: 0,
  };

  const salesById = new Map<string, Invoice>();
  for (const inv of input.invoices) {
    if (inv.kind === 'sale') salesById.set(inv.id, inv);

    if (!inPeriod(filter, inv.date, inv.createdAt)) continue;

    if (inv.kind !== 'sale') {
      r.purchases += inv.total;
      continue;
    }

    if (inv.paymentType === 'consignment') {
      r.consignmentGiven += inv.total;
    } else {
      r.salesCount++;
      r.sales += inv.total;
      if (inv.paymentType === 'credit') r.debtGiven += inv.total;
      else r.cogs += invoiceCogs(inv);
    }
  }

  for (const ret of input.returns ?? []) {
    if (!inPeriod(filter, ret.date, ret.createdAt)) continue;
    r.goodsReturned += ret.total;
    r.consignmentGiven -= ret.total;
  }

  for (const inc of input.incomes) {
    if (!inPeriod(filter, inc.date, inc.createdAt)) continue;
    r.revenue += inc.amount;
    if (inc.method === 'transfer') r.revenueTransfer += inc.amount;
    else r.revenueCash += inc.amount;
  }

  for (const exp of input.expenses) {
    if (inPeriod(filter, exp.date, exp.createdAt)) r.expenses += exp.amount;
  }

  const debtById = new Map(input.debts.map((d) => [d.id, d]));
  for (const pay of input.payments) {
    if (!inPeriod(filter, pay.date, pay.createdAt)) continue;
    const debt = debtById.get(pay.debtId);
    if (!debt || debt.direction !== 'owed') continue;

    r.debtCollected += pay.amount;

    if (debt.invoiceId) {
      const inv = salesById.get(debt.invoiceId);
      if (inv && inv.total > 0) r.cogs += invoiceCogs(inv) * (pay.amount / inv.total);
    }
  }

  r.grossProfit = r.revenue - r.cogs;
  r.netProfit = r.revenue - r.cogs - r.expenses;
  return r;
}
