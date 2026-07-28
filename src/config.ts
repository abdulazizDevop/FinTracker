// Biznes identifikatori — nakladnoy va cheklarda ishlatiladi.

export const SENDER = 'Имран Окна';
export const SENDER_SUB = 'Окна и остекление';

/** Nakladnoy raqami: 7 → «Н-007» */
export const fmtInvoiceNo = (n: number): string => `Н-${String(n).padStart(3, '0')}`;
