// Faza 0 biznes qoidalarini tekshiruvchi smoke-test.
//
// Ishga tushirish: npm run smoke
//
// Brauzersiz ishlaydi: IndexedDB o'rniga fake-indexeddb, WebCrypto —
// Node'ning o'z `crypto` moduli.

import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';

// Repo'lar `crypto.subtle` va `localStorage` ni kutadi — Node'da ular yo'q.
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(),
  },
  configurable: true,
});

const { idb } = await import('../src/db/schema');
const products = await import('../src/db/repo/products');
const invoices = await import('../src/db/repo/invoices');
const debts = await import('../src/db/repo/debts');
const finance = await import('../src/db/repo/finance');
const goals = await import('../src/db/repo/goals');
const settings = await import('../src/db/repo/settings');
const { runMigration } = await import('../src/db/migrate');

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function eq(name: string, actual: unknown, expected: unknown) {
  check(name, Object.is(actual, expected), `ожидалось ${String(expected)}, получено ${String(actual)}`);
}

async function sumIncomes(): Promise<number> {
  return (await idb.incomes.toArray()).reduce((s, i) => s + i.amount, 0);
}

// ─────────────────────────────────────────────────────────────
console.log('\n1. Migratsiya: eski localStorage → IndexedDB');

localStorage.setItem('fintracker_db', JSON.stringify({
  transactions: [
    { id: 't1', type: 'income', amount: 5000, category: 'Касса', description: 'Накладная №1 — Иван', date: '2026-06-01', createdAt: '2026-06-01T10:00:00Z' },
    { id: 't2', type: 'expense', amount: 1200, category: 'Транспорт', description: 'Бензин', date: '2026-06-02', createdAt: '2026-06-02T10:00:00Z' },
  ],
  invoices: [
    { id: 'i1', number: 1, customer: 'Иван', items: [{ name: 'Окно', qty: 1, price: 5000 }], total: 5000, date: '2026-06-01', createdAt: '2026-06-01T10:00:00Z' },
  ],
  debts: [{ id: 'd1', direction: 'owed', person: 'Пётр', amount: 3000, note: '', date: '2026-06-03', paid: false, createdAt: '2026-06-03T10:00:00Z' }],
  goals: [{ id: 'g1', name: 'Станок', targetAmount: 100000, currentAmount: 20000, deadline: '2026-12-31', createdAt: '2026-05-01T10:00:00Z' }],
  tasks: [{ id: 'k1', title: 'Позвонить', description: '', completed: false, createdAt: '2026-06-01T10:00:00Z', dueDate: '2026-07-30' }],
  budgets: [{ id: 'b1', category: 'Еда', limit: 10000, month: '2026-06', createdAt: '2026-06-01T10:00:00Z' }],
  settings: { password: 'secret42' },
}));

const report = await runMigration();
check('migratsiya bajarildi', report.ran);
eq('daromadlar ko\'chdi', report.incomes, 1);
eq('xarajatlar ko\'chdi', report.expenses, 1);
eq('nakladnoylar ko\'chdi', report.invoices, 1);
eq('qarzlar ko\'chdi', report.debts, 1);

const migratedIncome = (await idb.incomes.toArray())[0];
eq('«Касса» daromadi nakladnoyga bog\'landi', migratedIncome.source, 'sale');
eq('refId to\'g\'ri', migratedIncome.refId, 'i1');

const migratedTask = (await idb.tasks.toArray())[0];
check('vazifa muddati datetime\'ga aylandi', migratedTask.dueAt !== null && migratedTask.dueAt.includes('T'));

const migratedDebt = (await idb.debts.toArray())[0];
eq('qarzning asl summasi saqlandi', migratedDebt.originalAmount, 3000);
eq('qarz qoldig\'i to\'g\'ri', migratedDebt.remainingAmount, 3000);

// Eski localStorage o'chirilmasligi kerak.
check('eski localStorage saqlanib qoldi', localStorage.getItem('fintracker_db') !== null);

// Parol hash bo'ldimi
const s = await settings.getSettings();
check('parol ochiq matnda emas', !JSON.stringify(s).includes('secret42'));
const login = await settings.verifyPassword('secret42');
check('eski parol bilan kirish ishlaydi', login.ok);
eq('mustChangePassword o\'chirilgan (parol default emas)', s.mustChangePassword, 0);

// Migratsiya idempotent
const second = await runMigration();
check('takroriy migratsiya ishlamaydi', !second.ran);

// ─────────────────────────────────────────────────────────────
console.log('\n2. Ombor va naqd sotuv');

const okno = await products.createProduct({
  name: 'Окно ПВХ 1200×1400', unit: 'шт', purchasePrice: 8000, salePrice: 12000, quantity: 10,
});
const otkos = await products.createProduct({
  name: 'Откос пластиковый', unit: 'м', purchasePrice: 200, salePrice: 450, quantity: 0,
});

const found = await products.searchProducts('окно');
eq('qidiruv topdi', found.length, 1);

const inStock = await products.searchProducts('о', { onlyInStock: true });
check('qoldig\'i 0 bo\'lgan mahsulot chiqmaydi', !inStock.some((p) => p.id === otkos.id));
const withZero = await products.searchProducts('о', { onlyInStock: false });
check('onlyInStock=false bo\'lsa chiqadi', withZero.some((p) => p.id === otkos.id));

const incomeBefore = await sumIncomes();
const cashSale = await invoices.createSale({
  customer: 'Алексей',
  items: [{ productId: okno.id, name: okno.name, unit: 'шт', qty: 2, price: 12000, purchasePrice: 8000 }],
  paymentType: 'cash',
  date: '2026-07-10',
});
eq('nakladnoy summasi', cashSale.invoice.total, 24000);
eq('ombor kamaydi', (await products.getProduct(okno.id))!.quantity, 8);
eq('naqd sotuvda daromad yozildi', (await sumIncomes()) - incomeBefore, 24000);
eq('qarz yaratilmadi', (await idb.debts.where('invoiceId').equals(cashSale.invoice.id).count()), 0);

// ─────────────────────────────────────────────────────────────
console.log('\n3. Kredit sotuv — daromad TO\'LOVDA yoziladi');

const beforeCredit = await sumIncomes();
const creditSale = await invoices.createSale({
  customer: 'Марина',
  items: [{ productId: okno.id, name: okno.name, unit: 'шт', qty: 3, price: 12000, purchasePrice: 8000 }],
  paymentType: 'credit',
  date: '2026-07-11',
});
eq('kredit sotuvda daromad YOZILMADI', await sumIncomes(), beforeCredit);
eq('ombor baribir kamaydi', (await products.getProduct(okno.id))!.quantity, 5);

const creditDebt = (await idb.debts.where('invoiceId').equals(creditSale.invoice.id).toArray())[0];
check('qarz yaratildi', creditDebt !== undefined);
eq('qarz yo\'nalishi', creditDebt.direction, 'owed');
eq('qarz summasi', creditDebt.originalAmount, 36000);

// Mijoz ismisiz kredit sotuv rad etilishi kerak
let rejected = false;
try {
  await invoices.createSale({
    customer: '  ',
    items: [{ productId: okno.id, name: okno.name, unit: 'шт', qty: 1, price: 12000, purchasePrice: 8000 }],
    paymentType: 'credit',
  });
} catch { rejected = true; }
check('ismsiz kredit sotuv rad etildi', rejected);

// ─────────────────────────────────────────────────────────────
console.log('\n4. Qarzni qisman va to\'liq to\'lash');

const beforePartial = await sumIncomes();
const partial = await debts.payDebt(creditDebt.id, 10000, '2026-07-15');
eq('qoldiq kamaydi', partial.remaining, 26000);
check('qarz hali ochiq', !partial.closed);
eq('to\'lov daromad yaratdi', (await sumIncomes()) - beforePartial, 10000);

const afterPartial = await debts.getDebt(creditDebt.id);
eq('asl summa o\'zgarmadi', afterPartial!.originalAmount, 36000);

const full = await debts.payDebtInFull(creditDebt.id, '2026-07-20');
check('qarz yopildi', full.closed);
eq('qoldiq nol', full.remaining, 0);
eq('qarz statusi', (await debts.getDebt(creditDebt.id))!.status, 'closed');
eq('jami daromad = 36000 qo\'shildi', (await sumIncomes()) - beforePartial, 36000);

// Yopilgan qarzga qayta to'lov rad etilishi kerak
let payRejected = false;
try { await debts.payDebt(creditDebt.id, 100); } catch { payRejected = true; }
check('yopilgan qarzga to\'lov rad etildi', payRejected);

// ─────────────────────────────────────────────────────────────
console.log('\n5. Yetkazib beruvchi qarzi — daromad ham, xarajat ham yozilmaydi');

const beforePurchase = await sumIncomes();
const expensesBefore = (await idb.expenses.count());

const purchase = await invoices.createPurchase({
  supplier: 'ООО Профиль',
  items: [{ productId: okno.id, name: okno.name, unit: 'шт', qty: 20, price: 8000, purchasePrice: 8000 }],
  paymentType: 'credit',
  date: '2026-07-12',
});
eq('kirimda ombor oshdi', (await products.getProduct(okno.id))!.quantity, 25);

const supplierDebt = (await idb.debts.where('invoiceId').equals(purchase.id).toArray())[0];
eq('«Я должен» qarzi yaratildi', supplierDebt.direction, 'owe');

await debts.payDebt(supplierDebt.id, 50000, '2026-07-25');
eq('yetkazib beruvchiga to\'lov daromad yaratmadi', await sumIncomes(), beforePurchase);
eq('xarajat ham yaratmadi (COGS ikki marta hisoblanmasin)', await idb.expenses.count(), expensesBefore);

// ─────────────────────────────────────────────────────────────
console.log('\n6. Maqsadga daromaddan avtomatik to\'ldirish');

const goal = await goals.createGoal({ name: 'Новый станок', targetAmount: 10000, autoFundPercent: 10 });
await finance.addIncome({ description: 'Разовая работа', amount: 50000, date: '2026-07-20' });

const afterAuto = await goals.getGoal(goal.id);
eq('10% avtomatik qo\'shildi', afterAuto!.currentAmount, 5000);

// Maqsad summasidan oshib ketmasligi kerak
const res = await goals.contributeToGoal(goal.id, 999999, 'manual');
check('maqsad bajarildi deb belgilandi', res.justCompleted);
eq('yig\'ilgan summa maqsaddan oshmadi', (await goals.getGoal(goal.id))!.currentAmount, 10000);

// ─────────────────────────────────────────────────────────────
console.log('\n7. Nakladnoyni bekor qilish');

const invBefore = await sumIncomes();
const stockBefore = (await products.getProduct(okno.id))!.quantity;
await invoices.deleteInvoice(cashSale.invoice.id);
eq('ombor tiklandi', (await products.getProduct(okno.id))!.quantity, stockBefore + 2);
eq('daromad bekor qilindi', invBefore - (await sumIncomes()), 24000);

// ─────────────────────────────────────────────────────────────
console.log('\n8. Tizim daromadini qo\'lda o\'chirib bo\'lmaydi');

const saleIncome = (await idb.incomes.toArray()).find((i) => i.source === 'debt_payment');
let blocked = false;
try { await finance.deleteIncome(saleIncome!.id); } catch { blocked = true; }
check('sotuv/to\'lov daromadi himoyalangan', blocked);

// ─────────────────────────────────────────────────────────────
console.log('\n9. Parol va bloklash');

await settings.changePassword('secret42', 'newpass99');
check('yangi parol ishlaydi', (await settings.verifyPassword('newpass99')).ok);

let lastResult = await settings.verifyPassword('wrong');
for (let i = 0; i < 4; i++) lastResult = await settings.verifyPassword('wrong');
check('5 urinishdan keyin bloklandi', !lastResult.ok && lastResult.reason === 'locked');
const lockedTry = await settings.verifyPassword('newpass99');
check('blok paytida to\'g\'ri parol ham o\'tmaydi', !lockedTry.ok);

// ─────────────────────────────────────────────────────────────
console.log('\n10. Excel import — ustunlarni nomi bo\'yicha topish');

const XLSX = await import('xlsx');
const { parseProductsFile } = await import('../src/lib/excel');

/** Berilgan jadvaldan File yasaydi (Node'da File global mavjud). */
function makeXlsx(rows: unknown[][], sheetName = 'Лист1'): File {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheetName);
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new File([buf], 'test.xlsx');
}

// Ustunlar tartibi boshqacha, sarlavha 3-qatorda, narxlarda probel va valyuta.
const messy = makeXlsx([
  ['ООО Профиль', '', '', '', ''],
  ['', '', '', '', ''],
  ['Ед. изм.', 'Количество', 'Наименование', 'Цена продажи', 'Цена закупки'],
  ['шт', '10', 'Окно ПВХ', '12 000 ₽', '8000'],
  ['м2', '25,5', 'Стеклопакет', '3 200,50', '2 100'],
  ['', '', '', '', ''],
  ['метр', '100', 'Уплотнитель', '90', '40'],
]);

const parsed = await parseProductsFile(messy);
check('sarlavha 3-qatordan topildi', !parsed.headerMissing);
eq('3 ta qator o\'qildi', parsed.rows.length, 3);

const okno2 = parsed.rows.find((r) => r.name === 'Окно ПВХ')!;
eq('probel va ₽ tozalandi', okno2.salePrice, 12000);
eq('xarid narxi o\'qildi', okno2.purchasePrice, 8000);
eq('birlik normallashdi', okno2.unit, 'шт');

const steklo = parsed.rows.find((r) => r.name === 'Стеклопакет')!;
eq('vergul kasr sifatida o\'qildi', steklo.salePrice, 3200.5);
eq('miqdor kasr bilan', steklo.quantity, 25.5);
eq('«м2» → «м²»', steklo.unit, 'м²');

const uplot = parsed.rows.find((r) => r.name === 'Уплотнитель')!;
eq('«метр» → «м»', uplot.unit, 'м');

// «Цена продажи» yo'q, «Цена за единицу» bor
const altHeader = makeXlsx([
  ['Товар', 'Цена за единицу', 'Ед'],
  ['Ручка оконная', '350', 'шт'],
]);
const altParsed = await parseProductsFile(altHeader);
eq('«Цена за единицу» sotuv narxi sifatida ishlatildi', altParsed.rows[0]?.salePrice, 350);

// Sarlavhasiz fayl
const noHeader = makeXlsx([['абв', 'где'], ['1', '2']]);
const noHeaderParsed = await parseProductsFile(noHeader);
check('sarlavhasiz fayl aniqlandi', noHeaderParsed.headerMissing);

// ─────────────────────────────────────────────────────────────
console.log('\n11. Import rejasi va qo\'llash');

const importPlan = await products.planImport([
  { name: 'Окно ПВХ 1200×1400', unit: 'шт', purchasePrice: 8500, salePrice: 13000, quantity: 30 },
  { name: 'Совершенно новый товар', unit: 'м', purchasePrice: 10, salePrice: 25, quantity: 500 },
  { name: '', unit: 'шт', purchasePrice: 0, salePrice: 100, quantity: 1 },
  { name: 'Плохая цена', unit: 'шт', purchasePrice: 0, salePrice: -5, quantity: 1 },
  { name: 'Дубль', unit: 'шт', purchasePrice: 0, salePrice: 10, quantity: 1 },
  { name: 'дубль', unit: 'шт', purchasePrice: 0, salePrice: 20, quantity: 2 },
]);
eq('mavjud tovar yangilanadi deb belgilandi', importPlan.updated.length, 1);
eq('yangi tovarlar', importPlan.created.length, 2);
eq('xato qatorlar', importPlan.invalid.length, 3);
check(
  'dublikat sabab bilan belgilandi',
  importPlan.invalid.some((x) => x.reason === 'Дубликат в файле'),
);

const applied = await products.applyImport(importPlan);
eq('yangilangan', applied.updated, 1);
const reimported = await products.findByName('Окно ПВХ 1200×1400');
eq('narx fayldan yangilandi', reimported!.salePrice, 13000);
eq('qoldiq fayldan yangilandi', reimported!.quantity, 30);

// ─────────────────────────────────────────────────────────────
console.log('\n12. Kassa qidiruvi — nomi boshidan mos kelgani oldinda');

await products.createProduct({ name: 'Профиль угловой', unit: 'м', salePrice: 300, quantity: 5 });
await products.createProduct({ name: 'Уголок для профиля', unit: 'шт', salePrice: 50, quantity: 5 });

const ranked = await products.searchProducts('профил');
check('ikkalasi ham topildi', ranked.length >= 2);
eq('boshidan mos kelgani birinchi', ranked[0].name, 'Профиль угловой');

// ─────────────────────────────────────────────────────────────
console.log('\n13. To\'lovni bekor qilish');

const revertProduct = await products.createProduct({
  name: 'Товар для отмены', unit: 'шт', purchasePrice: 100, salePrice: 300, quantity: 10,
});
const revertSale = await invoices.createSale({
  customer: 'Тестовый клиент',
  items: [{ productId: revertProduct.id, name: revertProduct.name, unit: 'шт', qty: 2, price: 300, purchasePrice: 100 }],
  paymentType: 'credit',
  date: '2026-07-28',
});
const revertDebt = (await idb.debts.where('invoiceId').equals(revertSale.invoice.id).toArray())[0];

const beforeRevert = await sumIncomes();
await debts.payDebt(revertDebt.id, 250, '2026-07-28');
eq('to\'lov daromad yaratdi', (await sumIncomes()) - beforeRevert, 250);
eq('qoldiq kamaydi', (await debts.getDebt(revertDebt.id))!.remainingAmount, 350);

const paymentToRevert = (await debts.listPayments(revertDebt.id))[0];
await debts.revertPayment(paymentToRevert.id);
eq('bekor qilingach daromad qaytdi', await sumIncomes(), beforeRevert);
eq('qarz qoldig\'i tiklandi', (await debts.getDebt(revertDebt.id))!.remainingAmount, 600);
eq('qarz yana ochiq', (await debts.getDebt(revertDebt.id))!.status, 'open');
eq('to\'lov yozuvi o\'chdi', (await debts.listPayments(revertDebt.id)).length, 0);

// To'liq to'langan qarzni bekor qilish
await debts.payDebtInFull(revertDebt.id, '2026-07-28');
eq('qarz yopildi', (await debts.getDebt(revertDebt.id))!.status, 'closed');
const fullPayment = (await debts.listPayments(revertDebt.id))[0];
await debts.revertPayment(fullPayment.id);
eq('yopilgan qarz qayta ochildi', (await debts.getDebt(revertDebt.id))!.status, 'open');

// ─────────────────────────────────────────────────────────────
console.log('\n14. Naqd kirim — qarz yaratmaydi, ombor oshadi');

const cashPurchaseProduct = await products.createProduct({
  name: 'Товар для наличного прихода', unit: 'шт', purchasePrice: 0, salePrice: 500, quantity: 0,
});
const debtsBeforeCash = await idb.debts.count();
const expensesBeforeCash = await idb.expenses.count();

await invoices.createPurchase({
  supplier: 'Наличный поставщик',
  items: [{
    productId: cashPurchaseProduct.id, name: cashPurchaseProduct.name,
    unit: 'шт', qty: 40, price: 250, purchasePrice: 250,
  }],
  paymentType: 'cash',
  date: '2026-07-28',
});

eq('naqd kirimda qarz yaratilmadi', await idb.debts.count(), debtsBeforeCash);
eq('naqd kirimda xarajat yozilmadi', await idb.expenses.count(), expensesBeforeCash);
eq('ombor oshdi', (await products.getProduct(cashPurchaseProduct.id))!.quantity, 40);
eq(
  'xarid narxi katalogda yangilandi',
  (await products.getProduct(cashPurchaseProduct.id))!.purchasePrice,
  250,
);

// ─────────────────────────────────────────────────────────────
console.log('\n15. Xarajatni tahrirlash');

const exp = await finance.addExpense({
  description: 'Бензин', amount: 3000, date: '2026-07-05', category: 'Транспорт',
});
await finance.updateExpense(exp.id, { amount: 3500, description: 'Бензин и мойка' });
const updatedExp = await idb.expenses.get(exp.id);
eq('summa yangilandi', updatedExp!.amount, 3500);
eq('tavsif yangilandi', updatedExp!.description, 'Бензин и мойка');
eq('kategoriya o\'zgarmadi', updatedExp!.category, 'Транспорт');

let badUpdate = false;
try { await finance.updateExpense(exp.id, { amount: -10 }); } catch { badUpdate = true; }
check('manfiy summa rad etildi', badUpdate);

// Sana bo'sh bo'lsa bugungi kun (TZ: sana ixtiyoriy)
const noDate = await finance.addExpense({ description: 'Без даты', amount: 100 });
eq('sana bo\'sh bo\'lsa bugun qo\'yildi', noDate.date, new Date().toISOString().slice(0, 10));

// ─────────────────────────────────────────────────────────────
console.log('\n16. Analitika — sof funksiyalar, qo\'lda hisoblangan misol');

const analytics = await import('../src/lib/analytics');

// Nazorat misoli:
//   IYUL  — naqd sotuv 24 000 (tannarx 16 000), kredit sotuv 36 000 (tannarx 24 000),
//           xarajat 5 000, tovar sotib olish 50 000
//   AVGUST — kredit qarzdan 12 000 to'lov keldi (nakladnoyning 1/3 qismi)
const inv = (over: Record<string, unknown>) => ({
  id: 'i', number: 1, kind: 'sale' as const, customer: 'X', items: [],
  total: 0, paymentType: 'cash' as const, date: '2026-07-01',
  createdAt: '2026-07-01T10:00:00.000Z', ...over,
});

const fixture = {
  invoices: [
    inv({
      id: 'cash1', number: 1, total: 24000, paymentType: 'cash', date: '2026-07-05',
      createdAt: '2026-07-05T11:30:00.000Z',
      items: [{ productId: 'p1', name: 'Окно', unit: 'шт' as const, qty: 2, price: 12000, purchasePrice: 8000 }],
    }),
    inv({
      id: 'cred1', number: 2, total: 36000, paymentType: 'credit', date: '2026-07-20',
      createdAt: '2026-07-20T15:45:00.000Z',
      items: [{ productId: 'p1', name: 'Окно', unit: 'шт' as const, qty: 3, price: 12000, purchasePrice: 8000 }],
    }),
    inv({
      id: 'purch1', number: 1, kind: 'purchase', total: 50000, paymentType: 'credit',
      date: '2026-07-02', createdAt: '2026-07-02T09:00:00.000Z',
      items: [{ productId: 'p1', name: 'Окно', unit: 'шт' as const, qty: 10, price: 5000, purchasePrice: 5000 }],
    }),
  ],
  incomes: [
    { id: 'in1', description: 'Продажа', amount: 24000, date: '2026-07-05', category: 'Касса', method: 'cash' as const, source: 'sale' as const, refId: 'cash1', createdAt: '2026-07-05T11:30:00.000Z' },
    { id: 'in2', description: 'Оплата долга', amount: 12000, date: '2026-08-10', category: 'Касса', method: 'transfer' as const, source: 'debt_payment' as const, refId: 'pay1', createdAt: '2026-08-10T14:00:00.000Z' },
  ],
  expenses: [
    { id: 'e1', description: 'Аренда', amount: 5000, date: '2026-07-15', category: 'Жильё', createdAt: '2026-07-15T12:00:00.000Z' },
  ],
  debts: [
    { id: 'd1', direction: 'owed' as const, person: 'Марина', invoiceId: 'cred1', note: '', originalAmount: 36000, remainingAmount: 24000, status: 'open' as const, archived: 0 as const, date: '2026-07-20', closedAt: null, createdAt: '2026-07-20T15:45:00.000Z' },
  ],
  payments: [
    { id: 'pay1', debtId: 'd1', amount: 12000, method: 'transfer' as const, date: '2026-08-10', createdAt: '2026-08-10T14:00:00.000Z' },
  ],
};

const metrics = analytics.monthlyMetrics(fixture);
const july = metrics.find((m) => m.month === '2026-07')!;
const august = metrics.find((m) => m.month === '2026-08')!;

eq('iyul: savdo hajmi 24000+36000', july.sales, 60000);
eq('iyul: tushum faqat naqd sotuvdan', july.revenue, 24000);
eq('iyul: tannarx faqat naqd sotuvdan', july.cogs, 16000);
eq('iyul: kreditga berilgan', july.creditGiven, 36000);
eq('iyul: xarajat', july.expenses, 5000);
eq('iyul: tovar sotib olish alohida', july.purchases, 50000);
// 24000 − 16000 − 5000 = 3000 (50 000 lik xarid foydaga ta'sir qilmaydi)
eq('iyul: sof foyda', july.netProfit, 3000);

// To'lov nakladnoyning 1/3 qismi → tannarx ham 1/3: 24000 / 3 = 8000
eq('avgust: tushum', august.revenue, 12000);
eq('avgust: tannarx proporsional', august.cogs, 8000);
eq('avgust: sof foyda', august.netProfit, 4000);
eq('avgust: savdo yo\'q (nakladnoy iyulda edi)', august.sales, 0);

const sum = analytics.summarize(metrics);
eq('eng yaxshi oy — avgust', sum.bestMonth?.month, '2026-08');
eq('eng yomon oy — iyul', sum.worstMonth?.month, '2026-07');
// (4000 − 3000) / 3000 = 33.3%
check(
  'o\'sish dinamikasi ≈ +33%',
  Math.abs((sum.growthPercent ?? 0) - 33.333) < 0.1,
  `olindi ${sum.growthPercent}`,
);
eq('jami sof foyda', sum.totals.netProfit, 7000);
// Yalpi foyda 36000 − 24000 = 12000; tushum 36000 → 33.3%
check(
  'o\'rtacha marja ≈ 33%',
  Math.abs((sum.marginPercent ?? 0) - 33.333) < 0.1,
  `olindi ${sum.marginPercent}`,
);

// ─────────────────────────────────────────────────────────────
console.log('\n17. Davr bo\'yicha hisobot — sana va daqiqagacha vaqt');

const byDate = analytics.periodReport(fixture, {
  from: '2026-07-01T00:00:00.000Z',
  to: '2026-07-31T23:59:59.000Z',
  mode: 'date',
});
eq('sana rejimi: iyul tushumi', byDate.revenue, 24000);
eq('sana rejimi: sotuvlar soni', byDate.salesCount, 2);
eq('sana rejimi: sof foyda', byDate.netProfit, 3000);

// Daqiqagacha: 5-iyul 11:00–12:00 oralig'ida faqat naqd sotuv (11:30)
const byTime = analytics.periodReport(fixture, {
  from: '2026-07-05T11:00:00.000Z',
  to: '2026-07-05T12:00:00.000Z',
  mode: 'time',
});
eq('vaqt rejimi: faqat bitta sotuv', byTime.salesCount, 1);
eq('vaqt rejimi: tushum', byTime.revenue, 24000);
eq('vaqt rejimi: xarajat kirmadi', byTime.expenses, 0);

// Bir daqiqa oldin tugaydigan oraliq — hech narsa tushmasligi kerak
const byTimeEmpty = analytics.periodReport(fixture, {
  from: '2026-07-05T11:00:00.000Z',
  to: '2026-07-05T11:29:00.000Z',
  mode: 'time',
});
eq('vaqt rejimi: chegara aniq ishlaydi', byTimeEmpty.salesCount, 0);

// ─────────────────────────────────────────────────────────────
console.log('\n18. Tavsiyalar');

const tipProducts = [
  { id: 'p1', name: 'Убыточное окно', nameLower: 'убыточное окно', unit: 'шт' as const, purchasePrice: 10000, salePrice: 9000, quantity: 5, archived: 0 as const, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
  { id: 'p2', name: 'Залежавшийся откос', nameLower: 'залежавшийся откос', unit: 'м' as const, purchasePrice: 500, salePrice: 900, quantity: 100, archived: 0 as const, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
];

// Qarz 20-iyulda ochilgan. 15-avgustda u 26 kunlik — hali «kechikkan» emas.
const tipsEarly = analytics.buildTips({
  ...fixture,
  products: tipProducts,
  summary: sum,
  now: new Date('2026-08-15T00:00:00.000Z'),
});
check('26 kunlik qarz hali kechikkan emas', !tipsEarly.some((t) => t.kind === 'debt'));

// 1-sentyabrda o'sha qarz 43 kunlik — endi tavsiya chiqishi kerak.
const tips = analytics.buildTips({
  ...fixture,
  products: tipProducts,
  summary: sum,
  now: new Date('2026-09-01T00:00:00.000Z'),
});

check('tavsiyalar chiqdi', tips.length > 0);
check(
  'zarariga sotilayotgan tovar aniqlandi',
  tips.some((t) => t.title.includes('убыток')),
);
check(
  'muzlab qolgan ombor aniqlandi',
  tips.some((t) => t.kind === 'stock' && t.title.includes('заморожено')),
);
check(
  '43 kunlik qarz kechikkan deb belgilandi',
  tips.some((t) => t.kind === 'debt'),
);

// Bo'sh bazada yiqilmasligi kerak
const emptyMetrics = analytics.monthlyMetrics({
  invoices: [], incomes: [], expenses: [], debts: [], payments: [],
});
const emptySum = analytics.summarize(emptyMetrics);
eq('bo\'sh baza: oy yo\'q', emptyMetrics.length, 0);
eq('bo\'sh baza: eng yaxshi oy null', emptySum.bestMonth, null);
eq('bo\'sh baza: o\'sish null', emptySum.growthPercent, null);
const emptyTips = analytics.buildTips({
  invoices: [], incomes: [], expenses: [], debts: [], payments: [],
  products: [], summary: emptySum,
});
eq('bo\'sh bazada tavsiya yo\'q', emptyTips.length, 0);

// ─────────────────────────────────────────────────────────────
console.log('\n19. Vazifalar — bosqichli eslatma va arxiv');

const tasksRepo = await import('../src/db/repo/tasks');
await idb.tasks.clear();

const base = new Date('2026-08-10T12:00:00.000Z');
const at = (hoursFromBase: number) =>
  new Date(base.getTime() + hoursFromBase * 3_600_000).toISOString();

const farTask = await tasksRepo.createTask({ title: 'Через 3 дня', dueAt: at(72) });
const dayTask = await tasksRepo.createTask({ title: 'Через 20 часов', dueAt: at(20) });
const hourTask = await tasksRepo.createTask({ title: 'Через 30 минут', dueAt: at(0.5) });
const lateTask = await tasksRepo.createTask({ title: 'Просрочена', dueAt: at(-5) });
await tasksRepo.createTask({ title: 'Без срока' });

const reminders = await tasksRepo.pendingReminders(base);
const stageOf = (id: string) => reminders.find((r) => r.task.id === id)?.stage;

check('3 kundan keyingi vazifa hali eslatilmaydi', stageOf(farTask.id) === undefined);
eq('20 soat qolgan → «bir sutka» bosqichi', stageOf(dayTask.id), 'day');
eq('30 daqiqa qolgan → «bir soat» bosqichi', stageOf(hourTask.id), 'hour');
eq('muddati o\'tgan → «muddat» bosqichi', stageOf(lateTask.id), 'due');
check('muddatsiz vazifa eslatmaga tushmaydi', reminders.length === 3);

// Bir necha soat o'tgach bosqich siljiydi (uch marta emas, bir marta)
const later = await tasksRepo.pendingReminders(new Date(base.getTime() + 19 * 3_600_000));
eq('19 soatdan keyin o\'sha vazifa «bir soat» bosqichiga o\'tdi', stageOfIn(later, dayTask.id), 'hour');

function stageOfIn(list: Awaited<ReturnType<typeof tasksRepo.pendingReminders>>, id: string) {
  return list.find((r) => r.task.id === id)?.stage;
}

// Bajarilgach arxivga
const completed = await tasksRepo.completeTask(hourTask.id);
check('vazifa bajarildi', completed);
const doneTask = await tasksRepo.getTask(hourTask.id);
eq('status done', doneTask!.status, 'done');
eq('arxivga tushdi', doneTask!.archived, 1);
check('bajarilgan vaqt yozildi', doneTask!.completedAt !== null);

eq('faol ro\'yxatda ko\'rinmaydi', (await tasksRepo.listTasks()).some((t) => t.id === hourTask.id), false);
eq('arxivda ko\'rinadi', (await tasksRepo.listTasks({ archived: true })).some((t) => t.id === hourTask.id), true);
check('bajarilgan vazifa eslatmaga tushmaydi', (await tasksRepo.pendingReminders(base)).every((r) => r.task.id !== hourTask.id));

await tasksRepo.reopenTask(hourTask.id);
eq('arxivdan qaytarildi', (await tasksRepo.getTask(hourTask.id))!.archived, 0);
eq('yana ochiq', (await tasksRepo.getTask(hourTask.id))!.status, 'open');

// ─────────────────────────────────────────────────────────────
console.log('\n20. Maqsad prognozi va arxivi');

await idb.goals.clear();
await idb.goalContributions.clear();

const forecastGoal = await goals.createGoal({ name: 'Станок', targetAmount: 100000 });
// 30 kun ichida 4 marta 5000 dan = 20 000 → kuniga ~667 ₽
await goals.contributeToGoal(forecastGoal.id, 5000, 'manual', '2026-07-01');
await goals.contributeToGoal(forecastGoal.id, 5000, 'manual', '2026-07-10');
await goals.contributeToGoal(forecastGoal.id, 5000, 'manual', '2026-07-20');
await goals.contributeToGoal(forecastGoal.id, 5000, 'manual', '2026-07-31');

const withHistory = await goals.getGoal(forecastGoal.id);
const history = await goals.listContributions(forecastGoal.id);
const progress = goals.computeProgress(withHistory!, history);

eq('yig\'ilgan summa', withHistory!.currentAmount, 20000);
eq('qolgan summa', progress.remaining, 80000);
eq('foiz', Math.round(progress.percent), 20);
check('prognoz sanasi hisoblandi', progress.forecastDate !== null);
check('kunlik tezlik musbat', progress.dailyRate > 0);

// Bitta kunda kiritilgan hissa uchun prognoz berilmaydi — trend yo'q
const singleGoal = await goals.createGoal({ name: 'Один взнос', targetAmount: 50000 });
await goals.contributeToGoal(singleGoal.id, 10000, 'manual', '2026-07-15');
const singleProgress = goals.computeProgress(
  (await goals.getGoal(singleGoal.id))!,
  await goals.listContributions(singleGoal.id),
);
eq('bitta kundagi hissa uchun prognoz yo\'q', singleProgress.forecastDate, null);

// Bajarilgan maqsad
await goals.contributeToGoal(singleGoal.id, 40000, 'manual', '2026-07-20');
eq('maqsad bajarildi', (await goals.getGoal(singleGoal.id))!.status, 'done');
await goals.archiveGoal(singleGoal.id);
eq('arxivga tushdi', (await goals.getGoal(singleGoal.id))!.archived, 1);
check(
  'faol ro\'yxatda yo\'q',
  !(await goals.listGoals()).some((g) => g.id === singleGoal.id),
);
check(
  'arxiv ro\'yxatida bor',
  (await goals.listGoals({ archived: true })).some((g) => g.id === singleGoal.id),
);

// Maqsad matni TZ dan aynan olinganini tekshiramiz
check(
  'maqsad matni TZ bilan bir xil',
  goals.GOAL_DONE_MESSAGE.startsWith('Имран! Поздравляю с достижением цели!')
    && goals.GOAL_DONE_MESSAGE.endsWith('Продолжай в том же духе!'),
);

// ─────────────────────────────────────────────────────────────
console.log('\n21. Realizatsiya — tovar qaytishi bilan');

const returnsRepo = await import('../src/db/repo/returns');

const realProduct = await products.createProduct({
  name: 'Окно на реализацию', unit: 'шт', purchasePrice: 8000, salePrice: 12000, quantity: 10,
});

const incomeBeforeReal = await sumIncomes();
const realSale = await invoices.createSale({
  customer: 'Партнёр Сергей',
  items: [{
    productId: realProduct.id, name: realProduct.name,
    unit: 'шт', qty: 10, price: 12000, purchasePrice: 8000,
  }],
  paymentType: 'consignment',
  date: '2026-07-25',
});

eq('nakladnoy turi', realSale.invoice.paymentType, 'consignment');
eq('ombor kamaydi', (await products.getProduct(realProduct.id))!.quantity, 0);
eq('daromad yozilmadi', await sumIncomes(), incomeBeforeReal);

const realDebt = (await idb.debts.where('invoiceId').equals(realSale.invoice.id).toArray())[0];
eq('qarz yaratildi', realDebt.originalAmount, 120000);
eq('qarz yo\'nalishi', realDebt.direction, 'owed');

// Ismsiz realizatsiya rad etilishi kerak
let realRejected = false;
try {
  await invoices.createSale({
    customer: '   ',
    items: [{ productId: realProduct.id, name: 'x', unit: 'шт', qty: 1, price: 1, purchasePrice: 0 }],
    paymentType: 'consignment',
  });
} catch { realRejected = true; }
check('ismsiz realizatsiya rad etildi', realRejected);

// ── Qaytarish
const canReturn = await returnsRepo.returnableItems(realSale.invoice.id);
eq('qaytarish mumkin bo\'lgan miqdor', canReturn[0].remaining, 10);
eq('hali qaytarilmagan', canReturn[0].returned, 0);

// 4 tasini qaytaramiz
const ret1 = await returnsRepo.returnGoods(
  realSale.invoice.id,
  [{ item: canReturn[0], qty: 4 }],
  '2026-07-30',
);
eq('qaytarilgan summa', ret1.total, 48000);
eq('ombor to\'ldi', (await products.getProduct(realProduct.id))!.quantity, 4);
eq('qarz kamaydi', ret1.debtRemaining, 72000);
check('qarz hali ochiq', !ret1.debtClosed);
eq('ortiqcha to\'lov yo\'q', ret1.overpaid, 0);

const afterFirst = await returnsRepo.returnableItems(realSale.invoice.id);
eq('qaytarilgani hisoblandi', afterFirst[0].returned, 4);
eq('qolgani qaytarilishi mumkin', afterFirst[0].remaining, 6);

// Berilgandan ko'p qaytarib bo'lmasligi kerak
let tooMuch = false;
try {
  await returnsRepo.returnGoods(realSale.invoice.id, [{ item: afterFirst[0], qty: 7 }]);
} catch { tooMuch = true; }
check('berilgandan ko\'p qaytarib bo\'lmadi', tooMuch);

// ── Qolgan 6 tasi uchun to'lov
const beforePay = await sumIncomes();
const payRes = await debts.payDebt(realDebt.id, 72000, '2026-08-05');
check('qarz yopildi', payRes.closed);
eq('daromad to\'lovda yozildi', (await sumIncomes()) - beforePay, 72000);

// ── Qaytarishni bekor qilish
const returnsList = await returnsRepo.listReturns(realSale.invoice.id);
eq('bitta qaytarish yozuvi', returnsList.length, 1);
await returnsRepo.revertReturn(returnsList[0].id);
eq('tovar yana ketdi', (await products.getProduct(realProduct.id))!.quantity, 0);
eq('qarz tiklandi', (await debts.getDebt(realDebt.id))!.remainingAmount, 48000);
eq('qarz yana ochiq', (await debts.getDebt(realDebt.id))!.status, 'open');

// ── Kreditda qaytarish taqiqlanishi kerak
const creditOnly = await invoices.createSale({
  customer: 'Обычный долг',
  items: [{ productId: realProduct.id, name: realProduct.name, unit: 'шт', qty: 0, price: 12000, purchasePrice: 8000 }],
  paymentType: 'credit',
  date: '2026-07-26',
});
let creditReturnBlocked = false;
try {
  await returnsRepo.returnGoods(creditOnly.invoice.id, [
    { item: creditOnly.invoice.items[0], qty: 1 },
  ]);
} catch { creditReturnBlocked = true; }
check('kredit nakladnoyidan qaytarib bo\'lmaydi', creditReturnBlocked);

// ─────────────────────────────────────────────────────────────
console.log('\n22. Analitika: realizatsiya savdoga kirmaydi');

const realFixture = {
  invoices: [
    inv({
      id: 'cons1', number: 10, total: 120000, paymentType: 'consignment', date: '2026-07-25',
      createdAt: '2026-07-25T10:00:00.000Z',
      items: [{ productId: 'p9', name: 'Окно', unit: 'шт' as const, qty: 10, price: 12000, purchasePrice: 8000 }],
    }),
    inv({
      id: 'cash9', number: 11, total: 24000, paymentType: 'cash', date: '2026-07-26',
      createdAt: '2026-07-26T10:00:00.000Z',
      items: [{ productId: 'p9', name: 'Окно', unit: 'шт' as const, qty: 2, price: 12000, purchasePrice: 8000 }],
    }),
  ],
  incomes: [
    { id: 'ri1', description: 'Продажа', amount: 24000, date: '2026-07-26', category: 'Касса', method: 'cash' as const, source: 'sale' as const, refId: 'cash9', createdAt: '2026-07-26T10:00:00.000Z' },
  ],
  expenses: [],
  debts: [
    { id: 'rd1', direction: 'owed' as const, person: 'Партнёр', invoiceId: 'cons1', note: '', originalAmount: 120000, remainingAmount: 72000, status: 'open' as const, archived: 0 as const, date: '2026-07-25', closedAt: null, createdAt: '2026-07-25T10:00:00.000Z' },
  ],
  payments: [],
  returns: [
    { id: 'rr1', invoiceId: 'cons1', debtId: 'rd1', total: 48000, date: '2026-07-30', createdAt: '2026-07-30T12:00:00.000Z', items: [{ productId: 'p9', name: 'Окно', unit: 'шт' as const, qty: 4, price: 12000, purchasePrice: 8000 }] },
  ],
};

const realMetrics = analytics.monthlyMetrics(realFixture);
const julyReal = realMetrics.find((m) => m.month === '2026-07')!;

eq('savdoga faqat naqd kirdi', julyReal.sales, 24000);
// 120 000 berildi, 48 000 qaytdi → 72 000 mijozda
eq('realizatsiyada qolgan', julyReal.consignmentGiven, 72000);
eq('qaytgan tovar', julyReal.goodsReturned, 48000);
eq('tannarx faqat naqd sotuvdan', julyReal.cogs, 16000);
eq('sof foyda realizatsiyadan ta\'sirlanmadi', julyReal.netProfit, 8000);

const realPeriod = analytics.periodReport(realFixture, {
  from: '2026-07-01T00:00:00.000Z',
  to: '2026-07-31T23:59:59.000Z',
  mode: 'date',
});
eq('davr: sotuvlar soni realizatsiyasiz', realPeriod.salesCount, 1);
eq('davr: realizatsiya alohida', realPeriod.consignmentGiven, 72000);
eq('davr: sof foyda', realPeriod.netProfit, 8000);

// ─────────────────────────────────────────────────────────────
console.log('\n23. Перевод — pul darhol keladi, kanal ajratiladi');

const transferProduct = await products.createProduct({
  name: 'Окно за перевод', unit: 'шт', purchasePrice: 5000, salePrice: 9000, quantity: 10,
});

const beforeTransfer = await sumIncomes();
const transferSale = await invoices.createSale({
  customer: 'Клиент с картой',
  items: [{
    productId: transferProduct.id, name: transferProduct.name,
    unit: 'шт', qty: 2, price: 9000, purchasePrice: 5000,
  }],
  paymentType: 'transfer',
  date: '2026-07-27',
});

eq('nakladnoy turi', transferSale.invoice.paymentType, 'transfer');
eq('o\'tkazmada daromad darhol yozildi', (await sumIncomes()) - beforeTransfer, 18000);
eq('ombor kamaydi', (await products.getProduct(transferProduct.id))!.quantity, 8);
eq('qarz yaratilmadi', await idb.debts.where('invoiceId').equals(transferSale.invoice.id).count(), 0);

const transferIncome = (await idb.incomes.where('refId').equals(transferSale.invoice.id).toArray())[0];
eq('daromad kanali o\'tkazma deb belgilandi', transferIncome.method, 'transfer');

// O'tkazmada ham ism majburiy emas
const noName = await invoices.createSale({
  customer: '',
  items: [{ productId: transferProduct.id, name: transferProduct.name, unit: 'шт', qty: 1, price: 9000, purchasePrice: 5000 }],
  paymentType: 'transfer',
});
eq('ismsiz o\'tkazma o\'tdi', noName.invoice.customer, 'Покупатель');

// ─────────────────────────────────────────────────────────────
console.log('\n24. Qarz to\'lovi o\'tkazma bilan');

const methodProduct = await products.createProduct({
  name: 'Товар для канала', unit: 'шт', purchasePrice: 1000, salePrice: 3000, quantity: 5,
});
const methodSale = await invoices.createSale({
  customer: 'Должник Пётр',
  items: [{ productId: methodProduct.id, name: methodProduct.name, unit: 'шт', qty: 5, price: 3000, purchasePrice: 1000 }],
  paymentType: 'credit',
  date: '2026-07-27',
});
const methodDebt = (await idb.debts.where('invoiceId').equals(methodSale.invoice.id).toArray())[0];

await debts.payDebt(methodDebt.id, 5000, '2026-07-28', 'transfer');
await debts.payDebt(methodDebt.id, 3000, '2026-07-28', 'cash');

const methodPayments = await debts.listPayments(methodDebt.id);
eq('ikkita to\'lov', methodPayments.length, 2);
check('kanallar saqlandi', methodPayments.some((p) => p.method === 'transfer') && methodPayments.some((p) => p.method === 'cash'));

const linkedIncomes = await idb.incomes.where('refId').anyOf(methodPayments.map((p) => p.id)).toArray();
eq('to\'lovlar daromad yaratdi', linkedIncomes.length, 2);
check(
  'daromad kanali to\'lov kanaliga mos',
  linkedIncomes.some((i) => i.method === 'transfer') && linkedIncomes.some((i) => i.method === 'cash'),
);

// ─────────────────────────────────────────────────────────────
console.log('\n25. Analitikada naqd/o\'tkazma kesimi');

const channelFixture = {
  invoices: [],
  incomes: [
    { id: 'c1', description: 'Наличными', amount: 30000, date: '2026-07-10', category: 'Касса', method: 'cash' as const, source: 'manual' as const, refId: null, createdAt: '2026-07-10T10:00:00.000Z' },
    { id: 'c2', description: 'Переводом', amount: 70000, date: '2026-07-15', category: 'Касса', method: 'transfer' as const, source: 'manual' as const, refId: null, createdAt: '2026-07-15T10:00:00.000Z' },
  ],
  expenses: [],
  debts: [],
  payments: [],
};

const channelMetrics = analytics.monthlyMetrics(channelFixture);
const channelJuly = channelMetrics[0];
eq('jami tushum', channelJuly.revenue, 100000);
eq('naqd qismi', channelJuly.revenueCash, 30000);
eq('o\'tkazma qismi', channelJuly.revenueTransfer, 70000);
eq('kesim yig\'indisi jamiga teng', channelJuly.revenueCash + channelJuly.revenueTransfer, channelJuly.revenue);

const channelPeriod = analytics.periodReport(channelFixture, {
  from: '2026-07-01T00:00:00.000Z', to: '2026-07-31T23:59:59.000Z', mode: 'date',
});
eq('davr: naqd', channelPeriod.revenueCash, 30000);
eq('davr: o\'tkazma', channelPeriod.revenueTransfer, 70000);

// ─────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(50)}`);
console.log(`Natija: ${passed} o'tdi, ${failed} yiqildi`);
console.log('─'.repeat(50));

process.exit(failed > 0 ? 1 : 0);
