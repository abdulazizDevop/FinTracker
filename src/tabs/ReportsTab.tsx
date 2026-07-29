import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle, BarChart3, CalendarClock, Coins, Lightbulb, Package,
  PieChart, Star, TrendingDown, TrendingUp, Wallet,
} from 'lucide-react';

import { idb } from '../db/schema';
import { SectionExport } from '../components/SectionExport';
import { showError, showToast } from '../components/Toast';
import { downloadExcel, todayStamp } from '../lib/backup';
import {
  buildTips, monthlyMetrics, periodReport, summarize,
  type MonthMetrics, type PeriodFilter, type Tip,
} from '../lib/analytics';
import {
  formatCurrency, formatDateTime, formatMonth, formatMonthShort, toDatetimeLocal,
} from '../lib/format';

const TIP_STYLE: Record<Tip['kind'], { icon: typeof Lightbulb; color: string }> = {
  profit: { icon: TrendingUp, color: 'text-green-500' },
  expense: { icon: TrendingDown, color: 'text-red-400' },
  stock: { icon: Package, color: 'text-amber-500' },
  debt: { icon: Coins, color: 'text-purple-400' },
  warning: { icon: AlertTriangle, color: 'text-red-500' },
};

export function ReportsTab() {
  const [view, setView] = useState<'analytics' | 'period'>('analytics');

  const invoices = useLiveQuery(() => idb.invoices.toArray(), [], []);
  const incomes = useLiveQuery(() => idb.incomes.toArray(), [], []);
  const expenses = useLiveQuery(() => idb.expenses.toArray(), [], []);
  const debts = useLiveQuery(() => idb.debts.toArray(), [], []);
  const payments = useLiveQuery(() => idb.debtPayments.toArray(), [], []);
  const products = useLiveQuery(() => idb.products.toArray(), [], []);
  const returns = useLiveQuery(() => idb.returns.toArray(), [], []);

  const data = useMemo(
    () => ({ invoices, incomes, expenses, debts, payments, returns }),
    [invoices, incomes, expenses, debts, payments, returns],
  );

  const months = useMemo(() => monthlyMetrics(data), [data]);
  const summary = useMemo(() => summarize(months), [months]);
  const tips = useMemo(
    () => buildTips({ ...data, products, summary }),
    [data, products, summary],
  );

  return (
    <div className="pb-4 space-y-4">
      <div className="flex items-center gap-3 animate-fade-in-down">
        <div className="glass-circle w-11 h-11 flex items-center justify-center animate-float">
          <PieChart className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold">Отчёт</h1>
          <p className="text-xs opacity-50">Аналитика и выгрузки</p>
        </div>
      </div>

      <div className="glass-segmented rounded-xl p-1 flex">
        <button
          onClick={() => setView('analytics')}
          className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all ${
            view === 'analytics' ? 'bg-purple-500 text-white shadow-lg shadow-purple-500/20' : 'opacity-40'
          }`}
        >
          Аналитика
        </button>
        <button
          onClick={() => setView('period')}
          className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all ${
            view === 'period' ? 'bg-purple-500 text-white shadow-lg shadow-purple-500/20' : 'opacity-40'
          }`}
        >
          За период
        </button>
      </div>

      {view === 'analytics'
        ? <AnalyticsView months={months} summary={summary} tips={tips} />
        : <PeriodView data={data} />}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// ANALITIKA
// ═══════════════════════════════════════════════════════════════

function AnalyticsView({
  months, summary, tips,
}: {
  months: MonthMetrics[];
  summary: ReturnType<typeof summarize>;
  tips: Tip[];
}) {
  const [openMonth, setOpenMonth] = useState<string | null>(months[0]?.month ?? null);

  const buildSheets = async () => [{
    name: 'Аналитика',
    rows: months.map((m) => ({
      'Месяц': formatMonth(m.month),
      'Продажи': Math.round(m.sales),
      'Поступления': Math.round(m.revenue),
      'Наличными': Math.round(m.revenueCash),
      'Переводом': Math.round(m.revenueTransfer),
      'Себестоимость': Math.round(m.cogs),
      'Валовая прибыль': Math.round(m.grossProfit),
      'Расходы': Math.round(m.expenses),
      'Чистая прибыль': Math.round(m.netProfit),
      'Закупки товара': Math.round(m.purchases),
      'Продано в долг': Math.round(m.creditGiven),
      'На реализации': Math.round(m.consignmentGiven),
      'Вернули товара': Math.round(m.goodsReturned),
    })),
  }];

  if (months.length === 0) {
    return (
      <div className="glass-card rounded-[24px] p-10 text-center animate-fade-in-scale">
        <BarChart3 className="w-10 h-10 mx-auto mb-3 opacity-30 animate-float" />
        <p className="text-sm font-semibold">Пока нет данных</p>
        <p className="text-xs opacity-40 mt-1">Пробейте первый чек — появится аналитика</p>
      </div>
    );
  }

  const current = months[0];
  const maxProfit = Math.max(...months.map((m) => Math.abs(m.netProfit)), 1);

  return (
    <div className="space-y-4">
      {/* Joriy oy */}
      <div className="glass-card rounded-[24px] p-5">
        <div className="flex items-center justify-between mb-4">
          <span className="text-xs opacity-50">{formatMonth(current.month)}</span>
          {summary.growthPercent !== null && (
            <span className={`text-xs font-bold flex items-center gap-1 ${
              summary.growthPercent >= 0 ? 'text-green-500' : 'text-red-400'
            }`}>
              {summary.growthPercent >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              {summary.growthPercent >= 0 ? '+' : ''}{summary.growthPercent.toFixed(0)}% к прошлому
            </span>
          )}
        </div>

        <div className="text-[10px] opacity-40 mb-1">Чистая прибыль</div>
        <div className={`text-3xl font-bold break-words animate-count-up ${
          current.netProfit >= 0 ? 'text-green-500' : 'text-red-400'
        }`}>
          {formatCurrency(current.netProfit)}
        </div>

        <div className="mt-4 pt-4 border-t border-white/10 space-y-2">
          <Line label="Поступления" value={current.revenue} tone="plus" />
          {/* Sverka uchun: pul qaysi kanal orqali kelgan */}
          {current.revenue > 0 && (
            <div className="flex justify-between text-[10px] opacity-40 pl-3 gap-2">
              <span>наличными {formatCurrency(current.revenueCash)}</span>
              <span>переводом {formatCurrency(current.revenueTransfer)}</span>
            </div>
          )}
          <Line label="Себестоимость проданного" value={-current.cogs} tone="minus" />
          <Line label="Расходы" value={-current.expenses} tone="minus" />
        </div>

        {(current.purchases > 0 || current.creditGiven > 0
          || current.consignmentGiven !== 0 || current.goodsReturned > 0) && (
          <div className="mt-3 pt-3 border-t border-white/10 space-y-1.5">
            <div className="text-[10px] opacity-30 uppercase tracking-wider mb-1.5">
              Справочно · в прибыль не входит
            </div>
            {current.purchases > 0 && (
              <div className="flex justify-between text-[11px] gap-2">
                <span className="opacity-50">Закуплено товара</span>
                <span className="font-semibold opacity-70">{formatCurrency(current.purchases)}</span>
              </div>
            )}
            {current.creditGiven > 0 && (
              <div className="flex justify-between text-[11px] gap-2">
                <span className="opacity-50">Продано в долг</span>
                <span className="font-semibold text-amber-500">{formatCurrency(current.creditGiven)}</span>
              </div>
            )}
            {current.consignmentGiven !== 0 && (
              <div className="flex justify-between text-[11px] gap-2">
                <span className="opacity-50">На реализации</span>
                <span className="font-semibold text-blue-400">{formatCurrency(current.consignmentGiven)}</span>
              </div>
            )}
            {current.goodsReturned > 0 && (
              <div className="flex justify-between text-[11px] gap-2">
                <span className="opacity-50">Вернули товара</span>
                <span className="font-semibold opacity-70">{formatCurrency(current.goodsReturned)}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Eng yaxshi / yomon oy */}
      <div className="grid grid-cols-2 gap-3 stagger-children">
        <div className="glass-card rounded-[20px] p-4 bg-gradient-to-br from-green-500/10 to-transparent">
          <div className="flex items-center gap-1 text-green-500 text-[10px] mb-1.5 font-semibold">
            <Star className="w-3 h-3" /> Лучший месяц
          </div>
          <div className="text-lg font-bold text-green-500 break-words">
            {formatCurrency(summary.bestMonth?.netProfit ?? 0)}
          </div>
          <div className="text-[10px] opacity-40 mt-1">
            {summary.bestMonth ? formatMonth(summary.bestMonth.month) : '—'}
          </div>
        </div>
        <div className="glass-card rounded-[20px] p-4 bg-gradient-to-br from-red-500/10 to-transparent">
          <div className="flex items-center gap-1 text-red-400 text-[10px] mb-1.5 font-semibold">
            <AlertTriangle className="w-3 h-3" /> Худший месяц
          </div>
          <div className="text-lg font-bold text-red-400 break-words">
            {formatCurrency(summary.worstMonth?.netProfit ?? 0)}
          </div>
          <div className="text-[10px] opacity-40 mt-1">
            {summary.worstMonth ? formatMonth(summary.worstMonth.month) : '—'}
          </div>
        </div>
      </div>

      {/* Jami */}
      <div className="glass-card rounded-[20px] p-4">
        <div className="text-[10px] font-bold uppercase tracking-wider opacity-50 mb-3">
          За всё время
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
          <Stat label="Продажи" value={summary.totals.sales} />
          <Stat label="Поступления" value={summary.totals.revenue} />
          <Stat label="Себестоимость" value={summary.totals.cogs} />
          <Stat label="Расходы" value={summary.totals.expenses} />
          <Stat label="Чистая прибыль" value={summary.totals.netProfit} accent />
          <div className="min-w-0">
            <div className="text-[10px] opacity-40 mb-0.5">Средняя наценка</div>
            <div className="text-sm font-bold text-purple-400">
              {summary.marginPercent !== null ? `${summary.marginPercent.toFixed(0)}%` : '—'}
            </div>
          </div>
        </div>
      </div>

      <SectionExport fileBase="analitika" buildSheets={buildSheets} />

      {/* Tavsiyalar */}
      {tips.length > 0 && (
        <div className="glass-card rounded-[20px] p-4">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider opacity-50 mb-3">
            <Lightbulb className="w-3.5 h-3.5" /> Рекомендации
          </div>
          <div className="space-y-2.5">
            {tips.map((tip, i) => {
              const { icon: Icon, color } = TIP_STYLE[tip.kind];
              return (
                <div key={i} className="glass-inner rounded-2xl p-3 flex items-start gap-2.5">
                  <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${color}`} />
                  <div className="min-w-0">
                    <div className={`text-xs font-bold ${color}`}>{tip.title}</div>
                    <div className="text-[11px] opacity-50 mt-1 leading-relaxed">{tip.detail}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Oylar bo'yicha */}
      <div className="glass-card rounded-[20px] p-4">
        <div className="text-[10px] font-bold uppercase tracking-wider opacity-50 mb-3">
          Динамика прибыли
        </div>
        <div className="space-y-1.5">
          {months.map((m) => {
            const open = openMonth === m.month;
            const width = (Math.abs(m.netProfit) / maxProfit) * 100;
            return (
              <div key={m.month}>
                <button
                  onClick={() => setOpenMonth(open ? null : m.month)}
                  className="w-full flex items-center gap-2 py-1.5 hover:opacity-100 transition-opacity text-left"
                >
                  <span className="text-[10px] opacity-40 w-11 shrink-0 font-medium">
                    {formatMonthShort(m.month)}
                  </span>
                  <div className="flex-1 min-w-0 h-2.5 bg-white/5 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        m.netProfit >= 0 ? 'bg-green-500/70' : 'bg-red-400/70'
                      }`}
                      style={{ width: `${width}%` }}
                    />
                  </div>
                  <span className={`text-[10px] font-bold w-16 text-right shrink-0 ${
                    m.netProfit >= 0 ? 'text-green-500' : 'text-red-400'
                  }`}>
                    {formatCurrency(m.netProfit)}
                  </span>
                </button>

                {open && (
                  <div className="glass-inner rounded-2xl p-3 my-1.5 space-y-1.5 animate-fade-in-scale">
                    <Detail label="Продажи" value={m.sales} />
                    <Detail label="Поступления" value={m.revenue} />
                    <Detail label="— наличными" value={m.revenueCash} muted />
                    <Detail label="— переводом" value={m.revenueTransfer} muted />
                    <Detail label="Себестоимость" value={m.cogs} />
                    <Detail label="Валовая прибыль" value={m.grossProfit} />
                    <Detail label="Расходы" value={m.expenses} />
                    {m.purchases > 0 && <Detail label="Закупки" value={m.purchases} muted />}
                    {m.creditGiven > 0 && <Detail label="Продано в долг" value={m.creditGiven} muted />}
                    {m.consignmentGiven !== 0 && <Detail label="На реализации" value={m.consignmentGiven} muted />}
                    {m.goodsReturned > 0 && <Detail label="Вернули товара" value={m.goodsReturned} muted />}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Line({ label, value, tone }: { label: string; value: number; tone: 'plus' | 'minus' }) {
  return (
    <div className="flex justify-between items-center gap-2">
      <span className="text-xs opacity-50 truncate">{label}</span>
      <span className={`text-sm font-bold shrink-0 ${tone === 'plus' ? 'text-green-500' : 'text-red-400'}`}>
        {tone === 'plus' ? '+' : '−'}{formatCurrency(Math.abs(value))}
      </span>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] opacity-40 mb-0.5">{label}</div>
      <div className={`text-sm font-bold truncate ${
        accent ? (value >= 0 ? 'text-green-500' : 'text-red-400') : 'opacity-80'
      }`}>
        {formatCurrency(value)}
      </div>
    </div>
  );
}

function Detail({ label, value, muted }: { label: string; value: number; muted?: boolean }) {
  return (
    <div className="flex justify-between text-[11px] gap-2">
      <span className={muted ? 'opacity-30' : 'opacity-50'}>{label}</span>
      <span className={`font-semibold shrink-0 ${muted ? 'opacity-50' : 'opacity-80'}`}>
        {formatCurrency(value)}
      </span>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// DAVR BO'YICHA HISOBOT (TZ §7)
// ═══════════════════════════════════════════════════════════════

/** Bugungi kun boshidan hozirgacha — sukut bo'yicha davr. */
function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0);
  return { from: toDatetimeLocal(start.toISOString()), to: toDatetimeLocal(now.toISOString()) };
}

const PRESETS: Array<{ label: string; days: number }> = [
  { label: 'Сегодня', days: 0 },
  { label: '7 дней', days: 7 },
  { label: '30 дней', days: 30 },
  { label: '90 дней', days: 90 },
];

function PeriodView({ data }: { data: Parameters<typeof periodReport>[0] }) {
  const initial = defaultRange();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [mode, setMode] = useState<PeriodFilter['mode']>('date');
  const [busy, setBusy] = useState(false);

  const filter = useMemo<PeriodFilter>(() => ({
    from: from ? new Date(from).toISOString() : '1970-01-01T00:00:00.000Z',
    to: to ? new Date(to).toISOString() : new Date().toISOString(),
    mode,
  }), [from, to, mode]);

  const report = useMemo(() => periodReport(data, filter), [data, filter]);

  const applyPreset = (days: number) => {
    const now = new Date();
    const start = days === 0
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0)
      : new Date(now.getTime() - days * 86_400_000);
    setFrom(toDatetimeLocal(start.toISOString()));
    setTo(toDatetimeLocal(now.toISOString()));
  };

  const exportExcel = async () => {
    setBusy(true);
    try {
      await downloadExcel(`otchet_${todayStamp()}.xlsx`, [{
        name: 'Отчёт',
        rows: [
          { 'Показатель': 'Период с', 'Значение': formatDateTime(filter.from) },
          { 'Показатель': 'Период по', 'Значение': formatDateTime(filter.to) },
          { 'Показатель': 'Точность', 'Значение': mode === 'time' ? 'по времени (до минуты)' : 'по дате' },
          { 'Показатель': 'Продаж, шт', 'Значение': report.salesCount },
          { 'Показатель': 'Продажи', 'Значение': Math.round(report.sales) },
          { 'Показатель': 'Поступления', 'Значение': Math.round(report.revenue) },
          { 'Показатель': '— наличными', 'Значение': Math.round(report.revenueCash) },
          { 'Показатель': '— переводом', 'Значение': Math.round(report.revenueTransfer) },
          { 'Показатель': 'Себестоимость', 'Значение': Math.round(report.cogs) },
          { 'Показатель': 'Валовая прибыль', 'Значение': Math.round(report.grossProfit) },
          { 'Показатель': 'Расходы', 'Значение': Math.round(report.expenses) },
          { 'Показатель': 'Чистая прибыль', 'Значение': Math.round(report.netProfit) },
          { 'Показатель': 'Закупки товара', 'Значение': Math.round(report.purchases) },
          { 'Показатель': 'Продано в долг', 'Значение': Math.round(report.debtGiven) },
          { 'Показатель': 'Собрано долгов', 'Значение': Math.round(report.debtCollected) },
          { 'Показатель': 'Передано на реализацию', 'Значение': Math.round(report.consignmentGiven) },
          { 'Показатель': 'Вернули товара', 'Значение': Math.round(report.goodsReturned) },
        ],
      }]);
      showToast('Отчёт сохранён');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-[20px] p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold opacity-60">
          <CalendarClock className="w-3.5 h-3.5" /> Период
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              onClick={() => applyPreset(p.days)}
              className="glass-pill px-3.5 py-2 rounded-full text-[11px] font-semibold whitespace-nowrap hover:scale-105 active:scale-95 transition-all"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          <div>
            <label className="text-[10px] opacity-40 px-1 mb-1 block">С</label>
            <input
              type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)}
              className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40"
            />
          </div>
          <div>
            <label className="text-[10px] opacity-40 px-1 mb-1 block">По</label>
            <input
              type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)}
              className="w-full glass-input rounded-2xl py-3 px-4 text-sm outline-none focus:ring-2 focus:ring-purple-500/40"
            />
          </div>
        </div>

        {/* TZ §7: sana bo'yicha yoki daqiqagacha vaqt bo'yicha */}
        <div className="glass-segmented rounded-xl p-1 flex">
          <button
            onClick={() => setMode('date')}
            className={`flex-1 py-2 rounded-xl text-[11px] font-semibold transition-all ${
              mode === 'date' ? 'bg-purple-500 text-white' : 'opacity-40'
            }`}
          >
            По дате
          </button>
          <button
            onClick={() => setMode('time')}
            className={`flex-1 py-2 rounded-xl text-[11px] font-semibold transition-all ${
              mode === 'time' ? 'bg-purple-500 text-white' : 'opacity-40'
            }`}
          >
            По времени (до минуты)
          </button>
        </div>

        <p className="text-[10px] opacity-40 leading-relaxed px-1">
          {mode === 'date'
            ? 'Учитывается дата операции — та, что вы указали при вводе.'
            : 'Учитывается момент создания записи в приложении, с точностью до минуты.'}
        </p>
      </div>

      {/* Natija */}
      <div className="glass-card rounded-[24px] p-5">
        <div className="text-[10px] opacity-40 mb-1">Чистая прибыль за период</div>
        <div className={`text-3xl font-bold break-words ${
          report.netProfit >= 0 ? 'text-green-500' : 'text-red-400'
        }`}>
          {formatCurrency(report.netProfit)}
        </div>

        <div className="mt-4 pt-4 border-t border-white/10 space-y-2">
          <Line label="Поступления" value={report.revenue} tone="plus" />
          {report.revenue > 0 && (
            <div className="flex justify-between text-[10px] opacity-40 pl-3 gap-2">
              <span>наличными {formatCurrency(report.revenueCash)}</span>
              <span>переводом {formatCurrency(report.revenueTransfer)}</span>
            </div>
          )}
          <Line label="Себестоимость проданного" value={-report.cogs} tone="minus" />
          <Line label="Расходы" value={-report.expenses} tone="minus" />
        </div>

        <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-2 gap-x-4 gap-y-2.5">
          <div className="min-w-0">
            <div className="text-[10px] opacity-40 mb-0.5">Продаж</div>
            <div className="text-sm font-bold opacity-80">{report.salesCount}</div>
          </div>
          <Stat label="Оборот продаж" value={report.sales} />
          <Stat label="Закуплено товара" value={report.purchases} />
          <Stat label="Валовая прибыль" value={report.grossProfit} />
          <Stat label="Продано в долг" value={report.debtGiven} />
          <Stat label="Собрано долгов" value={report.debtCollected} />
          <Stat label="На реализацию" value={report.consignmentGiven} />
          <Stat label="Вернули товара" value={report.goodsReturned} />
        </div>
      </div>

      <button
        onClick={exportExcel} disabled={busy}
        className="w-full py-4 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl font-bold text-white hover:shadow-lg hover:shadow-purple-500/30 transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
      >
        <Wallet className="w-4 h-4" /> {busy ? 'Готовим…' : 'Выгрузить в Excel'}
      </button>
    </div>
  );
}
