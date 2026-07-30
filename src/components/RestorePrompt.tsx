import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CloudDownload, Database, X } from 'lucide-react';

import * as api from '../lib/api';
import { restoreBackupJson } from '../lib/backup';
import type { RestoreOffer } from '../lib/sync';
import { showError, showToast } from './Toast';
import { formatDateTime } from '../lib/format';

interface Props {
  offer: RestoreOffer;
  onDone: () => void;
  onDismiss: () => void;
}

/**
 * Baza bo'sh, lekin serverda nusxa bor.
 *
 * Aynan shu holat brauzer ma'lumoti tozalanganda yoki telefon
 * almashtirilganda yuzaga keladi. Ilova bo'shligicha ochilib, foydalanuvchini
 * «hammasi yo'qoldi» degan xulosaga olib kelmasligi kerak — nima
 * borligini aytadi va bir bosishda qaytaradi.
 *
 * Avtomatik tiklamaymiz: agar foydalanuvchi bazani ataylab tozalagan
 * bo'lsa, uni jimgina qaytarish undan ham yomon bo'lardi.
 */
export function RestorePrompt({ offer, onDone, onDismiss }: Props) {
  const [busy, setBusy] = useState(false);

  const handleRestore = async () => {
    setBusy(true);
    try {
      const payload = await api.fetchLatestBackup();
      if (!payload) {
        showToast('Не удалось получить копию с сервера', 'error');
        return;
      }
      const res = await restoreBackupJson(JSON.stringify(payload));
      showToast(`Восстановлено записей: ${res.total}`);
      onDone();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[88] flex items-center justify-center p-4 animate-fade-in-scale"
      style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(12px)' }}
    >
      <div className="glass-card-strong w-full max-w-sm rounded-[28px] p-6 animate-fade-in-up">
        <div className="flex justify-between items-start gap-2 mb-4">
          <div className="w-12 h-12 glass-circle flex items-center justify-center shrink-0">
            <CloudDownload className="w-6 h-6 text-purple-400" />
          </div>
          <button
            onClick={onDismiss}
            className="w-9 h-9 glass-pill rounded-xl flex items-center justify-center hover:scale-110 transition-all shrink-0"
          >
            <X className="w-5 h-5 opacity-50" />
          </button>
        </div>

        <h2 className="text-lg font-bold mb-1">На сервере есть ваши данные</h2>
        <p className="text-xs opacity-50 leading-relaxed mb-4">
          На этом устройстве база пустая, но в облаке сохранена копия.
          Скорее всего, вы почистили браузер или сменили телефон.
        </p>

        <div className="glass-inner rounded-2xl p-4 mb-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] opacity-50">Копия от</span>
            <span className="text-xs font-bold">{formatDateTime(offer.createdAt)}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] opacity-50">Записей</span>
            <span className="text-xs font-bold flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 opacity-50" /> {offer.records}
            </span>
          </div>
        </div>

        <button
          onClick={handleRestore}
          disabled={busy}
          className="w-full py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
        >
          <CloudDownload className="w-4 h-4" />
          {busy ? 'Восстанавливаем…' : 'Восстановить'}
        </button>

        <button
          onClick={onDismiss}
          disabled={busy}
          className="w-full mt-2 py-3 glass-pill rounded-2xl font-semibold text-xs opacity-60 hover:opacity-100 active:scale-95 transition-all disabled:opacity-30"
        >
          Начать с чистого листа
        </button>

        <p className="text-[10px] opacity-30 text-center mt-3 leading-relaxed">
          Копия останется на сервере в любом случае — её можно
          восстановить позже в «Ещё»
        </p>
      </div>
    </div>,
    document.body,
  );
}
