// Parol va PIN uchun bir tomonlama hash (WebCrypto PBKDF2-SHA256).
//
// Eski holatda parol `localStorage` ichida ochiq matnda yotardi — DevTools
// ochgan har kim ko'ra olardi. Endi faqat hash va salt saqlanadi.
//
// Bu client tomondagi himoya: butun logika brauzerda bo'lgani uchun uni
// mutlaq deb hisoblab bo'lmaydi (Faza 5 da server tomonda bcrypt qo'shiladi).
// Lekin u ikkita real hujumni yopadi: parolni ko'z bilan o'qish va
// zaxira JSON faylidan parolni olish.

/** OWASP 2023 tavsiyasi (PBKDF2-HMAC-SHA256). */
const ITERATIONS = 210_000;
const KEY_LENGTH_BITS = 256;

function assertSubtle(): SubtleCrypto {
  // crypto.subtle faqat secure context'da (HTTPS yoki localhost) mavjud.
  // Yo'q bo'lsa ochiq matnga qaytmaymiz — bu jimgina xavfsizlikni yo'qotish
  // bo'lardi. Buning o'rniga aniq xato beramiz.
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'WebCrypto mavjud emas. Ilova HTTPS yoki localhost orqali ochilishi kerak.',
    );
  }
  return crypto.subtle;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Har parol uchun yangi 16 baytli tasodifiy salt. */
export function randomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return toBase64(bytes);
}

export async function hashSecret(plain: string, saltB64: string): Promise<string> {
  const subtle = assertSubtle();
  const enc = new TextEncoder();

  const keyMaterial = await subtle.importKey(
    'raw',
    enc.encode(plain),
    'PBKDF2',
    false,
    ['deriveBits'],
  );

  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: fromBase64(saltB64) as BufferSource,
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_LENGTH_BITS,
  );

  return toBase64(new Uint8Array(bits));
}

/**
 * Doimiy vaqtli taqqoslash — oddiy `===` birinchi farq qilgan baytda
 * to'xtaydi va bajarilish vaqti orqali hash haqida ma'lumot sizdiradi.
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySecret(
  plain: string,
  saltB64: string,
  expectedHashB64: string,
): Promise<boolean> {
  if (!saltB64 || !expectedHashB64) return false;
  const actual = await hashSecret(plain, saltB64);
  return timingSafeEqual(actual, expectedHashB64);
}

/** Yangi parol/PIN uchun salt+hash juftligini yaratadi. */
export async function makeSecret(plain: string): Promise<{ salt: string; hash: string }> {
  const salt = randomSalt();
  const hash = await hashSecret(plain, salt);
  return { salt, hash };
}
