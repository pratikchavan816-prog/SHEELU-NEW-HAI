import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import ConfigRequired from '../components/ConfigRequired.jsx';
import { WhatsAppIcon } from '../components/Icons.jsx';
import {
  buildBookingMessage,
  formatDate,
  formatDateTime,
  formatINR,
  formatTime,
  serviceName,
  shortRef,
  statusKey,
  statusLabelKey,
  whatsappLink,
} from '../lib/salon.js';
import {
  bookingView,
  ensureSalon,
  fetchAllBookings,
  fetchCustomers,
  fetchLoginEvents,
  saveWhatsApp,
  setBookingStatus,
} from '../lib/api.js';

const STATUSES = ['pending', 'confirmed', 'cancelled'];

export default function Admin() {
  const { t, lang } = useI18n();
  const {
    supabase,
    configured,
    user,
    profile,
    isAdmin,
    salon,
    services,
    salonWhatsApp,
    schemaMissing,
    reloadSalon,
    reloadProfile,
  } = useApp();

  const [tab, setTab] = useState('bookings');
  const [filter, setFilter] = useState('all');
  const [bookings, setBookings] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [logins, setLogins] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');

  const [waInput, setWaInput] = useState('');
  const [waStatus, setWaStatus] = useState('');
  const [waError, setWaError] = useState('');

  const [setupName, setSetupName] = useState('SHEELU NEW HAIR');
  const [setupWa, setSetupWa] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (salon?.whatsapp) setWaInput(salon.whatsapp);
  }, [salon?.whatsapp]);

  // The salon row can arrive after the session does. Retry a couple of times so a
  // signed-in owner is never left on a "not your salon" screen by a cold load.
  useEffect(() => {
    if (!isAdmin || salon || retryCount >= 2) return undefined;
    const timer = setTimeout(() => {
      setRetryCount((n) => n + 1);
      reloadSalon();
    }, 500);
    return () => clearTimeout(timer);
  }, [isAdmin, salon, retryCount, reloadSalon]);

  /* --------------------------------------------------------------- load */
  const load = useCallback(async () => {
    if (!supabase || !isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const [bookingRows, customerRows, loginRows] = await Promise.all([
        fetchAllBookings(supabase),
        fetchCustomers(supabase),
        fetchLoginEvents(supabase),
      ]);
      setBookings(bookingRows.map((row) => bookingView(row, services)));
      setCustomers(customerRows);
      setLogins(loginRows);
    } catch {
      setError(t('admin.errorLoad'));
    } finally {
      setLoading(false);
    }
  }, [supabase, isAdmin, services, t]);

  useEffect(() => {
    load();
  }, [load]);

  /* ------------------------------------------------------------- actions */
  async function changeStatus(booking, status) {
    setBusyId(booking.id);
    setNotice('');
    setError('');
    try {
      const row = await setBookingStatus(supabase, booking.id, status);
      setBookings((prev) =>
        prev.map((item) =>
          item.id === booking.id ? bookingView({ ...item, ...row, service_id: item.service_id }, services) : item
        )
      );
      setNotice(t('admin.updated'));
    } catch {
      setError(t('admin.updateFailed'));
    } finally {
      setBusyId('');
    }
  }

  async function handleSaveWhatsApp(event) {
    event.preventDefault();
    setWaStatus('');
    setWaError('');
    const digits = waInput.replace(/[^\d]/g, '');
    if (digits.length < 10) {
      setWaError(t('admin.waInvalid'));
      return;
    }
    try {
      await saveWhatsApp(supabase, salon.id, digits);
      setWaStatus(t('admin.waSaved'));
      await reloadSalon();
    } catch {
      setWaError(t('admin.settings.error'));
    }
  }

  async function handleSetup(event) {
    event.preventDefault();
    setSetupBusy(true);
    setSetupError('');
    try {
      await ensureSalon(supabase, { name: setupName, whatsapp: setupWa });
      await reloadSalon();
      await reloadProfile();
    } catch {
      setSetupError(t('admin.setup.failed'));
    } finally {
      setSetupBusy(false);
    }
  }

  const counts = useMemo(() => {
    const base = { pending: 0, confirmed: 0, cancelled: 0, all: bookings.length, revenue: 0, today: 0 };
    const today = new Date().toISOString().slice(0, 10);
    for (const item of bookings) {
      const key = statusKey(item.status);
      base[key] += 1;
      if (key === 'confirmed') base.revenue += item.price_inr;
      if (item.appointment_date === today && key !== 'cancelled') base.today += 1;
    }
    return base;
  }, [bookings]);

  const visible = useMemo(
    () => (filter === 'all' ? bookings : bookings.filter((item) => statusKey(item.status) === filter)),
    [bookings, filter]
  );

  const lastLoginByUser = useMemo(() => {
    const map = new Map();
    for (const entry of logins) {
      if (entry.user_id && !map.has(entry.user_id)) map.set(entry.user_id, entry.created_at);
    }
    return map;
  }, [logins]);

  /* -------------------------------------------------------------- guards */
  if (!configured) {
    return (
      <div className="container section--tight">
        <ConfigRequired />
      </div>
    );
  }

  if (schemaMissing) {
    return (
      <div className="container section--tight">
        <div className="card">
          <h1>{t('admin.title')}</h1>
          <p className="notice notice-warn">{t('admin.schemaMissing')}</p>
          <p className="help">{t('admin.setupHint')}</p>
          <div className="btn-row mt-2">
            <Link className="btn btn-gold" to="/setup/database">
              {t('db.title')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Shown to any signed-in account that does not own the salon. Used both when
  // the salon is owned by someone else and when a published price list proves
  // the salon already exists, so a customer can never create a duplicate one.
  const ownerOnlyCard = (
    <div className="container section--tight">
      <div className="card">
        <h1>{t('admin.notAuthorized.title')}</h1>
        <p className="lead">{t('admin.notAuthorized.body')}</p>
        <p className="help">
          {t('admin.notAuthorized.signedInAs')} <strong>{profile?.email || user?.email}</strong>
        </p>
        <div className="btn-row mt-2">
          <Link className="btn btn-gold" to="/account">
            {t('nav.account')}
          </Link>
          <Link className="btn btn-outline" to="/">
            {t('nav.home')}
          </Link>
        </div>
      </div>
    </div>
  );

  // Shown to a signed-in owner while the salon row is still loading.
  const salonLoadingCard = (
    <div className="container section--tight">
      <div className="card">
        <h1>{t('admin.title')}</h1>
        <p className="lead">{t('common.loading')}</p>
        {schemaMissing && (
          <p className="help">
            <Link to="/setup/database">{t('nav.setup')}</Link>
          </p>
        )}
        <div className="btn-row mt-2">
          <button type="button" className="btn btn-gold" onClick={() => reloadSalon()}>
            {t('common.retry')}
          </button>
        </div>
      </div>
    </div>
  );

  // An owner whose salon row has not arrived yet must not be sent to the setup
  // form (that would duplicate the salon) or told the salon is not theirs.
  if (!salon) {
    if (isAdmin) return salonLoadingCard;
    // The salon row and its price list are public, so a non-empty price list
    // means the salon already exists: only its owner may open this dashboard.
    if (services.length > 0) return ownerOnlyCard;
  }

  // No salon row yet: the signed-in owner creates it (and the price list) here.
  if (!salon) {
    return (
      <div className="container section--tight">
        <div className="auth-wrap">
          <form className="auth-card card" onSubmit={handleSetup}>
            <div className="auth-head">
              <span className="eyebrow">{t('admin.title')}</span>
              <h1>{t('admin.setup.title')}</h1>
              <p className="help">{t('admin.setup.body')}</p>
            </div>

            <div className="field">
              <label className="label" htmlFor="setup-name">
                {t('admin.setup.nameLabel')}
              </label>
              <input
                id="setup-name"
                className="input"
                value={setupName}
                onChange={(event) => setSetupName(event.target.value)}
                maxLength={80}
                required
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="setup-wa">
                {t('admin.waNumber')}
              </label>
              <input
                id="setup-wa"
                className="input"
                inputMode="numeric"
                placeholder="919876543210"
                value={setupWa}
                onChange={(event) => setSetupWa(event.target.value)}
              />
              <p className="help">{t('admin.waHint')}</p>
            </div>

            {setupError && <p className="notice notice-error">{setupError}</p>}

            <button type="submit" className="btn btn-gold btn-block" disabled={setupBusy}>
              {setupBusy ? t('common.saving') : t('admin.setup.cta')}
            </button>
            <p className="help mt-2">{t('admin.setup.priceListNote')}</p>
          </form>
        </div>
      </div>
    );
  }

  // A salon exists but belongs to another account.
  if (!isAdmin) {
    return ownerOnlyCard;
  }

  /* ----------------------------------------------------------- dashboard */
  return (
    <div className="container section">
      <div className="page-head">
        <span className="eyebrow">{salon?.name || t('brand.name')}</span>
        <h1>{t('admin.title')}</h1>
        <p className="lead">{t('admin.lead')}</p>
      </div>

      <div className="admin-stats">
        <div className="stat">
          <span className="stat-label">{t('admin.stat.customers')}</span>
          <span className="stat-value">{customers.length}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('admin.stat.total')}</span>
          <span className="stat-value">{counts.all}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('admin.stat.pending')}</span>
          <span className="stat-value">{counts.pending}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('admin.stat.today')}</span>
          <span className="stat-value">{counts.today}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t('admin.stat.revenue')}</span>
          <span className="stat-value gold">{formatINR(counts.revenue)}</span>
        </div>
      </div>

      <div className="admin-tabs">
        <button
          type="button"
          className={`tab${tab === 'bookings' ? ' is-active' : ''}`}
          onClick={() => setTab('bookings')}
        >
          {t('admin.tab.bookings')}
        </button>
        <button
          type="button"
          className={`tab${tab === 'customers' ? ' is-active' : ''}`}
          onClick={() => setTab('customers')}
        >
          {t('admin.tab.customers')}
        </button>
        <button
          type="button"
          className={`tab${tab === 'settings' ? ' is-active' : ''}`}
          onClick={() => setTab('settings')}
        >
          {t('admin.tab.settings')}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>
          {loading ? t('common.loading') : t('admin.refresh')}
        </button>
      </div>

      {error && <p className="notice notice-error">{error}</p>}
      {notice && <p className="notice notice-ok">{notice}</p>}

      {tab === 'bookings' && (
        <>
          <div className="filters">
            {['all', ...STATUSES].map((value) => (
              <button
                key={value}
                type="button"
                className={`filter-btn${filter === value ? ' is-active' : ''}`}
                onClick={() => setFilter(value)}
              >
                {t(value === 'all' ? 'admin.filter.all' : `admin.filter.${value}`)}
                {value !== 'all' && ` (${counts[value]})`}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="empty card">
              <p>{filter === 'all' ? t('admin.empty') : t('admin.emptyFilter')}</p>
            </div>
          ) : (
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
                  {visible.map((item) => {
                    const waHref = whatsappLink(
                      item.phone,
                      buildBookingMessage({ t, lang, booking: item, salonName: salon?.name })
                    );
                    return (
                      <tr key={item.id}>
                        <td>
                          <div className="cell-strong">{item.customer_name}</div>
                          <div className="cell-sub">
                            {item.phone || '—'} · #{shortRef(item.id)}
                          </div>
                          {item.notes && <div className="cell-sub">{item.notes}</div>}
                        </td>
                        <td>{lang === 'hi' ? item.service_name_hi : item.service_name}</td>
                        <td>{formatDate(item.appointment_date, lang)}</td>
                        <td>{formatTime(item.appointment_time, lang)}</td>
                        <td>{formatINR(item.price_inr)}</td>
                        <td>
                          <span className={`status-chip status-${statusKey(item.status)}`}>
                            {t(statusLabelKey(item.status))}
                          </span>
                        </td>
                        <td>
                          <div className="row-actions">
                            <select
                              className="select status-select"
                              aria-label={t('admin.col.status')}
                              value={statusKey(item.status)}
                              disabled={busyId === item.id}
                              onChange={(event) => changeStatus(item, event.target.value)}
                            >
                              {STATUSES.map((status) => (
                                <option key={status} value={status}>
                                  {t(`status.${status}`)}
                                </option>
                              ))}
                            </select>
                            {waHref && (
                              <a
                                className="btn btn-wa btn-sm"
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={t('admin.messageCustomer')}
                              >
                                <WhatsAppIcon style={{ width: 16, height: 16 }} />
                                <span className="sr-only">{t('admin.messageCustomer')}</span>
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'customers' && (
        <>
          <p className="help">{t('admin.customersHint')}</p>
          {customers.length === 0 ? (
            <div className="empty card">
              <p>{t('admin.noCustomers')}</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('admin.col.name')}</th>
                    <th>{t('admin.col.email')}</th>
                    <th>{t('admin.col.phone')}</th>
                    <th>{t('admin.col.role')}</th>
                    <th>{t('admin.col.registered')}</th>
                    <th>{t('admin.col.lastLogin')}</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => (
                    <tr key={customer.id}>
                      <td className="cell-strong">{customer.full_name || '—'}</td>
                      <td>{customer.email || '—'}</td>
                      <td>{customer.phone || '—'}</td>
                      <td>
                        <span className={`chip${customer.role === 'admin' ? ' badge-gold' : ''}`}>
                          {customer.role === 'admin'
                            ? t('admin.customers.roleAdmin')
                            : t('admin.customers.roleCustomer')}
                        </span>
                      </td>
                      <td>{formatDateTime(customer.created_at, lang)}</td>
                      <td>
                        {lastLoginByUser.get(customer.id) || customer.last_login_at ? (
                          formatDateTime(
                            lastLoginByUser.get(customer.id) || customer.last_login_at,
                            lang
                          )
                        ) : (
                          <span className="muted">{t('admin.neverLoggedIn')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="mini-title mt-3">{t('admin.loginLog')}</h2>
          <p className="help">{t('admin.loginLogHint')}</p>
          {logins.length === 0 ? (
            <div className="empty card">
              <p>{t('admin.noLogins')}</p>
            </div>
          ) : (
            <div className="login-log card">
              {logins.map((entry) => (
                <div className="summary-row" key={entry.id}>
                  <span>{entry.email || entry.user_id}</span>
                  <span className="muted">{formatDateTime(entry.created_at, lang)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'settings' && (
        <div className="panel card">
          <h2 className="section-title">{t('admin.settings.title')}</h2>
          <p className="help">{t('admin.settings.lead')}</p>

          <form className="form" onSubmit={handleSaveWhatsApp}>
            <div className="field">
              <label className="label" htmlFor="salon-wa">
                {t('admin.waNumber')}
              </label>
              <input
                id="salon-wa"
                className="input"
                inputMode="numeric"
                placeholder="919876543210"
                value={waInput}
                onChange={(event) => setWaInput(event.target.value)}
              />
              <p className="help">{t('admin.waHint')}</p>
            </div>

            {waStatus && <p className="notice notice-ok">{waStatus}</p>}
            {waError && <p className="notice notice-error">{waError}</p>}

            <div className="btn-row">
              <button type="submit" className="btn btn-gold">
                {t('admin.waSave')}
              </button>
              <Link className="btn btn-outline" to="/services">
                {t('nav.services')}
              </Link>
            </div>
          </form>

          <div className="summary mt-3">
            <div className="summary-row">
              <span>{t('admin.setup.nameLabel')}</span>
              <strong>{salon?.name}</strong>
            </div>
            <div className="summary-row">
              <span>{t('admin.col.price')}</span>
              <strong>
                {services.filter((item) => item.inDb).length} / {services.length}
              </strong>
            </div>
            <div className="summary-row">
              <span>{t('common.whatsapp')}</span>
              <strong>{salonWhatsApp || '—'}</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
