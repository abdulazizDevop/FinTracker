/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Backend manzili, masalan `https://imran.example.ru`.
   * Bo'sh bo'lsa ilova to'liq lokal rejimda ishlaydi: push, serverdagi
   * zaxira va server tomondagi parol tekshiruvi o'chadi.
   */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
