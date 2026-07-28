// Formatlash yordamchilari — butun ilova bo'ylab bir xil ko'rinish uchun.

const MONTHS_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/** Miqdor — butun bo'lsa kasrsiz, aks holda 3 xonagacha ('м²' uchun). */
export function formatQty(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : String(Number(qty.toFixed(3)));
}

/** 'YYYY-MM' → 'Июль 2026' */
export function formatMonth(monthStr: string): string {
  const [year, month] = monthStr.split('-');
  return `${MONTHS_RU[parseInt(month, 10) - 1]} ${year}`;
}

/** 'YYYY-MM' → 'Июль' */
export function formatMonthShort(monthStr: string): string {
  return formatMonth(monthStr).split(' ')[0];
}

export function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** Sana satridan (ISO yoki YYYY-MM-DD) 'YYYY-MM' oladi. */
export function monthOf(date: string): string {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDate(date: string): string {
  return new Date(date).toLocaleDateString('ru-RU');
}

export function formatDateLong(date: string): string {
  return new Date(date).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Ro'yxatdagi sanalardan mavjud oylar (yangisidan eskisiga).
 * Bo'sh bo'lsa — joriy oy, shunda oy tanlagich hech qachon bo'sh qolmaydi.
 */
export function availableMonths(dates: string[]): string[] {
  const months = new Set<string>();
  for (const d of dates) months.add(monthOf(d));
  if (months.size === 0) months.add(getCurrentMonth());
  return Array.from(months).sort().reverse();
}

/** `<input type="datetime-local">` uchun ISO → 'YYYY-MM-DDTHH:mm' (mahalliy vaqt). */
export function toDatetimeLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 'YYYY-MM-DDTHH:mm' (mahalliy) → ISO. Bo'sh bo'lsa null. */
export function fromDatetimeLocal(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
