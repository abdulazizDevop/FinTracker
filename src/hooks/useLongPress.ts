import { useCallback, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, TouchEvent as ReactTouchEvent } from 'react';

interface Options {
  delayMs?: number;
  /** Barmoq shuncha px siljisa — bu skroll, uzoq bosish emas. */
  moveTolerance?: number;
}

/**
 * Uzoq bosish (TZ §5). Sichqoncha uchun o'ng tugma (`contextMenu`) ham
 * shu menyuni ochadi.
 *
 * Skrollni uzoq bosish deb hisoblamaslik uchun barmoq siljishi kuzatiladi —
 * aks holda ro'yxatni aylantirganda menyu ochilib ketardi.
 */
export function useLongPress(
  onLongPress: () => void,
  { delayMs = 500, moveTolerance = 10 }: Options = {},
) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const clear = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    start.current = null;
  }, []);

  const begin = useCallback((x: number, y: number) => {
    fired.current = false;
    start.current = { x, y };
    timer.current = setTimeout(() => {
      fired.current = true;
      onLongPress();
    }, delayMs);
  }, [delayMs, onLongPress]);

  return {
    /** Uzoq bosish ishlagan bo'lsa — keyingi `click` ni yutish uchun. */
    consumedRef: fired,
    handlers: {
      onTouchStart: (e: ReactTouchEvent) => {
        const t = e.touches[0];
        begin(t.clientX, t.clientY);
      },
      onTouchMove: (e: ReactTouchEvent) => {
        if (!start.current) return;
        const t = e.touches[0];
        const dx = Math.abs(t.clientX - start.current.x);
        const dy = Math.abs(t.clientY - start.current.y);
        if (dx > moveTolerance || dy > moveTolerance) clear();
      },
      onTouchEnd: clear,
      onTouchCancel: clear,
      onMouseDown: (e: ReactMouseEvent) => {
        if (e.button !== 0) return;
        begin(e.clientX, e.clientY);
      },
      onMouseUp: clear,
      onMouseLeave: clear,
      onContextMenu: (e: ReactMouseEvent) => {
        e.preventDefault();
        clear();
        fired.current = true;
        onLongPress();
      },
    },
  };
}
