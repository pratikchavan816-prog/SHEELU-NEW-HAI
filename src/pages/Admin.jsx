import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import {
  buildBookingMessage,
  formatDate,
  formatDateTime,
  formatINR,
  formatTime,
  normalizePhone,
  shortRef,
  statusKey,
  whatsappLink,
} from '../lib/salon.js';
import { WhatsAppIcon, CheckIcon, CloseIcon, ClockIcon, UsersIcon } from '../components/Icons.jsx';

const STATUSES = ['pending', 'confirmed', 'cancelled'];

export default function Admin() {
  const { t, lang } = useI18n();
  const { supabase, user, salonWhatsApp, refreshSalonSettings, config } = useApp();

  const [appointments, setAppointments] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [logins, setLogins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState('all');
  const [updating, setUpdating] = useState('');
  const [actionError, setActionError] = useState('');

  const [waNumber, setWaNumber] = useState(salonWhatsApp || '');
  const [waSaving, setWaSaving] = useState(false);
  const [waSaved, setWaSaved] = useState(false);
  const [waError, setWaError] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [apptRes, profileRes, loginRes] = await Promise.all([
      supabase
        .from('appointments')
        .select('*')
        .order('appointment_date', { ascending: false })
        .order('appointment_time', { ascending: false }),
      supabase
        .from('profiles')
        .select('id, full_name, phone, email, role, created_at, updated_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('login_events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200),
    ]);
    setLoading(false);

    const firstError = apptRes.error || profileRes.error || loginRes.error;
    setLoadError(
      firstError
        ? `${firstError.message} — ${t('admin.setupHint')}`
        : ''
    );
    setAppointments(apptRes.data || []);
    setCustomers(profileRes.data || []);
    setLogins(loginRes.data || []);
  }, [supabase, t]);

  useEffect(() => {
    if (supabase && user) loadAll();
  }, [supabase, user, loadAll]);

  useEffect(() => {
    if (salonWhatsApp) setWaNumber(salonWhatsApp);
  }, [salonWhatsApp]);

  async function changeStatus(id, status) {
    setUpdating(id);
    setActionError('');
    const { error } = await supabase.from('appointments').update({ status }).eq('id', id);
    setUpdating('');
    if (error) {
      setActionError(error.message);
      return;
    }
    setAppointments((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item))
    );
  }

  async function saveWhatsApp(event) {
    event.preventDefault();
    setWaError('');
    setWaSaved(false);
    const digits = normalizePhone(waNumber);
    if (digits.length < 10) {
      setWaError(t('admin.waInvalid'));
      return;
    }
    setWaSaving(true);
    const { error } = await supabase
      .from('settings')
      .upsert({ key: 'salon_whatsapp', value: digits, updated_at: new Date().toISOString() });
    setWaSaving(false);
    if (error) {
      setWaError(error.message);
      return;
    }
    await refreshSalonSettings();
    setWaSaved(true);
  }

  const lastLoginByUser = useMemo(() => {
    const map = new Map();
    for (const event of logins) {
      if (!map.has(event.user_id)) map.set(event.user_id, event);
    }
    return map;
  }, [logins]);

  const counts = useMemo(
    () => ({
      all: appointments.length,
      pending: appointments.filter((a) => a.status === 'pending').length,
      confirmed: appointments.filter((a) => a.status === 'confirmed').length,
      cancelled: appointments.filter((a) => a.status === 'cancelled').length,
      revenue: appointments
        .filter((a) => a.status === 'confirmed')
        .reduce((sum, a) => sum + (a.price_inr || 0), 0),
    }),
    [appointments]
  );

  const visible = filter === 'all' ? appointments : appointments.filter((a) => a.status === filter);

  return (
    <div className="container section">
      <div className="page-head">
        <div>
          <span className="eyebrow">{t('admin.lead')}</span>
          <h1>{t('admin.title')}</h1>
          <p className="lead">{user?.email}</p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn btn-outline btn-sm" onClick={loadAll} disabled={loading}>
            {t('admin.refresh')}
          </button>
          <Link className="btn btn-ghost btn-sm" to="/setup">
            {t('nav.setup')}
          </Link>
        </div>
      </div>

      {loadError && <div className="notice notice-error">{loadError}</div>}
      {actionError && <div className="notice notice-error">{actionError}</div>}

      <div className="stat-grid">
        <div className="stat">
          <span className="stat-label">{t('admin.stat.total')}</span>
          <span className="stat-value">{counts.all}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('status.pending')}</span>
          <span className="stat-value gold">{counts.pending}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('status.confirmed')}</span>
          <span className="stat-value ok">{counts.confirmed}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('status.cancelled')}</span>
          <span className="stat-value danger">{counts.cancelled}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('admin.stat.customers')}</span>
          <span className="stat-value">{customers.length}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('admin.stat.revenue')}</span>
          <span className="stat-value gold">{formatINR(counts.revenue)}</span>
        </div>
      </div>

      <section className="card">
        <div className="section-head">
          <h2 className="section-title">
            <ClockIcon style={{ width: 18, height: 18 }} /> {t('admin.appointments')}
          </h2>
          <div className="filter-row">
            {['all', ...STATUSES].map((key) => (
              <button
                type="button"
                key={key}
                className={`chip${filter === key ? ' active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {key === 'all' ? t('admin.filterAll') : t(`status.${key}`)}
                <span className="chip-count">
                  {key === 'all' ? counts.all : counts[key]}
                </span>
              </button>
            ))}
          </div>
        </div>

        {loading && (
          <p className="help">
            <span className="spinner" aria-hidden="true" /> {t('common.loading')}
          </p>
        )}

        {!loading && visible.length === 0 && <p className="help">{t('admin.noAppointments')}</p>}

        {visible.length > 0 && (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('admin.col.customer')}</th>
                    <th>{t('admin.col.service')}</th>
                    <th>{t('admin.col.date')}</th>
                    <th>{t('admin.col.time')}</th>
                    <th>{t('admin.col.price')}</th>
                    <th>{t('admin.col.status')}</th>
                    <th>{t('admin.col.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((item) => (
                    <tr key={item.id}>
                      <td data-label={t('admin.col.customer')}>
                        <strong>{item.customer_name}</strong>
                        {item.customer_phone && <div className="cell-sub">{item.customer_phone}</div>}
                        <div className="cell-sub">
                          {t('book.reference')}: {shortRef(item.id)}
                        </div>
                      </td>
                      <td data-label={t('admin.col.service')}>{item.service_name}</td>
                      <td data-label={t('admin.col.date')}>{formatDate(item.appointment_date, lang)}</td>
                      <td data-label={t('admin.col.time')}>{formatTime(item.appointment_time, lang)}</td>
                      <td data-label={t('admin.col.price')}>{formatINR(item.price_inr)}</td>
                      <td data-label={t('admin.col.status')}>
                        <span className={`status-chip status-${statusKey(item.status)}`}>
                          {t(`status.${statusKey(item.status)}`)}
                        </span>
                      </td>
                      <td data-label={t('admin.col.actions')}>
                        <div className="action-row">
                          <select
                            className="input input-sm"
                            value={statusKey(item.status)}
                            disabled={updating === item.id}
                            onChange={(event) => changeStatus(item.id, event.target.value)}
                            aria-label={t('admin.col.status')}
                          >
                            {STATUSES.map((status) => (
                              <option key={status} value={status}>
                                {t(`status.${status}`)}
                              </option>
                            ))}
                          </select>
                          {salonWhatsApp && (
                            <a
                              className="btn btn-wa btn-sm"
                              href={whatsappLink(
                                salonWhatsApp,
                                buildBookingMessage({ t, lang, booking: item })
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={t('admin.sendWhatsApp')}
                            >
                              <WhatsAppIcon style={{ width: 16, height: 16 }} />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-list">
              {visible.map((item) => (
                <article className="booking-card" key={`m-${item.id}`}>
                  <div className="booking-card-head">
                    <strong>{item.customer_name}</strong>
                    <span className={`status-chip status-${statusKey(item.status)}`}>
                      {t(`status.${statusKey(item.status)}`)}
                    </span>
                  </div>
                  <p className="booking-meta">
                    {item.service_name} · {formatINR(item.price_inr)}
                  </p>
                  <p className="booking-meta">
                    {formatDate(item.appointment_date, lang)} · {formatTime(item.appointment_time, lang)}
                  </p>
                  {item.customer_phone && <p className="booking-ref">{item.customer_phone}</p>}
                  <div className="action-row">
                    <select
                      className="input input-sm"
                      value={statusKey(item.status)}
                      disabled={updating === item.id}
                      onChange={(event) => changeStatus(item.id, event.target.value)}
                      aria-label={t('admin.col.status')}
                    >
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {t(`status.${status}`)}
                        </option>
                      ))}
                    </select>
                    {salonWhatsApp && (
                      <a
                        className="btn btn-wa btn-sm"
                        href={whatsappLink(
                          salonWhatsApp,
                          buildBookingMessage({ t, lang, booking: item })
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <WhatsAppIcon style={{ width: 16, height: 16 }} />
                        {t('common.whatsapp')}
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      <div className="dashboard-grid">
        <section className="card">
          <div className="section-head">
            <h2 className="section-title">
              <UsersIcon style={{ width: 18, height: 18 }} /> {t('admin.customers')}
            </h2>
            <span className="chip-count">{customers.length}</span>
          </div>
          <p className="help">{t('admin.customersHint')}</p>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('admin.col.name')}</th>
                  <th>{t('admin.col.email')}</th>
                  <th>{t('admin.col.phone')}</th>
                  <th>{t('admin.col.registered')}</th>
                  <th>{t('admin.col.lastLogin')}</th>
                  <th>{t('admin.col.role')}</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((person) => {
                  const lastLogin = lastLoginByUser.get(person.id);
                  return (
                    <tr key={person.id}>
                      <td data-label={t('admin.col.name')}>{person.full_name || '—'}</td>
                      <td data-label={t('admin.col.email')}>{person.email || '—'}</td>
                      <td data-label={t('admin.col.phone')}>{person.phone || '—'}</td>
                      <td data-label={t('admin.col.registered')}>
                        {formatDateTime(person.created_at, lang)}
                      </td>
                      <td data-label={t('admin.col.lastLogin')}>
                        {lastLogin ? formatDateTime(lastLogin.created_at, lang) : t('admin.neverLoggedIn')}
                      </td>
                      <td data-label={t('admin.col.role')}>
                        <span className={`role-chip role-${person.role}`}>{person.role}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {customers.length === 0 && !loading && <p className="help">{t('admin.noCustomers')}</p>}

          <div className="mobile-list">
            {customers.map((person) => {
              const lastLogin = lastLoginByUser.get(person.id);
              return (
                <article className="booking-card" key={`c-${person.id}`}>
                  <div className="booking-card-head">
                    <strong>{person.full_name || person.email}</strong>
                    <span className={`role-chip role-${person.role}`}>{person.role}</span>
                  </div>
                  <p className="booking-meta">{person.email}</p>
                  <p className="booking-meta">{person.phone || '—'}</p>
                  <p className="booking-ref">
                    {t('admin.col.registered')}: {formatDateTime(person.created_at, lang)}
                  </p>
                  <p className="booking-ref">
                    {t('admin.col.lastLogin')}:{' '}
                    {lastLogin ? formatDateTime(lastLogin.created_at, lang) : t('admin.neverLoggedIn')}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        <section className="card">
          <h2 className="section-title">{t('admin.settings')}</h2>
          <form className="form" onSubmit={saveWhatsApp}>
            <div className="field">
              <label className="label" htmlFor="wa-number">
                {t('admin.waNumber')}
              </label>
              <input
                id="wa-number"
                className="input"
                type="tel"
                inputMode="numeric"
                placeholder="919876543210"
                value={waNumber}
                onChange={(event) => setWaNumber(event.target.value)}
              />
              <p className="help">{t('admin.waHint')}</p>
            </div>
            {waError && <div className="notice notice-error">{waError}</div>}
            {waSaved && <div className="notice notice-ok">{t('admin.waSaved')}</div>}
            <button type="submit" className="btn btn-gold" disabled={waSaving}>
              {waSaving ? t('common.loading') : t('admin.waSave')}
            </button>
          </form>

          <div className="notice" style={{ marginTop: 18 }}>
            <strong>{t('admin.loginLog')}</strong>
            <p className="help" style={{ margin: '6px 0 10px' }}>
              {t('admin.loginLogHint')}
            </p>
            <div className="stack-sm">
              {logins.slice(0, 8).map((event) => (
                <div className="log-row" key={event.id}>
                  <span className="log-time">{formatDateTime(event.created_at, lang)}</span>
                  <span className="log-mail">{event.email || event.user_id}</span>
                </div>
              ))}
              {logins.length === 0 && <span className="help">{t('admin.noLogins')}</span>}
            </div>
          </div>

          {config?.hasServiceRole === false && (
            <p className="help" style={{ marginTop: 12 }}>
              {t('admin.serviceRoleHint')}
            </p>
          )}

          <div className="icon-row" style={{ marginTop: 16 }}>
            <span className="pill">
              <CheckIcon style={{ width: 14, height: 14 }} /> {t('status.confirmed')}
            </span>
            <span className="pill">
              <ClockIcon style={{ width: 14, height: 14 }} /> {t('status.pending')}
            </span>
            <span className="pill">
              <CloseIcon style={{ width: 14, height: 14 }} /> {t('status.cancelled')}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
