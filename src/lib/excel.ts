// Excel (.xlsx / .xls / .csv) → mahsulotlar ro'yxati (TZ §2).
//
// Ustunlar sarlavha **nomi** bo'yicha topiladi, tartibi bo'yicha emas —
// klient turli formatdagi fayllarni yuborishi mumkin. Yondashuv Lime'ning
// `baza_import.py` dagi COL_NEEDLES bilan bir xil: sarlavha normalizatsiya
// qilinadi (kichik harf, faqat harf-raqam) va kalit so'z qidiriladi.
//
// `xlsx` dinamik import qilinadi — u faqat import/eksport bosilganda kerak.

import { normalizeUnit, type Unit } from '../db/schema';
import type { ImportRow } from '../db/repo/products';

/**
 * Har maydon uchun bir nechta variant. Tartib muhim: aniqrog'i oldinda
 * turadi, chunki «цена» ham «ценазакупки» ichida uchraydi.
 */
const COL_NEEDLES: Record<string, string[]> = {
  name: ['наименование', 'название', 'товар', 'номенклатура', 'nomi', 'mahsulot', 'name'],
  purchasePrice: [
    'ценазакупки', 'закупочнаяцена', 'приходнаяцена', 'закупка', 'себестоимость',
    'xaridnarxi', 'purchase',
  ],
  salePrice: [
    'ценапродажи', 'продажнаяцена', 'розничнаяцена', 'ценареализации', 'продажа',
    'sotuvnarxi', 'sale', 'retail',
  ],
  unitPrice: ['ценазаединицу', 'цзаед', 'ценаед', 'birliknarxi', 'unitprice'],
  unit: ['единицаизмерения', 'едизм', 'ед', 'единица', 'olchovbirligi', 'birlik', 'unit'],
  quantity: ['количество', 'колво', 'остаток', 'кол', 'miqdori', 'miqdor', 'qty', 'quantity'],
};

function norm(s: unknown): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]/gi, '');
}

/** «1 234,56 ₽» → 1234.56. Tanib bo'lmasa 0. */
function parseNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;

  const s = String(raw ?? '')
    .replace(/\s| /g, '')
    .replace(/[^\d.,-]/g, '')
    .replace(',', '.');

  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

export interface ParsedSheet {
  rows: ImportRow[];
  /** Topilgan ustunlar — foydalanuvchiga ko'rsatiladi. */
  mapping: Partial<Record<keyof typeof COL_NEEDLES, string>>;
  /** Sarlavha qatori topilmagan bo'lsa true. */
  headerMissing: boolean;
  totalRows: number;
}

type Cell = string | number | boolean | null | undefined;

/**
 * Sarlavha qatorini topadi: `name` ustuni aniqlangan birinchi qator.
 * Fayl boshida sarlavha, logo yoki bo'sh qatorlar bo'lishi mumkin.
 */
function findHeader(grid: Cell[][]): { rowIndex: number; cols: Record<string, number>; labels: Record<string, string> } | null {
  const limit = Math.min(grid.length, 30);

  for (let r = 0; r < limit; r++) {
    const cells = grid[r].map(norm);
    const cols: Record<string, number> = {};
    const labels: Record<string, string> = {};

    for (const [field, needles] of Object.entries(COL_NEEDLES)) {
      for (const needle of needles) {
        const idx = cells.findIndex((c) => c.includes(needle));
        if (idx !== -1 && !Object.values(cols).includes(idx)) {
          cols[field] = idx;
          labels[field] = String(grid[r][idx] ?? '').trim();
          break;
        }
      }
    }

    if (cols.name !== undefined) return { rowIndex: r, cols, labels };
  }

  return null;
}

/** Faylni o'qib mahsulot qatorlariga aylantiradi. */
export async function parseProductsFile(file: File): Promise<ParsedSheet> {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });

  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return { rows: [], mapping: {}, headerMissing: true, totalRows: 0 };
  }

  const grid = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[sheetName], {
    header: 1,
    blankrows: false,
    defval: '',
  });

  const header = findHeader(grid);
  if (!header) {
    return { rows: [], mapping: {}, headerMissing: true, totalRows: grid.length };
  }

  const { rowIndex, cols, labels } = header;
  const body = grid.slice(rowIndex + 1);
  const rows: ImportRow[] = [];

  for (const raw of body) {
    const name = String(raw[cols.name] ?? '').trim();
    if (!name) continue;

    const purchasePrice = cols.purchasePrice !== undefined ? parseNumber(raw[cols.purchasePrice]) : 0;

    // «Цена продажи» yo'q bo'lsa «цена за единицу» ni ishlatamiz — TZ
    // ikkalasini ham sanaydi, lekin amalda fayllarda bittasi bo'ladi.
    let salePrice = cols.salePrice !== undefined ? parseNumber(raw[cols.salePrice]) : 0;
    if (salePrice === 0 && cols.unitPrice !== undefined) {
      salePrice = parseNumber(raw[cols.unitPrice]);
    }

    const unit: Unit = cols.unit !== undefined ? normalizeUnit(raw[cols.unit]) : 'шт';
    const quantity = cols.quantity !== undefined ? parseNumber(raw[cols.quantity]) : 0;

    rows.push({ name, unit, purchasePrice, salePrice, quantity });
  }

  return {
    rows,
    mapping: labels,
    headerMissing: false,
    totalRows: body.length,
  };
}

/** Import uchun namuna fayl — foydalanuvchi ustunlarni ko'rib to'ldiradi. */
export async function downloadImportTemplate(): Promise<void> {
  const XLSX = await import('xlsx');
  const { downloadFile } = await import('./backup');

  const ws = XLSX.utils.json_to_sheet([
    {
      'Наименование': 'Окно ПВХ 1200×1400',
      'Цена закупки': 8000,
      'Цена продажи': 12000,
      'Единица измерения': 'шт',
      'Количество': 10,
    },
    {
      'Наименование': 'Откос пластиковый',
      'Цена закупки': 200,
      'Цена продажи': 450,
      'Единица измерения': 'м',
      'Количество': 150,
    },
  ]);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Товары');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  downloadFile(
    'shablon_tovary.xlsx',
    out,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
}

/** Ustun nomlarining o'qiladigan ro'yxati — import oldidan ko'rsatiladi. */
export const FIELD_LABELS: Record<string, string> = {
  name: 'Наименование',
  purchasePrice: 'Цена закупки',
  salePrice: 'Цена продажи',
  unitPrice: 'Цена за единицу',
  unit: 'Ед. изм.',
  quantity: 'Количество',
};
