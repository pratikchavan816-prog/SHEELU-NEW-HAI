import { createContext, useContext } from 'react';
import { useI18n } from '../i18n.jsx';

/* --------------------------------------------------------------- helpers */

/** Inline bilingual string: bi('English text', 'हिंदी टेक्स्ट'). */
export function useBi() {
  const { lang } = useI18n();
  return (en, hi) => (lang === 'hi' && hi ? hi : en);
}

export const inr = (value) =>
  `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function fmtDate(iso, lang = 'en') {
  if (!iso) return '—';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function fmtTime(value) {
  if (!value) return '—';
  const [h, m] = String(value).split(':').map(Number);
  if (Number.isNaN(h)) return String(value);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m || 0).padStart(2, '0')} ${suffix}`;
}

export function fmtDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const todayISO = () => new Date().toISOString().slice(0, 10);

export function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------ components */

const TONE_CLASS = {
  ok: 'status-confirmed',
  warn: 'status-pending',
  bad: 'status-cancelled',
  info: 'badge-soft',
};

export function StatusChip({ status, meta }) {
  const bi = useBi();
  const info = meta || { tone: 'info', en: status, hi: status };
  const tone = TONE_CLASS[info.tone] || 'badge-soft';
  return <span className={`status-chip ${tone}`}>{bi(info.en, info.hi)}</span>;
}

export function Notice({ tone = 'info', children, onRetry, retryLabel }) {
  const cls =
    tone === 'error' ? 'notice notice-error' : tone === 'ok' ? 'notice notice-ok' : 'notice notice-warn';
  return (
    <div className={cls} role={tone === 'error' ? 'alert' : 'status'}>
      <span>{children}</span>
      {onRetry && (
        <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>
          {retryLabel || 'Retry'}
        </button>
      )}
    </div>
  );
}

export function Loading({ label }) {
  const bi = useBi();
  return (
    <div className="loading-block" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label || bi('Loading…', 'लोड हो रहा है…')}</span>
    </div>
  );
}

export function Tabs({ tabs, active, onChange }) {
  const bi = useBi();
  return (
    <div className="admin-tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          className={`tab${active === tab.id ? ' active' : ''}`}
          onClick={() => onChange(tab.id)}
        >
          {bi(tab.en, tab.hi)}
          {tab.count ? <span className="tab-count">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, hint }) {
  return (
    <div className="stat">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
      {hint ? <span className="cell-sub">{hint}</span> : null}
    </div>
  );
}

export function Empty({ children }) {
  return <p className="empty">{children}</p>;
}

export function Field({ label, hint, children, htmlFor }) {
  return (
    <label className="field" htmlFor={htmlFor}>
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="help">{hint}</span> : null}
    </label>
  );
}

export const BiContext = createContext(null);
export const useBiContext = () => useContext(BiContext);
