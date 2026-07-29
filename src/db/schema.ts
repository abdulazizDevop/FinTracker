// IndexedDB (Dexie) sxemasi — «Имран Окна».
//
// localStorage o'rniga IndexedDB: katalog + nakladnoylar + qarzlar + oylik
// tarix bitta JSON kalitiga sig'maydi, va har yozuvda butun bazani qayta
// serialize qilish kassani sekinlashtiradi.
//
// Boolean maydonlar 0 | 1 sifatida saqlanadi — IndexedDB `true`/`false` ni
// indeksga qo'ymaydi, shuning uchun `archived` bo'yicha filtrlash uchun
// raqam kerak.

import Dexie, { type Table } from 'dexie';

// ===== O'LCHOV BIRLIKLARI (TZ §1) =====
export const UNITS = ['шт', 'кг', 'л', 'см', 'м', 'м²'] as const;
export type Unit = (typeof UNITS)[number];

export const DEFAULT_UNIT: Unit = 'шт';

/** Excel importdan yoki eski ma'lumotdan kelgan birlikni normallashtiradi. */
export function normalizeUnit(raw: unknown): Unit {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return DEFAULT_UNIT;
  const map: Record<string, Unit> = {
    'шт': 'шт', 'шт.': 'шт', 'штука': 'шт', 'штук': 'шт', 'dona': 'шт', 'pcs': 'шт',
    'кг': 'кг', 'кг.': 'кг', 'килограмм': 'кг', 'kg': 'кг',
    'л': 'л', 'л.': 'л', 'литр': 'л', 'litr': 'л', 'l': 'л',
    'см': 'см', 'см.': 'см', 'сантиметр': 'см', 'sm': 'см', 'cm': 'см',
    'м': 'м', 'м.': 'м', 'метр': 'м', 'metr': 'м', 'm': 'м',
    'м2': 'м²', 'м²': 'м²', 'кв.м': 'м²', 'кв м': 'м²', 'm2': 'м²', 'm²': 'м²',
  };
  return map[s] ?? DEFAULT_UNIT;
}

// ===== MAHSULOTLAR (TZ §2) =====
export interface Product {
  id: string;
  name: string;
  /** Kichik harfli nom — qidiruv indeksi uchun (IndexedDB registr sezgir). */
  nameLower: string;
  unit: Unit;
  /** 0 = xarid narxi ko'rsatilmagan. Sof foyda hisobida 0 marja beradi. */
  purchasePrice: number;
  salePrice: number;
  quantity: number;
  archived: 0 | 1;
  createdAt: string;
  updatedAt: string;
}

// ===== NAKLADNOY =====
export interface InvoiceItem {
  /** null = katalogdan tashqari pozitsiya (eski nakladnoylardan ko'chirilgan). */
  productId: string | null;
  name: string;
  unit: Unit;
  qty: number;
  /** Sotuv narxi — snapshot. Katalogdagi narx keyin o'zgarsa ham bu qotib qoladi. */
  price: number;
  /** Tannarx — snapshot. Sof foyda (COGS) shunga tayanadi. */
  purchasePrice: number;
}

/**
 * 'cash'        — naqd pul darhol keldi;
 * 'transfer'    — pul o'tkazma bilan darhol keldi;
 * 'credit'      — qarzga berildi: sotuv yakuniy, tovar qaytmaydi;
 * 'consignment' — realizatsiyaga berildi: sotuv hali yakuniy emas,
 *                 sotilmagan tovar qaytib kelishi mumkin.
 *
 * Naqd va o'tkazma buxgalteriya jihatidan bir xil — farqi faqat pul qaysi
 * kanal orqali kelganida, va bu solishtirish (sverka) uchun kerak.
 *
 * Kredit bilan realizatsiyaning farqi shunda: kreditda summa qotib qoladi,
 * realizatsiyada esa qarzni tovar bilan ham yopish mumkin.
 */
export type PaymentType = 'cash' | 'transfer' | 'credit' | 'consignment';

/** Pul kelgan kanal — sotuvda ham, qarz to'lovida ham ishlatiladi. */
export type PaymentMethod = 'cash' | 'transfer';

/** Pul darhol kelmaydigan turlar — qarz yaratiladi. */
export function createsDebt(type: PaymentType): boolean {
  return type === 'credit' || type === 'consignment';
}

/** Pul darhol keladigan turlar — daromad shu zahoti yoziladi. */
export function isImmediatePayment(type: PaymentType): boolean {
  return type === 'cash' || type === 'transfer';
}

/**
 * 'sale' — mijozga sotuv (ombor kamayadi);
 * 'purchase' — yetkazib beruvchidan kirim (ombor ko'payadi, TZ §4 «Men qarzdorman»).
 */
export type InvoiceKind = 'sale' | 'purchase';

export interface Invoice {
  id: string;
  number: number;
  kind: InvoiceKind;
  /** Sotuvda — mijoz, kirimda — yetkazib beruvchi. */
  customer: string;
  items: InvoiceItem[];
  total: number;
  paymentType: PaymentType;
  /** YYYY-MM-DD */
  date: string;
  createdAt: string;
}

// ===== TOVAR QAYTARISH (realizatsiya) =====
/**
 * Realizatsiyaga berilgan tovarning sotilmay qaytgan qismi.
 *
 * Effekti: ombor to'ladi va qarz shu summaga kamayadi. Ya'ni qarz pul bilan
 * ham, tovar bilan ham yopilishi mumkin — realizatsiyani kreditdan ajratib
 * turadigan asosiy narsa shu.
 */
export interface GoodsReturn {
  id: string;
  invoiceId: string;
  debtId: string;
  items: InvoiceItem[];
  total: number;
  date: string;
  createdAt: string;
}

// ===== QARZLAR (TZ §4) =====
/** 'owed' — menga qarzdor (mijoz); 'owe' — men qarzdorman (yetkazib beruvchi). */
export type DebtDirection = 'owed' | 'owe';
export type DebtStatus = 'open' | 'closed';

export interface Debt {
  id: string;
  direction: DebtDirection;
  person: string;
  /** Kredit sotuvdan kelgan bo'lsa — manba nakladnoy. */
  invoiceId: string | null;
  note: string;
  /**
   * Asl summa hech qachon o'zgarmaydi — eski modelda `amount` to'g'ridan-to'g'ri
   * kamaytirilardi va «qancha qarz olingan edi» ma'lumoti yo'qolardi.
   */
  originalAmount: number;
  remainingAmount: number;
  status: DebtStatus;
  archived: 0 | 1;
  date: string;
  closedAt: string | null;
  createdAt: string;
}

export interface DebtPayment {
  id: string;
  debtId: string;
  amount: number;
  /** Pul qaysi kanal orqali keldi — sverka uchun. */
  method: PaymentMethod;
  date: string;
  createdAt: string;
}

// ===== DAROMAD / XARAJAT (TZ §6) =====
/**
 * 'sale' — naqd sotuv; 'debt_payment' — kredit qarzning to'lovi;
 * 'manual' — qo'lda kiritilgan. Kredit sotuvning o'zi daromad yaratmaydi.
 */
export type IncomeSource = 'manual' | 'sale' | 'debt_payment';

export interface Income {
  id: string;
  description: string;
  amount: number;
  date: string;
  /**
   * TZ da daromad uchun kategoriya talab qilinmagan, lekin mavjud
   * «Отчёт» bo'limi kategoriya kesimini ko'rsatadi — funksiyani
   * yo'qotmaslik uchun saqlandi.
   */
  category: string;
  source: IncomeSource;
  /** Pul qaysi kanal orqali keldi — naqd yoki o'tkazma. */
  method: PaymentMethod;
  /** invoiceId yoki debtPaymentId — manbaga qaytish uchun. */
  refId: string | null;
  createdAt: string;
}

export interface Expense {
  id: string;
  description: string;
  amount: number;
  date: string;
  category: string;
  createdAt: string;
}

// ===== BYUDJETLAR =====
// TZ da byudjet moduli yo'q, lekin mavjud ilovada bor va foydalanuvchida
// ma'lumot bo'lishi mumkin. Migratsiyada yo'qotmaslik uchun saqlab qolindi.
export interface Budget {
  id: string;
  category: string;
  limit: number;
  /** YYYY-MM */
  month: string;
  createdAt: string;
}

// ===== VAZIFALAR (TZ §10) =====
export type TaskPriority = 'low' | 'normal' | 'high';
export type TaskStatus = 'open' | 'done';

export interface Task {
  id: string;
  title: string;
  description: string;
  /** ISO datetime — TZ sana emas, sana+vaqt talab qiladi. */
  dueAt: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  archived: 0 | 1;
  completedAt: string | null;
  createdAt: string;
}

// ===== MAQSADLAR (TZ §11) =====
export type GoalStatus = 'active' | 'done';

export interface Goal {
  id: string;
  name: string;
  description: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string | null;
  /** Har daromaddan avtomatik ajratiladigan foiz. 0 = o'chirilgan. */
  autoFundPercent: number;
  status: GoalStatus;
  archived: 0 | 1;
  completedAt: string | null;
  createdAt: string;
}

export interface GoalContribution {
  id: string;
  goalId: string;
  amount: number;
  date: string;
  source: 'manual' | 'auto';
  createdAt: string;
}

// ===== SOZLAMALAR (TZ §8, §9) =====
export const NOTIFY_KEYS = [
  'productSaved',
  'productUpdated',
  'sale',
  'invoice',
  'debtPaid',
  'paymentReceived',
  'backup',
  'task',
  'goal',
] as const;
export type NotifyKey = (typeof NOTIFY_KEYS)[number];

export type NotifyPrefs = Record<NotifyKey, boolean>;

export function defaultNotifyPrefs(): NotifyPrefs {
  return Object.fromEntries(NOTIFY_KEYS.map((k) => [k, true])) as NotifyPrefs;
}

export interface Settings {
  /** Yagona qator — har doim 'app'. */
  id: 'app';
  passwordHash: string;
  passwordSalt: string;
  pinHash: string | null;
  pinSalt: string | null;
  /**
   * Default parol (8088) hali o'zgartirilmagan — birinchi kirishda
   * majburiy o'zgartirish ekrani chiqadi.
   */
  mustChangePassword: 0 | 1;
  /**
   * Ketma-ket muvaffaqiyatsiz urinishlar. Bazada saqlanadi (xotirada emas),
   * aks holda sahifani yangilash bloklashni bekor qilardi.
   */
  failedAttempts: number;
  /** ISO vaqt — shu paytgacha kirish bloklangan. null = blok yo'q. */
  lockedUntil: string | null;
  notifications: NotifyPrefs;
  pushSubscription: string | null;
  lastBackupAt: string | null;
  updatedAt: string;
}

// ===== ID GENERATSIYA =====
export function newId(): string {
  // randomUUID faqat secure context'da (HTTPS/localhost) mavjud.
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 11);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

// ===== DEXIE =====
export class ImranDB extends Dexie {
  products!: Table<Product, string>;
  invoices!: Table<Invoice, string>;
  returns!: Table<GoodsReturn, string>;
  debts!: Table<Debt, string>;
  debtPayments!: Table<DebtPayment, string>;
  incomes!: Table<Income, string>;
  expenses!: Table<Expense, string>;
  budgets!: Table<Budget, string>;
  tasks!: Table<Task, string>;
  goals!: Table<Goal, string>;
  goalContributions!: Table<GoalContribution, string>;
  settings!: Table<Settings, string>;

  constructor() {
    super('imran_okna');

    this.version(1).stores({
      // nameLower — qidiruv (startsWithIgnoreCase o'rniga aniq prefiks);
      // [archived+quantity] — kassadagi «faqat omborda bor» filtri.
      products: 'id, nameLower, archived, quantity, [archived+quantity]',
      invoices: 'id, number, kind, date, customer, paymentType, [kind+number]',
      debts: 'id, direction, status, archived, person, date, invoiceId, [direction+status], [direction+archived]',
      debtPayments: 'id, debtId, date',
      incomes: 'id, date, source, refId, category',
      expenses: 'id, date, category',
      budgets: 'id, month, category',
      tasks: 'id, status, archived, dueAt, priority, [status+archived]',
      goals: 'id, status, archived, [status+archived]',
      goalContributions: 'id, goalId, date',
      settings: 'id',
    });

    // v2 — realizatsiya: sotilmay qaytgan tovar jadvali.
    // Mavjud bazalarda yangi jadval qo'shiladi, qolgani tegilmaydi.
    this.version(2).stores({
      returns: 'id, invoiceId, debtId, date',
    });

    // v3 — to'lov kanali (naqd / o'tkazma). Eski to'lovlar naqd deb
    // belgilanadi: o'tkazma tanlovi bo'lmagan paytda ular naqd edi.
    this.version(3)
      .stores({
        debtPayments: 'id, debtId, date, method',
        incomes: 'id, date, source, refId, category, method',
      })
      .upgrade(async (tx) => {
        await tx.table('debtPayments').toCollection().modify((p: DebtPayment) => {
          p.method = 'cash';
        });
        await tx.table('incomes').toCollection().modify((i: Income) => {
          i.method = 'cash';
        });
      });
  }
}

export const idb = new ImranDB();
