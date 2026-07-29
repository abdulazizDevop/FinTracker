import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle, Bell, Download, Lock, Moon, RotateCcw, Settings as SettingsIcon,
  Sun, Upload,
} from 'lucide-react';

import { idb, NOTIFY_KEYS, type NotifyKey } from '../db/schema';
import * as settingsRepo from '../db/repo/settings';
import * as api from '../lib/api';
import { ServerPanel } from '../components/ServerPanel';
import { showError, showToast } from '../components/Toast';
import { notify, notificationPermission, requestNotificationPermission } from '../lib/notify';
import {
  buildAllSheets, downloadExcel, downloadFile, exportBackupJson,
  restoreBackupJson, todayStamp,
} from '../lib/backup';
import { formatDateTime } from '../lib/format';

const NOTIFY_LABELS: Record<NotifyKey, string> = {
  productSaved: 'Товар сохранён',
  productUpdated: 'Товар изменён',
  sale: 'Продажа совершена',
  invoice: 'Накладная создана',
  debtPaid: 'Долг оплачен',
  paymentReceived: 'Платёж принят',
  backup: 'Резервная копия',
  task: 'Задача',
  goal: 'Цель достигнута',
};

interface Props {
  toggleTheme: () => void;
  isDark: boolean;
  onLogout: () => void;
}

export function SettingsTab({ toggleTheme, isDark, onLogout }: Props) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const [pinPassword, setPinPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const settings = useLiveQuery(() => idb.settings.get('app'), [], undefined);
  const permission = notificationPermission();

  const handleChangePassword = async () => {
    setPasswordMsg(null);

    // Avval lokal — u offline ham kirishni ta'minlaydi.
    const local = await settingsRepo.changePassword(currentPassword, newPassword);
    if (!local.ok) {
      setPasswordMsg({ text: local.error, ok: false });
      return;
    }

    // Server bo'lsa u yerda ham o'zgartiramiz, aks holda parollar ajralib qoladi.
    let text = 'Пароль изменён';
    if (api.apiConfigured) {
      const remote = await api.changePassword(currentPassword, newPassword);
      if (!remote.ok) {
        text = `Пароль изменён на устройстве. На сервере — нет: ${remote.error}`;
      }
    }

    setCurrentPassword(''); setNewPassword('');
    setPasswordMsg({ text, ok: true });
    showToast('Новый пароль сохранён');
  };

  const handleSetPin = async () => {
    setPinMsg(null);

    const local = await settingsRepo.setPin(pinPassword, newPin);
    if (!local.ok) {
      setPinMsg({ text: local.error, ok: false });
      return;
    }

    let text = 'PIN-код сохранён';
    if (api.apiConfigured) {
      const remote = await api.changePin(pinPassword, newPin);
      if (!remote.ok) text = `PIN сохранён на устройстве. На сервере — нет: ${remote.error}`;
    }

    setPinPassword(''); setNewPin('');
    setPinMsg({ text, ok: true });
    showToast('PIN-код сохранён');
  };

  const handleBackup = async () => {
    setBusy(true);
    try {
      const json = await exportBackupJson();
      downloadFile(`imran_backup_${todayStamp()}.json`, json, 'application/json');
      await settingsRepo.markBackupDone();
      showToast('Резервная копия сохранена');
      await notify('backup', '💾 Резервная копия', 'Файл сохранён');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFile = async (file: File) => {
    if (!confirm('Восстановление ЗАМЕНИТ все текущие данные. Продолжить?')) return;
    setBusy(true);
    try {
      const text = await file.text();
      const res = await restoreBackupJson(text);
      showToast(`Восстановлено записей: ${res.total}`);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleExportExcel = async () => {
    setBusy(true);
    try {
      const sheets = await buildAllSheets();
      await downloadExcel(`imran_${todayStamp()}.xlsx`, sheets);
      showToast('Excel сохранён');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleNotify = async (key: NotifyKey, next: boolean) => {
    if (next && permission !== 'granted') {
      const granted = await requestNotificationPermission();
      if (!granted) {
        showToast('Браузер не разрешил уведомления', 'error');
        return;
      }
    }
    await settingsRepo.setNotifyPref(key, next);
  };

  const handleWipe = async () => {
    if (!confirm('Удалить ВСЕ данные без возможности восстановления?')) return;
    if (!confirm('Точно? Сначала лучше сохранить резервную копию.')) return;
    setBusy(true);
    try {
      await idb.transaction(
        'rw',
        [
          idb.products, idb.invoices, idb.returns, idb.debts, idb.debtPayments,
          idb.incomes, idb.expenses, idb.budgets, idb.tasks, idb.goals,
          idb.goalContributions,
        ],
        async () => {
          await Promise.all([
            idb.products.clear(), idb.invoices.clear(), idb.returns.clear(),
            idb.debts.clear(), idb.debtPayments.clear(), idb.incomes.clear(),
            idb.expenses.clear(), idb.budgets.clear(), idb.tasks.clear(),
            idb.goals.clear(), idb.goalContributions.clear(),
          ]);
        },
      );
      showToast('Все данные удалены', 'error');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const notifyPrefs = settings?.notifications;

  return (
    <div className="pb-4 space-y-4">
      <div className="flex items-center gap-3 animate-fade-in-down">
        <div className="glass-circle w-11 h-11 flex items-center justify-center animate-float">
          <SettingsIcon className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold">Настройки</h1>
          <p className="text-xs opacity-50">Управление приложением</p>
        </div>
      </div>

      {settings?.mustChangePassword === 1 && (
        <div className="glass-card rounded-[20px] p-4 border border-amber-500/30 bg-amber-500/5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold text-sm text-amber-500">Стандартный пароль</div>
              <div className="text-xs opacity-60 mt-1 leading-relaxed">
                Сейчас используется пароль по умолчанию. Смените его ниже — это единственная
                защита данных на устройстве.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Тема */}
      <div className="glass-card rounded-[20px] p-4 flex items-center justify-between hover:scale-[1.02] transition-all duration-300">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0">
            {isDark ? <Moon className="w-5 h-5 text-purple-400" /> : <Sun className="w-5 h-5 text-yellow-500" />}
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">{isDark ? 'Тёмная тема' : 'Светлая тема'}</div>
            <div className="text-[10px] opacity-40">{isDark ? 'Чёрный + 3D' : 'Градиент'}</div>
          </div>
        </div>
        <button
          onClick={toggleTheme}
          className={`w-12 h-6 rounded-full transition-all relative shrink-0 ${
            isDark ? 'bg-gradient-to-r from-purple-500 to-violet-500' : 'bg-white/20'
          }`}
        >
          <div className={`w-5 h-5 bg-white rounded-full absolute top-0.5 transition-all shadow-lg ${
            isDark ? 'left-[22px]' : 'left-0.5'
          }`} />
        </button>
      </div>

      {/* Резервная копия */}
      <div className="glass-card rounded-[20px] p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5 text-green-500" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">Резервная копия</div>
            <div className="text-[10px] opacity-40">JSON-файл со всеми данными</div>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleBackup} disabled={busy}
            className="flex-1 py-3 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-semibold text-sm text-white hover:shadow-lg hover:shadow-purple-500/20 transition-all active:scale-[0.98] disabled:opacity-40"
          >
            Скачать
          </button>
          <button
            onClick={() => fileRef.current?.click()} disabled={busy}
            className="flex-1 py-3 glass-pill rounded-2xl font-semibold text-sm hover:scale-[1.02] transition-all disabled:opacity-40"
          >
            Восстановить
          </button>
        </div>
        <input
          ref={fileRef} type="file" accept="application/json,.json" className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleRestoreFile(f);
          }}
        />
        {settings?.lastBackupAt && (
          <div className="text-[10px] opacity-30 mt-2 text-center">
            Последняя: {formatDateTime(settings.lastBackupAt)}
          </div>
        )}
      </div>

      {/* Экспорт */}
      <div className="glass-card rounded-[20px] p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0">
            <Download className="w-5 h-5 text-blue-400" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">Экспорт в Excel</div>
            <div className="text-[10px] opacity-40">Каждый раздел — отдельный лист</div>
          </div>
        </div>
        <button
          onClick={handleExportExcel} disabled={busy}
          className="w-full py-3 bg-green-600/80 rounded-2xl font-semibold text-sm text-white hover:bg-green-600 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
        >
          <Upload className="w-4 h-4" /> Выгрузить .xlsx
        </button>
      </div>

      {/* Server: push va bulutdagi zaxira */}
      <ServerPanel />

      {/* Уведомления (TZ §8) */}
      <div className="glass-card rounded-[20px] p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5 text-amber-400" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">Уведомления</div>
            <div className="text-[10px] opacity-40">
              {permission === 'granted' ? 'Разрешены браузером'
                : permission === 'denied' ? 'Запрещены в настройках браузера'
                : 'Разрешение ещё не выдано'}
            </div>
          </div>
        </div>
        <div className="space-y-1">
          {NOTIFY_KEYS.map((key) => {
            const on = notifyPrefs?.[key] ?? true;
            return (
              <label
                key={key}
                className="flex items-center justify-between gap-3 py-2 border-b border-white/5 last:border-0 cursor-pointer"
              >
                <span className="text-xs min-w-0 truncate">{NOTIFY_LABELS[key]}</span>
                <button
                  onClick={() => handleToggleNotify(key, !on)}
                  className={`w-10 h-5 rounded-full transition-all relative shrink-0 ${
                    on ? 'bg-gradient-to-r from-purple-500 to-violet-500' : 'bg-white/15'
                  }`}
                >
                  <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow ${
                    on ? 'left-[22px]' : 'left-0.5'
                  }`} />
                </button>
              </label>
            );
          })}
        </div>
      </div>

      {/* Пароль */}
      <div className="glass-card rounded-[20px] p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-purple-400" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">Пароль</div>
            <div className="text-[10px] opacity-40">Хранится в виде хеша, не текстом</div>
          </div>
        </div>
        <div className="space-y-2">
          <input
            type="password" placeholder="Текущий пароль" value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <input
            type="password" placeholder="Новый пароль" value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleChangePassword()}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <button
            onClick={handleChangePassword}
            className="w-full py-3 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-semibold text-sm text-white hover:shadow-lg hover:shadow-purple-500/20 transition-all active:scale-[0.98]"
          >
            Сменить пароль
          </button>
          {passwordMsg && (
            <div className={`text-xs text-center font-medium ${passwordMsg.ok ? 'text-green-500' : 'text-red-400'}`}>
              {passwordMsg.text}
            </div>
          )}
        </div>
      </div>

      {/* PIN */}
      <div className="glass-card rounded-[20px] p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0">
            <span className="text-lg">🔑</span>
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">PIN-код</div>
            <div className="text-[10px] opacity-40">
              {settings?.pinHash ? 'Установлен' : 'Не установлен'} · 4–8 цифр
            </div>
          </div>
        </div>
        <div className="space-y-2">
          <input
            type="password" placeholder="Пароль для подтверждения" value={pinPassword}
            onChange={(e) => setPinPassword(e.target.value)}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40"
          />
          <input
            type="password" inputMode="numeric" placeholder="Новый PIN-код" value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && handleSetPin()}
            className="w-full glass-input rounded-2xl py-3 px-4 text-sm tracking-widest outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-40 placeholder:tracking-normal"
          />
          <button
            onClick={handleSetPin}
            className="w-full py-3 glass-pill rounded-2xl font-semibold text-sm hover:scale-[1.02] transition-all"
          >
            Сохранить PIN
          </button>
          {pinMsg && (
            <div className={`text-xs text-center font-medium ${pinMsg.ok ? 'text-green-500' : 'text-red-400'}`}>
              {pinMsg.text}
            </div>
          )}
        </div>
      </div>

      {/* Выход */}
      <div className="glass-card rounded-[20px] p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5 text-purple-500" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">Выйти</div>
            <div className="text-[10px] opacity-40">Заблокировать приложение</div>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="px-4 py-2.5 glass-pill rounded-full text-xs font-semibold hover:scale-105 active:scale-95 transition-all shrink-0"
        >
          Выйти
        </button>
      </div>

      {/* Опасная зона */}
      <div className="glass-card rounded-[20px] p-4 border-red-500/20">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 rounded-xl bg-red-500/10 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-red-400" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm text-red-400">Опасная зона</div>
            <div className="text-[10px] opacity-40">Удалить все данные</div>
          </div>
        </div>
        <button
          onClick={handleWipe} disabled={busy}
          className="w-full py-3 bg-red-500/10 border border-red-500/20 rounded-2xl font-semibold text-sm text-red-400 hover:bg-red-500/20 transition-all active:scale-[0.98] disabled:opacity-40"
        >
          Удалить все данные
        </button>
      </div>

      <div className="text-center opacity-20 text-[10px] mt-4">
        <p className="font-medium">Имран Окна</p>
        <p>v2.0.0</p>
      </div>
    </div>
  );
}
