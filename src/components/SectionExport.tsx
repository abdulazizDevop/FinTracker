import { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';

import {
  downloadExcel, downloadFile, exportBackupJson, restoreBackupJson,
  todayStamp, type SheetSpec,
} from '../lib/backup';
import { showError, showToast } from './Toast';
import { notify } from '../lib/notify';
import { markBackupDone } from '../db/repo/settings';

interface Props {
  /** Excel fayl nomining asosi, masalan «tovary». */
  fileBase: string;
  /** Shu bo'lim uchun varaqlarni tayyorlaydi. */
  buildSheets: () => Promise<SheetSpec[]>;
}

/**
 * TZ §3: har bo'limda uchta amal — Excel eksport, JSON zaxira, tiklash.
 * Bir joyda yozilib, hamma bo'limda qayta ishlatiladi.
 */
export function SectionExport({ fileBase, buildSheets }: Props) {
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExcel = async () => {
    setBusy(true);
    try {
      const sheets = await buildSheets();
      const rows = sheets.reduce((s, sh) => s + sh.rows.length, 0);
      if (rows === 0) {
        showToast('Нечего выгружать', 'error');
        return;
      }
      await downloadExcel(`${fileBase}_${todayStamp()}.xlsx`, sheets);
      showToast('Excel сохранён');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const handleBackup = async () => {
    setBusy(true);
    try {
      const json = await exportBackupJson();
      downloadFile(`imran_backup_${todayStamp()}.json`, json, 'application/json');
      await markBackupDone();
      showToast('Резервная копия сохранена');
      await notify('backup', '💾 Резервная копия', 'Файл сохранён');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (file: File) => {
    if (!confirm('Восстановление ЗАМЕНИТ все текущие данные. Продолжить?')) return;
    setBusy(true);
    try {
      const res = await restoreBackupJson(await file.text());
      showToast(`Восстановлено записей: ${res.total}`);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="grid grid-cols-3 gap-2">
      <button
        onClick={handleExcel} disabled={busy}
        className="glass-pill py-2.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 hover:scale-[1.03] active:scale-95 transition-all disabled:opacity-40"
      >
        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" /> Excel
      </button>
      <button
        onClick={handleBackup} disabled={busy}
        className="glass-pill py-2.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 hover:scale-[1.03] active:scale-95 transition-all disabled:opacity-40"
      >
        <Download className="w-3.5 h-3.5 shrink-0" /> Backup
      </button>
      <button
        onClick={() => fileRef.current?.click()} disabled={busy}
        className="glass-pill py-2.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 hover:scale-[1.03] active:scale-95 transition-all disabled:opacity-40"
      >
        <Upload className="w-3.5 h-3.5 shrink-0" /> Restore
      </button>
      <input
        ref={fileRef} type="file" accept="application/json,.json" className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleRestore(f);
        }}
      />
    </div>
  );
}
