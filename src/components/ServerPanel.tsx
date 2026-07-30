import { useCallback, useEffect, useState } from 'react';
import {
  BellRing, Check, CloudOff, CloudUpload, Download, RefreshCw, Server,
  Smartphone, TriangleAlert,
} from 'lucide-react';

import * as api from '../lib/api';
import * as push from '../lib/push';
import { buildBackup, restoreBackupJson } from '../lib/backup';
import { markBackupDone } from '../db/repo/settings';
import { flush, subscribeSync, type SyncState } from '../lib/sync';
import { showError, showToast } from './Toast';
import { formatDateTime } from '../lib/format';

const STATUS_TEXT: Record<push.PushStatus, string> = {
  unsupported: 'Браузер не поддерживает',
  'ios-not-installed': 'Добавьте на экран «Домой»',
  'no-server': 'Сервер не настроен',
  denied: 'Запрещено в браузере',
  off: 'Выключены',
  on: 'Включены',
};

/**
 * Server bilan bog'liq sozlamalar (TZ §8 push, §3 zaxira).
 *
 * Backend ixtiyoriy: `VITE_API_URL` berilmagan bo'lsa panel nima yo'qligini
 * tushuntiradi va ilova lokal rejimda ishlaydi.
 */
export function ServerPanel() {
  const [info, setInfo] = useState<api.HealthInfo | null>(null);
  const [checking, setChecking] = useState(true);
  const [pushStatus, setPushStatus] = useState<push.PushStatus>('off');
  const [backups, setBackups] = useState<api.BackupMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [sync, setSync] = useState<SyncState>({ status: 'off' });

  useEffect(() => subscribeSync(setSync), []);

  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      const health = await api.health();
      setInfo(health);
      setPushStatus(await push.getStatus());
      if (health && api.hasToken()) setBackups(await api.listBackups());
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const togglePush = async () => {
    setBusy(true);
    try {
      if (pushStatus === 'on') {
        await push.disablePush();
        setPushStatus('off');
        showToast('Push-уведомления выключены');
      } else {
        const res = await push.enablePush();
        setPushStatus(res.status);
        if (res.ok) showToast('Push-уведомления включены');
        else showToast(res.error ?? 'Не удалось включить', 'error');
      }
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const testPush = async () => {
    setBusy(true);
    try {
      const res = await api.sendTestPush();
      showToast(res.ok ? 'Отправлено — проверьте уведомления' : res.error ?? 'Ошибка', res.ok ? 'success' : 'error');
    } finally {
      setBusy(false);
    }
  };

  const uploadBackup = async () => {
    setBusy(true);
    try {
      const payload = await buildBackup();
      const res = await api.uploadBackup(payload, 'вручную', 'manual');
      if (res.ok) {
        await markBackupDone();
        setBackups(await api.listBackups());
        showToast('Копия сохранена на сервере');
      } else {
        showToast(res.error ?? 'Не удалось сохранить', 'error');
      }
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const restoreFromServer = async () => {
    if (!confirm('Восстановление с сервера ЗАМЕНИТ все данные на этом устройстве. Продолжить?')) return;
    setBusy(true);
    try {
      const payload = await api.fetchLatestBackup();
      if (!payload) { showToast('На сервере нет копий', 'error'); return; }
      const res = await restoreBackupJson(JSON.stringify(payload));
      showToast(`Восстановлено записей: ${res.total}`);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  // ── Server umuman sozlanmagan ────────────────────────────────
  if (!api.apiConfigured) {
    return (
      <div className="glass-card rounded-[20px] p-4">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0">
            <CloudOff className="w-5 h-5 opacity-50" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">Работа без сервера</div>
            <div className="text-[10px] opacity-40">Все данные только на этом устройстве</div>
          </div>
        </div>
        <p className="text-[11px] opacity-50 leading-relaxed">
          Приложение полностью работает офлайн. Сервер добавил бы push-уведомления
          при закрытом приложении и резервные копии в облаке.
        </p>
      </div>
    );
  }

  const online = info !== null;

  return (
    <div className="glass-card rounded-[20px] p-4 space-y-4">
      {/* Ulanish holati */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-10 h-10 glass-pill rounded-xl flex items-center justify-center shrink-0 ${
            online ? 'text-green-500' : 'text-red-400'
          }`}>
            {online ? <Server className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">
              {checking ? 'Проверяем сервер…' : online ? 'Сервер на связи' : 'Сервер недоступен'}
            </div>
            <div className="text-[10px] opacity-40 truncate">
              {online
                ? api.hasToken() ? 'Авторизовано' : 'Нужен вход — перезайдите в приложение'
                : 'Приложение работает офлайн'}
            </div>
          </div>
        </div>
        <button
          onClick={refresh} disabled={checking}
          className="glass-pill w-9 h-9 rounded-xl flex items-center justify-center active:scale-90 transition-all shrink-0"
        >
          <RefreshCw className={`w-4 h-4 opacity-60 ${checking ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Push */}
      <div className="border-t border-white/10 pt-4">
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <BellRing className={`w-4 h-4 shrink-0 ${pushStatus === 'on' ? 'text-green-500' : 'opacity-40'}`} />
            <div className="min-w-0">
              <div className="text-sm font-semibold">Push при закрытом приложении</div>
              <div className="text-[10px] opacity-40">{STATUS_TEXT[pushStatus]}</div>
            </div>
          </div>
          <button
            onClick={togglePush}
            disabled={busy || !online || pushStatus === 'unsupported' || pushStatus === 'denied'}
            className={`w-12 h-6 rounded-full transition-all relative shrink-0 disabled:opacity-30 ${
              pushStatus === 'on' ? 'bg-gradient-to-r from-purple-500 to-violet-500' : 'bg-white/15'
            }`}
          >
            <div className={`w-5 h-5 bg-white rounded-full absolute top-0.5 transition-all shadow-lg ${
              pushStatus === 'on' ? 'left-[26px]' : 'left-0.5'
            }`} />
          </button>
        </div>

        {pushStatus === 'ios-not-installed' && (
          <div className="glass-inner rounded-2xl p-3 flex items-start gap-2 mt-2">
            <Smartphone className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <p className="text-[11px] opacity-60 leading-relaxed">
              На iPhone push работает только для установленного приложения.
              Откройте меню «Поделиться» в Safari и выберите «На экран „Домой“»,
              затем запустите приложение с иконки.
            </p>
          </div>
        )}

        {pushStatus === 'denied' && (
          <p className="text-[11px] opacity-50 leading-relaxed mt-2">
            Уведомления запрещены в настройках браузера для этого сайта.
            Разрешите их там, затем вернитесь сюда.
          </p>
        )}

        {pushStatus === 'on' && (
          <button
            onClick={testPush} disabled={busy}
            className="w-full mt-2 py-2.5 glass-pill rounded-xl text-[11px] font-semibold active:scale-95 transition-all disabled:opacity-40"
          >
            Отправить проверочное уведомление
          </button>
        )}
      </div>

      {/* Serverdagi zaxira */}
      <div className="border-t border-white/10 pt-4">
        <div className="flex items-center gap-2 mb-3">
          <CloudUpload className="w-4 h-4 opacity-50 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold">Копии на сервере</div>
            <div className="text-[10px] opacity-40">
              {backups.length > 0
                ? `Последняя: ${formatDateTime(backups[0].created_at)}`
                : 'Пока нет копий'}
            </div>
          </div>
        </div>

        {/* Avtomatik saqlash holati — foydalanuvchi ishonchi uchun */}
        <div className="glass-inner rounded-2xl p-3 mb-3 flex items-start gap-2">
          {sync.status === 'error'
            ? <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            : sync.status === 'syncing' || sync.status === 'pending'
              ? <RefreshCw className={`w-4 h-4 shrink-0 mt-0.5 text-purple-400 ${sync.status === 'syncing' ? 'animate-spin' : ''}`} />
              : <Check className="w-4 h-4 shrink-0 mt-0.5 text-green-500" />}
          <div className="min-w-0">
            <div className="text-[11px] font-semibold">
              {sync.status === 'error' ? 'Автосохранение не прошло'
                : sync.status === 'syncing' ? 'Сохраняем…'
                : sync.status === 'pending' ? 'Есть несохранённые изменения'
                : 'Данные сохраняются автоматически'}
            </div>
            <div className="text-[10px] opacity-40 mt-0.5 leading-relaxed">
              {sync.status === 'error'
                ? sync.error
                : sync.status !== 'off' && sync.lastAt
                  ? `Последняя запись: ${formatDateTime(sync.lastAt)}`
                  : 'После первого изменения копия уйдёт на сервер'}
            </div>
            {(sync.status === 'pending' || sync.status === 'error') && (
              <button
                onClick={() => { void flush(true); }}
                className="mt-2 glass-pill px-3 py-1.5 rounded-full text-[10px] font-semibold active:scale-95 transition-all"
              >
                Сохранить сейчас
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={uploadBackup} disabled={busy || !online || !api.hasToken()}
            className="py-3 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-semibold text-xs text-white active:scale-[0.98] transition-all disabled:opacity-30 flex items-center justify-center gap-1.5"
          >
            <CloudUpload className="w-3.5 h-3.5" /> Сохранить
          </button>
          <button
            onClick={restoreFromServer} disabled={busy || !online || backups.length === 0}
            className="py-3 glass-pill rounded-2xl font-semibold text-xs active:scale-95 transition-all disabled:opacity-30 flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Восстановить
          </button>
        </div>

        {backups.length > 0 && (
          <div className="text-[10px] opacity-30 mt-2 text-center">
            Хранится копий: {backups.length}
          </div>
        )}
      </div>
    </div>
  );
}
