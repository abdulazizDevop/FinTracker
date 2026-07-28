// Ma'lumot qatlamining yagona kirish nuqtasi.
//
// UI faqat shu yerdan import qiladi. Faza 5 da backend ulanganda
// `repo/` ichidagi implementatsiya o'zgaradi, UI tegilmaydi.

export * from './schema';
export { runMigration, type MigrationReport } from './migrate';

export * as products from './repo/products';
export * as invoices from './repo/invoices';
export * as debts from './repo/debts';
export * as finance from './repo/finance';
export * as tasks from './repo/tasks';
export * as goals from './repo/goals';
export * as budgets from './repo/budgets';
export * as settings from './repo/settings';
