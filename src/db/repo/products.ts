// Mahsulotlar va ombor qoldig'i (TZ §1, §2).

import {
  idb,
  newId,
  nowIso,
  normalizeUnit,
  type Product,
  type Unit,
} from '../schema';

export interface ProductInput {
  name: string;
  unit: Unit;
  purchasePrice?: number;
  salePrice: number;
  quantity?: number;
}

function normName(s: string): string {
  return s.trim().toLowerCase();
}

export async function listProducts(includeArchived = false): Promise<Product[]> {
  const all = includeArchived
    ? await idb.products.toArray()
    : await idb.products.where('archived').equals(0).toArray();
  return all.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

export async function getProduct(id: string): Promise<Product | undefined> {
  return idb.products.get(id);
}

/**
 * Kassa qidiruvi (TZ §1): nom bo'yicha, **faqat omborda mavjud** mahsulotlar.
 * `onlyInStock=false` — «Товары» bo'limidagi qidiruv uchun.
 */
export async function searchProducts(
  query: string,
  { onlyInStock = true, limit = 30 }: { onlyInStock?: boolean; limit?: number } = {},
): Promise<Product[]> {
  const q = normName(query);
  if (!q) return [];

  const rows = await idb.products.where('archived').equals(0).toArray();

  const matched = rows.filter((p) => {
    if (onlyInStock && p.quantity <= 0) return false;
    return p.nameLower.includes(q);
  });

  // Nomi qidiruv bilan boshlanadiganlar oldinroq — kassirning kutgani shu.
  matched.sort((a, b) => {
    const aStarts = a.nameLower.startsWith(q) ? 0 : 1;
    const bStarts = b.nameLower.startsWith(q) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;
    return a.name.localeCompare(b.name, 'ru');
  });

  return matched.slice(0, limit);
}

/** Nomi bo'yicha aniq moslik — import va dublikat tekshiruvi uchun. */
export async function findByName(name: string): Promise<Product | undefined> {
  return idb.products.where('nameLower').equals(normName(name)).first();
}

export async function createProduct(input: ProductInput): Promise<Product> {
  const name = input.name.trim();
  if (!name) throw new Error('Название товара обязательно');

  const now = nowIso();
  const product: Product = {
    id: newId(),
    name,
    nameLower: normName(name),
    unit: normalizeUnit(input.unit),
    purchasePrice: Math.max(0, input.purchasePrice ?? 0),
    salePrice: Math.max(0, input.salePrice),
    quantity: Math.max(0, input.quantity ?? 0),
    archived: 0,
    createdAt: now,
    updatedAt: now,
  };
  await idb.products.add(product);
  return product;
}

export async function updateProduct(
  id: string,
  changes: Partial<ProductInput>,
): Promise<void> {
  const patch: Partial<Product> = { updatedAt: nowIso() };

  if (changes.name !== undefined) {
    const name = changes.name.trim();
    if (!name) throw new Error('Название товара обязательно');
    patch.name = name;
    patch.nameLower = normName(name);
  }
  if (changes.unit !== undefined) patch.unit = normalizeUnit(changes.unit);
  if (changes.purchasePrice !== undefined) patch.purchasePrice = Math.max(0, changes.purchasePrice);
  if (changes.salePrice !== undefined) patch.salePrice = Math.max(0, changes.salePrice);
  if (changes.quantity !== undefined) patch.quantity = Math.max(0, changes.quantity);

  await idb.products.update(id, patch);
}

/**
 * Mahsulot o'chirilmaydi, arxivlanadi — eski nakladnoylar unga havola qiladi
 * va tannarx hisobi buzilmasligi kerak.
 */
export async function archiveProduct(id: string): Promise<void> {
  await idb.products.update(id, { archived: 1, updatedAt: nowIso() });
}

export async function restoreProduct(id: string): Promise<void> {
  await idb.products.update(id, { archived: 0, updatedAt: nowIso() });
}

/**
 * Qoldiqni o'zgartiradi. `delta` manfiy = sotuv, musbat = kirim.
 * Chaqiruvchi allaqachon transaction ichida bo'lishi kutiladi.
 */
export async function adjustStock(id: string, delta: number): Promise<void> {
  const p = await idb.products.get(id);
  if (!p) return;
  // Minusga tushmaydi: qoldiq noto'g'ri bo'lsa ham sotuv bloklanmasin,
  // lekin ombor manfiy raqam ko'rsatmasin.
  const next = Math.max(0, p.quantity + delta);
  await idb.products.update(id, { quantity: next, updatedAt: nowIso() });
}

export interface StockStats {
  total: number;
  inStock: number;
  outOfStock: number;
  stockValue: number;
}

export async function stockStats(): Promise<StockStats> {
  const rows = await idb.products.where('archived').equals(0).toArray();
  return {
    total: rows.length,
    inStock: rows.filter((p) => p.quantity > 0).length,
    outOfStock: rows.filter((p) => p.quantity <= 0).length,
    stockValue: rows.reduce((s, p) => s + p.quantity * p.purchasePrice, 0),
  };
}

// ===== OMMAVIY IMPORT (TZ §2) =====

export interface ImportRow {
  name: string;
  unit: Unit;
  purchasePrice: number;
  salePrice: number;
  quantity: number;
}

export interface ImportPlan {
  created: ImportRow[];
  updated: Array<{ row: ImportRow; existing: Product }>;
  invalid: Array<{ row: Partial<ImportRow>; reason: string }>;
}

/**
 * Importni **qo'llamasdan** rejasini tuzadi — foydalanuvchi tasdiqlashdan
 * oldin nechta yangi / nechta yangilanadi / nechta xato ekanini ko'radi.
 */
export async function planImport(rows: ImportRow[]): Promise<ImportPlan> {
  const existing = await idb.products.toArray();
  const byName = new Map(existing.map((p) => [p.nameLower, p]));

  const plan: ImportPlan = { created: [], updated: [], invalid: [] };
  // Bitta faylda takrorlangan nomlar — oxirgisi g'olib, lekin xato deb belgilanmaydi.
  const seen = new Set<string>();

  for (const row of rows) {
    const name = row.name?.trim() ?? '';
    if (!name) {
      plan.invalid.push({ row, reason: 'Пустое название' });
      continue;
    }
    if (!Number.isFinite(row.salePrice) || row.salePrice < 0) {
      plan.invalid.push({ row, reason: 'Некорректная цена продажи' });
      continue;
    }

    const key = normName(name);
    if (seen.has(key)) {
      plan.invalid.push({ row, reason: 'Дубликат в файле' });
      continue;
    }
    seen.add(key);

    const hit = byName.get(key);
    if (hit) plan.updated.push({ row: { ...row, name }, existing: hit });
    else plan.created.push({ ...row, name });
  }

  return plan;
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
}

/** Rejani bitta transaction ichida qo'llaydi — yarim import bo'lib qolmaydi. */
export async function applyImport(plan: ImportPlan): Promise<ImportResult> {
  const now = nowIso();

  await idb.transaction('rw', idb.products, async () => {
    if (plan.created.length > 0) {
      await idb.products.bulkAdd(
        plan.created.map((row) => ({
          id: newId(),
          name: row.name,
          nameLower: normName(row.name),
          unit: normalizeUnit(row.unit),
          purchasePrice: Math.max(0, row.purchasePrice || 0),
          salePrice: Math.max(0, row.salePrice),
          quantity: Math.max(0, row.quantity || 0),
          archived: 0 as const,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }

    for (const { row, existing } of plan.updated) {
      await idb.products.update(existing.id, {
        name: row.name,
        nameLower: normName(row.name),
        unit: normalizeUnit(row.unit),
        purchasePrice: Math.max(0, row.purchasePrice || 0),
        salePrice: Math.max(0, row.salePrice),
        quantity: Math.max(0, row.quantity || 0),
        // Arxivlangan mahsulot importda qayta faollashadi.
        archived: 0,
        updatedAt: now,
      });
    }
  });

  return {
    created: plan.created.length,
    updated: plan.updated.length,
    skipped: plan.invalid.length,
  };
}
