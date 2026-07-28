import { useEffect, useState } from 'react';

/**
 * Qiymatni kechiktirib qaytaradi — har harf bosilganda qidiruv ishga
 * tushmasligi uchun. Lime kassasida ham shu yondashuv (200 ms).
 */
export function useDebounce<T>(value: T, delayMs = 200): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);

  return debounced;
}
