import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HandCoins, ListChecks, Package, PieChart, Settings, Store, Target, Wallet,
} from 'lucide-react';

import { Animated3DBackground } from './AnimatedBackground';
import { useTheme } from './context/ThemeContext';
import { BellToggle } from './components/BellToggle';
import { ToastHost, showToast } from './components/Toast';
import { RestorePrompt } from './components/RestorePrompt';

import { OperationsTab } from './tabs/OperationsTab';
import { CashTab } from './tabs/CashTab';
import { ProductsTab } from './tabs/ProductsTab';
import { DebtsTab } from './tabs/DebtsTab';
import { ReportsTab } from './tabs/ReportsTab';
import { PlanTab } from './tabs/PlanTab';
import { SettingsTab } from './tabs/SettingsTab';

import { runMigration } from './db/migrate';
import { idb } from './db/schema';
import * as settingsRepo from './db/repo/settings';
import * as tasksRepo from './db/repo/tasks';
import * as api from './lib/api';
import { syncReminders } from './lib/push';
import { checkRestoreOffer, startSync, type RestoreOffer } from './lib/sync';
import { notify, requestNotificationPermission } from './lib/notify';
import { formatDateTime } from './lib/format';

// ===== SESSIYA =====
// Eski kodda bu oddiy `'1'` bayrog'i edi va muddati yo'q edi. Endi muddatli:
// 12 soatdan keyin qayta parol so'raladi. Bu hali ham client tomonda —
// haqiqiy tekshiruv Faza 5 da serverga ko'chadi.
const SESSION_KEY = 'imran_session_until';
const SESSION_HOURS = 12;

function hasValidSession(): boolean {
  try {
    const until = localStorage.getItem(SESSION_KEY);
    return until !== null && Number(until) > Date.now();
  } catch {
    return false;
  }
}

function openSession(): void {
  try {
    localStorage.setItem(SESSION_KEY, String(Date.now() + SESSION_HOURS * 3_600_000));
  } catch { /* private mode */ }
}

function closeSession(): void {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}

type TabId = 'operations' | 'cash' | 'products' | 'debts' | 'reports' | 'plan' | 'settings';

const TABS: Array<{ id: TabId; icon: typeof ListChecks; label: string }> = [
  { id: 'operations', icon: ListChecks, label: 'Операции' },
  { id: 'cash', icon: Store, label: 'Касса' },
  { id: 'products', icon: Package, label: 'Товары' },
  { id: 'debts', icon: HandCoins, label: 'Долги' },
  { id: 'reports', icon: PieChart, label: 'Отчёт' },
  { id: 'plan', icon: Target, label: 'План' },
  { id: 'settings', icon: Settings, label: 'Ещё' },
];

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const [activeTab, setActiveTab] = useState<TabId>('operations');
  const [ready, setReady] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(hasValidSession);

  const [restoreOffer, setRestoreOffer] = useState<RestoreOffer | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [lockSeconds, setLockSeconds] = useState(0);
  const [checking, setChecking] = useState(false);

  // ===== MIGRATSIYA =====
  useEffect(() => {
    let cancelled = false;
    runMigration()
      .then((report) => {
        if (cancelled) return;
        if (report.ran) {
          const moved = report.incomes + report.expenses + report.invoices
            + report.debts + report.goals + report.tasks + report.budgets;
          showToast(`Данные перенесены: ${moved} записей`);
        }
      })
      .catch(() => {
        if (!cancelled) showToast('Не удалось перенести старые данные', 'error');
      })
      .finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, []);

  // ===== BLOKLASH TAYMERI =====
  useEffect(() => {
    if (lockSeconds <= 0) return;
    const t = setTimeout(() => setLockSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [lockSeconds]);

  // Ekran ochilganda amaldagi blokni tekshiramiz.
  useEffect(() => {
    if (isAuthenticated || !ready) return;
    settingsRepo.getLockState().then((lock) => {
      if (lock.locked) setLockSeconds(lock.secondsLeft);
    });
  }, [isAuthenticated, ready]);

  const handleLogin = useCallback(async () => {
    if (checking || lockSeconds > 0) return;
    setChecking(true);
    setAuthError(null);
    try {
      // Lokal tekshiruv birinchi — u internetsiz ham ishlaydi va ilovaga
      // kirishning yagona shartidir.
      const res = await settingsRepo.verifyPassword(passwordInput);
      if (res.ok) {
        openSession();
        setIsAuthenticated(true);

        // Server bo'lsa, o'sha parol bilan token ham olamiz — push va
        // bulutdagi zaxira uchun kerak. Muvaffaqiyatsiz bo'lsa kirish
        // baribir davom etadi.
        if (api.apiConfigured) {
          void api.login(passwordInput);
        }

        setPasswordInput('');
        showToast('Добро пожаловать!');
        return;
      }
      if (res.reason === 'locked') {
        setLockSeconds(res.secondsLeft);
        setAuthError(`Слишком много попыток. Подождите ${res.secondsLeft} с.`);
      } else {
        setAuthError(`Неверный пароль. Осталось попыток: ${res.attemptsLeft}`);
      }
    } catch {
      setAuthError('Не удалось проверить пароль');
    } finally {
      setChecking(false);
    }
  }, [checking, lockSeconds, passwordInput]);

  const handleLogout = useCallback(() => {
    closeSession();
    api.setToken(null);
    setIsAuthenticated(false);
    setActiveTab('operations');
  }, []);

  // ===== VAZIFA ESLATMALARI (TZ §10) =====
  // Muddatdan **oldin** ogohlantiramiz: bir sutka, bir soat va muddat
  // kelganda. Har bosqich bir marta ishlaydi.
  //
  // Ilova yopiq bo'lganda bu ishlamaydi — buning uchun Faza 5 da server
  // push qo'shiladi.
  const remindedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isAuthenticated || !ready) return;

    const check = async () => {
      try {
        const pending = await tasksRepo.pendingReminders();
        for (const { task, stage, label } of pending) {
          const key = `${task.id}:${stage}`;
          if (remindedRef.current.has(key)) continue;
          remindedRef.current.add(key);

          const overdue = task.dueAt !== null && new Date(task.dueAt).getTime() < Date.now();
          await notify(
            'task',
            overdue ? '⏰ Просрочена задача' : `⏰ Задача — ${label}`,
            `${task.title}${task.dueAt ? `\n${formatDateTime(task.dueAt)}` : ''}`,
          );
        }
      } catch { /* eslatma ikkinchi darajali */ }
    };

    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [isAuthenticated, ready]);

  // Bildirishnoma ruxsatini kirgandan keyin so'raymiz — brauzer buni
  // foydalanuvchi harakatidan keyin qabul qiladi.
  useEffect(() => {
    if (isAuthenticated) void requestNotificationPermission();
  }, [isAuthenticated]);

  // ===== SERVERGA AVTOMATIK ZAXIRA =====
  // Ma'lumot IndexedDB da yashaydi, ya'ni brauzer keshini tozalash yoki
  // telefonni almashtirish uni yo'q qiladi. Har o'zgarishdan keyin nusxa
  // o'zi serverga ketadi, baza bo'sh bo'lsa esa tiklash taklif qilinadi.
  useEffect(() => {
    if (!isAuthenticated || !ready || !api.apiConfigured) return;

    startSync();

    let cancelled = false;
    // Token kirishdan keyin biroz kechikib keladi — kutib olamiz.
    const t = setTimeout(() => {
      checkRestoreOffer()
        .then((offer) => { if (!cancelled && offer) setRestoreOffer(offer); })
        .catch(() => { /* server yo'q bo'lsa taklif ham yo'q */ });
    }, 2500);

    return () => { cancelled = true; clearTimeout(t); };
  }, [isAuthenticated, ready]);

  // ===== ESLATMALARNI SERVERGA SINXRONLASH =====
  // Server ochiq vazifalarning muddatlarini bilishi kerak — u ilova yopiq
  // bo'lganda push yuboradi. Butun `tasks` jadvalini sync qilish shart emas:
  // faqat {id, dueAt, title} yetarli.
  useEffect(() => {
    if (!isAuthenticated || !ready || !api.apiConfigured) return;

    let cancelled = false;
    const sync = async () => {
      try {
        const open = await idb.tasks.where('archived').equals(0).toArray();
        if (!cancelled) await syncReminders(open);
      } catch { /* server yo'q bo'lsa lokal eslatma qoladi */ }
    };

    void sync();
    // Vazifa qo'shilishi/o'zgarishi darhol emas, keyingi tsiklda yuboriladi —
    // har tugma bosilishida so'rov yubormaslik uchun.
    const timer = setInterval(sync, 5 * 60_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [isAuthenticated, ready]);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black text-white">
        <div className="text-center">
          <div className="w-10 h-10 mx-auto mb-3 rounded-full border-2 border-purple-500 border-t-transparent animate-spin" />
          <p className="text-xs opacity-50">Загрузка данных…</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen max-w-lg mx-auto relative transition-theme ${
      isDark ? 'bg-black text-white' : 'text-gray-900'
    }`}>
      <ToastHost />

      {!isAuthenticated && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(20px)' }}
        >
          <div className="glass-card-strong w-full max-w-xs p-6 rounded-[28px] animate-fade-in-scale">
            <div className="text-center mb-6">
              <div className="w-16 h-16 glass-circle mx-auto mb-4 flex items-center justify-center">
                <Wallet className="w-8 h-8 text-purple-500" />
              </div>
              <h2 className="text-xl font-bold mb-1">Имран Окна</h2>
              <p className="text-xs opacity-50">Введите пароль для входа</p>
            </div>
            <div className="space-y-3">
              <input
                type="password"
                placeholder="Пароль"
                value={passwordInput}
                disabled={lockSeconds > 0 || checking}
                onChange={(e) => { setPasswordInput(e.target.value); setAuthError(null); }}
                onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                className="w-full glass-input rounded-2xl py-4 px-5 text-center text-lg font-bold tracking-widest outline-none focus:ring-2 focus:ring-purple-500/40 placeholder:opacity-30 disabled:opacity-40"
              />
              {authError && <p className="text-red-400 text-xs text-center">{authError}</p>}
              {lockSeconds > 0 && (
                <p className="text-amber-400 text-xs text-center">
                  Вход заблокирован ещё {lockSeconds} с.
                </p>
              )}
              <button
                onClick={handleLogin}
                disabled={lockSeconds > 0 || checking}
                className="w-full py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40"
              >
                {checking ? 'Проверяем…' : 'Войти'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isAuthenticated && restoreOffer && (
        <RestorePrompt
          offer={restoreOffer}
          onDone={() => setRestoreOffer(null)}
          onDismiss={() => setRestoreOffer(null)}
        />
      )}

      {isDark && <Animated3DBackground />}

      <div className="flex items-center justify-end px-4 py-2 relative z-10 animate-fade-in-down gap-3">
        <BellToggle onToggle={toggleTheme} isDark={isDark} />
      </div>

      <div
        className="px-4 pt-2 pb-40 relative z-10 overflow-x-hidden"
        style={{ paddingTop: 'calc(8px + var(--sat, 0px))' }}
      >
        {activeTab === 'operations' && <OperationsTab />}
        {activeTab === 'cash' && <CashTab />}
        {activeTab === 'products' && <ProductsTab />}
        {activeTab === 'debts' && <DebtsTab />}
        {activeTab === 'reports' && <ReportsTab />}
        {activeTab === 'plan' && <PlanTab />}
        {activeTab === 'settings' && (
          <SettingsTab toggleTheme={toggleTheme} isDark={isDark} onLogout={handleLogout} />
        )}
      </div>

      <div
        className="fixed bottom-0 left-0 right-0 flex justify-center z-40 px-2"
        style={{ paddingBottom: 'calc(12px + var(--sab, 0px))' }}
      >
        <div className="glass-card-strong rounded-[22px] px-1.5 py-1.5 flex items-center gap-0.5 animate-fade-in-up max-w-full overflow-x-auto scrollbar-hide">
          {TABS.map((tab, idx) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center gap-0.5 py-2 px-2.5 min-w-[52px] shrink-0 rounded-[16px] transition-all duration-300 ease-out ${
                activeTab === tab.id
                  ? isDark
                    ? 'bg-gradient-to-b from-purple-500/30 to-violet-500/10 text-purple-400 scale-105'
                    : 'bg-white/50 text-purple-600 scale-105 shadow-inner'
                  : 'opacity-40 hover:opacity-70 active:scale-95'
              }`}
              style={{ animationDelay: `${idx * 0.06}s` }}
            >
              <tab.icon className={`w-5 h-5 shrink-0 ${
                activeTab === tab.id && isDark ? 'drop-shadow-[0_0_8px_rgba(168,85,247,0.5)]' : ''
              }`} />
              <span className="text-[9px] font-semibold whitespace-nowrap">{tab.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
