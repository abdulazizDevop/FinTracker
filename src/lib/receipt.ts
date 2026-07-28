// Nakladnoy chizish va PDF yaratish.
//
// Chek DOM'dan emas, to'g'ridan-to'g'ri Canvas'ga chiziladi — html2canvas
// mobil brauzerlarda glass/blur effektlarini noto'g'ri oladi, bu yerda esa
// natija har joyda bir xil.
//
// jsPDF (~300 KB) **dinamik import** qilinadi: u faqat PDF so'ralganda
// yuklanadi va boshlang'ich bundle'ga tushmaydi.

import { SENDER, SENDER_SUB, fmtInvoiceNo } from '../config';
import { formatCurrency, formatDateLong, formatDate, formatQty } from './format';
import type { Invoice, InvoiceItem } from '../db/schema';

export interface ReceiptData {
  number: number;
  customer: string;
  items: InvoiceItem[];
  total: number;
  date: string;
}

export function toReceiptData(inv: Invoice): ReceiptData {
  return {
    number: inv.number,
    customer: inv.customer,
    items: inv.items,
    total: inv.total,
    date: inv.date,
  };
}

export interface DrawnReceipt {
  /** data: URL (PNG) */
  url: string;
  /** balandlik / kenglik — PDF'ga joylashda kerak. */
  ratio: number;
}

export function drawReceipt(data: ReceiptData): DrawnReceipt {
  const W = 820;
  const pad = 52;
  const rowH = 52;
  const H = 800 + data.items.length * rowH + 180;

  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d');
  if (!c) throw new Error('Не удалось создать холст для накладной');

  const font = (w: number, s: number) =>
    `${w} ${s}px -apple-system, 'Segoe UI', Roboto, Arial, sans-serif`;
  const dateLong = formatDateLong(data.date);
  const totalQty = data.items.reduce((s, i) => s + i.qty, 0);

  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, W, H);
  c.textBaseline = 'top';

  // ── Sarlavha: brend + hujjat ma'lumotlari
  c.textAlign = 'left';
  c.font = font(800, 36);
  c.fillStyle = '#7c3aed';
  c.fillText(SENDER, pad, pad);
  c.font = font(400, 20);
  c.fillStyle = '#6b7280';
  c.fillText(SENDER_SUB, pad, pad + 44);

  c.textAlign = 'right';
  c.font = font(400, 19);
  c.fillStyle = '#6b7280';
  c.fillText(`Дата документа: ${dateLong}`, W - pad, pad + 4);
  c.fillText(`Номер: ${fmtInvoiceNo(data.number)}`, W - pad, pad + 32);

  // ── Nom
  let y = pad + 100;
  c.textAlign = 'left';
  c.font = font(800, 36);
  c.fillStyle = '#111827';
  c.fillText(`НАКЛАДНАЯ № ${fmtInvoiceNo(data.number)}`, pad, y);
  c.font = font(400, 22);
  c.fillStyle = '#6b7280';
  c.fillText(`от ${dateLong}`, pad, y + 48);

  // ── Jo'natuvchi / qabul qiluvchi
  y += 100;
  const gap = 24;
  const boxW = (W - pad * 2 - gap) / 2;
  const boxH = 92;

  const drawBox = (x: number, label: string, value: string) => {
    c.beginPath();
    c.roundRect(x, y, boxW, boxH, 12);
    c.fillStyle = '#ffffff';
    c.fill();
    c.strokeStyle = '#e5e7eb';
    c.lineWidth = 2;
    c.stroke();
    c.textAlign = 'left';
    c.font = font(700, 17);
    c.fillStyle = '#7c3aed';
    c.fillText(label, x + 20, y + 18);
    c.font = font(700, 25);
    c.fillStyle = '#111827';
    c.fillText(value.slice(0, 24), x + 20, y + 48);
  };
  drawBox(pad, 'ОТПРАВИТЕЛЬ', SENDER);
  drawBox(pad + boxW + gap, 'ПОЛУЧАТЕЛЬ', data.customer);

  // ── Jadval
  y += boxH + 36;
  const colNum = pad + 26;
  const colName = pad + 70;
  const colQty = W - 320;
  const colPrice = W - 190;
  const colSum = W - pad - 12;

  c.fillStyle = '#f3e8ff';
  c.fillRect(pad, y, W - pad * 2, 42);
  c.font = font(700, 18);
  c.fillStyle = '#6d28d9';
  c.textAlign = 'center';
  c.fillText('№', colNum, y + 12);
  c.textAlign = 'left';
  c.fillText('НАИМЕНОВАНИЕ', colName, y + 12);
  c.textAlign = 'center';
  c.fillText('КОЛ-ВО', colQty, y + 12);
  c.textAlign = 'right';
  c.fillText('ЦЕНА', colPrice, y + 12);
  c.fillText('СУММА', colSum, y + 12);
  c.strokeStyle = '#7c3aed';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(pad, y + 42);
  c.lineTo(W - pad, y + 42);
  c.stroke();
  y += 42;

  c.font = font(400, 23);
  data.items.forEach((it, idx) => {
    const ry = y + 14;
    c.fillStyle = '#111827';
    c.textAlign = 'center';
    c.fillText(String(idx + 1), colNum, ry);
    c.textAlign = 'left';
    c.fillText(it.name.slice(0, 28), colName, ry);
    c.textAlign = 'center';
    c.fillText(`${formatQty(it.qty)} ${it.unit}`, colQty, ry);
    c.textAlign = 'right';
    c.fillText(`${it.price.toFixed(0)} ₽`, colPrice, ry);
    c.font = font(600, 23);
    c.fillText(`${(it.qty * it.price).toFixed(0)} ₽`, colSum, ry);
    c.font = font(400, 23);
    y += rowH;
    c.strokeStyle = '#e5e7eb';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(pad, y);
    c.lineTo(W - pad, y);
    c.stroke();
  });

  // ── Yakuniy qator
  c.fillStyle = '#faf5ff';
  c.fillRect(pad, y, W - pad * 2, 50);
  c.strokeStyle = '#7c3aed';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(pad, y);
  c.lineTo(W - pad, y);
  c.stroke();
  c.fillStyle = '#111827';
  c.font = font(800, 24);
  c.textAlign = 'left';
  c.fillText('ИТОГО:', colName, y + 14);
  c.textAlign = 'center';
  c.fillText(formatQty(totalQty), colQty, y + 14);
  c.textAlign = 'right';
  c.fillText(`${data.total.toFixed(0)} ₽`, colSum, y + 14);
  y += 50;

  y += 30;
  c.textAlign = 'left';
  c.font = font(400, 21);
  c.fillStyle = '#374151';
  c.fillText(
    `Всего наименований: ${data.items.length}, на сумму ${data.total.toFixed(0)} ₽.`,
    pad, y,
  );

  // ── Imzolar
  y += 110;
  const sigW = (W - pad * 2 - 80) / 2;
  c.strokeStyle = '#9ca3af';
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(pad, y);
  c.lineTo(pad + sigW, y);
  c.stroke();
  c.beginPath();
  c.moveTo(W - pad - sigW, y);
  c.lineTo(W - pad, y);
  c.stroke();
  c.font = font(400, 17);
  c.fillStyle = '#9ca3af';
  c.textAlign = 'left';
  c.fillText('Отпустил (подпись, ФИО)', pad, y + 12);
  c.fillText('Получил (подпись, ФИО)', W - pad - sigW, y + 12);

  // ── Pastki qator
  y += 80;
  c.strokeStyle = '#e5e7eb';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(pad, y);
  c.lineTo(W - pad, y);
  c.stroke();
  c.textAlign = 'center';
  c.font = font(400, 16);
  c.fillStyle = '#9ca3af';
  c.fillText(
    `Документ сформирован автоматически • ${SENDER} • ${new Date().toLocaleString('ru-RU')}`,
    W / 2, y + 16,
  );

  return { url: cv.toDataURL('image/png'), ratio: H / W };
}

export interface GeneratedPdf {
  blob: Blob;
  /** Chekning PNG ko'rinishi — modalda ko'rsatish uchun. */
  imageUrl: string;
  filename: string;
}

/** Canvas chizmasidan PDF yasaydi. jsPDF shu yerda dinamik yuklanadi. */
export async function generatePdf(data: ReceiptData): Promise<GeneratedPdf> {
  const { url, ratio } = drawReceipt(data);
  const { jsPDF } = await import('jspdf');

  const pdf = new jsPDF('p', 'mm', 'a4');
  // A4 ichida: 190 mm kenglik, balandligi 277 mm dan oshmasin.
  pdf.addImage(url, 'PNG', 10, 10, 190, Math.min(190 * ratio, 277));

  return {
    blob: pdf.output('blob'),
    imageUrl: url,
    filename: `nakladnaya_${data.number}.pdf`,
  };
}

/** Messenjerlar uchun matnli ko'rinish. */
export function invoiceText(data: ReceiptData): string {
  const lines = data.items
    .map((i) => `• ${i.name} ×${formatQty(i.qty)} ${i.unit} = ${formatCurrency(i.qty * i.price)}`)
    .join('\n');
  return [
    `${SENDER} — ${SENDER_SUB}`,
    `НАКЛАДНАЯ № ${fmtInvoiceNo(data.number)}`,
    `Отправитель: ${SENDER}`,
    `Получатель: ${data.customer}`,
    `Дата: ${formatDate(data.date)}`,
    '',
    lines,
    '',
    `ИТОГО: ${formatCurrency(data.total)}`,
  ].join('\n');
}

export function whatsappLink(data: ReceiptData): string {
  return `https://wa.me/?text=${encodeURIComponent(invoiceText(data))}`;
}
