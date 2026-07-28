import { useState } from 'react';

import { formatQty } from '../lib/format';

interface Props {
  value: number;
  /** Yaroqli son kiritilganda chaqiriladi. */
  onCommit: (value: number) => void;
  min?: number;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

/**
 * Raqam kiritish maydoni.
 *
 * Muammo: boshqariladigan (controlled) input'da qiymatni to'g'ridan-to'g'ri
 * songa bog'lasak, foydalanuvchi «1» ni o'chirgan payt qiymat bo'sh bo'ladi,
 * `parseFloat('')` esa NaN beradi — natijada input eski songa qaytadi va
 * yangi son yozib bo'lmaydi.
 *
 * Yechim: yozayotgan paytdagi matn alohida saqlanadi (`draft`). Bo'sh yoki
 * yarim kiritilgan holat ruxsat etiladi, lekin tashqariga faqat yaroqli son
 * uzatiladi. Fokus ketganda `draft` tozalanadi va maydon haqiqiy qiymatni
 * ko'rsatadi — ya'ni bo'sh qoldirib ketilsa yozuv o'chib ketmaydi.
 */
export function NumberField({
  value, onCommit, min = 0, placeholder, className = '', ariaLabel,
}: Props) {
  const [draft, setDraft] = useState<string | null>(null);

  const shown = draft ?? (value === 0 && placeholder ? '' : formatQty(value));

  return (
    <input
      type="text"
      inputMode="decimal"
      value={shown}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d.,]/g, '');
        setDraft(raw);

        const parsed = parseFloat(raw.replace(',', '.'));
        if (Number.isFinite(parsed) && parsed >= min) onCommit(parsed);
      }}
      onBlur={() => setDraft(null)}
      className={className}
    />
  );
}
