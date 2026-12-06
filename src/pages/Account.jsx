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
  serviceName,
  shortRef,
  statusKey,
  statusLabelKey,
  whatsappLink,
} from '../lib/salon.js';
import { bookingView, fetchMyBookings, setBookingStatus, updateProfile } from '../lib/api.js';
import { WhatsAppIcon } from '../components/Icons.jsx';

export default function Account() {
  const { t, lang } = useI18n();
  const { supabase, user, profile, services, salon, salonWhatsApp, reloadProfile } = useApp();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState('');

  useEffect(() => {
    setFullName(profile?.full_name || '');
    setPhone(profile?.phone || '');
  }, [profile?.full_name, profile?.phone]);

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    setLoading(true);
    setError('');
    try {
      const data = await fetchMyBookings(supabase, user.id);
      setRows(data.map((row) => bookingView(row, services)));
    } catch {
      setError(t('account.errorLoad'));
    } finally {
      setLoading(false);
    }
  }, [supabase, user, services, t]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveProfile(event) {
    event.preventDefault();
    setSaved(false);
    setSaveError('');
    setSaving(true);
    try {
      await updateProfile(supabase, user.id, { fullName, phone });
      await reloadProfile();
      setSaved(true);
    } catch {
      setSaveError(t('account.errorSave'));
    } finally {
      setSaving(false);
    }
  }

  async function cancelAppointment(booking) {
    setCancelling(booking.id);
    setError('');
    try {
      await setBookingStatus(supabase, booking.id, 'cancelled');
      setRows((prev) =>
        prev.map((item) => (item.id === booking.id ? { ...item, status: 'cancelled' } : item))
      );
    } catch {
      setError(t('account.cancelFailed'));
    } finally {
      setCancelling('');
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const upcoming = useMemo(
    () =>
      rows
        .filter((item) => statusKey(item.status) !== 'cancelled' && item.appointment_date >= today)
        .sort((a, b) =>
          `${a.appointment_date}${a.appointment_time}`.localeCompare(
            `${b.appointment_date}${b.appointment_time}`
          )
        ),
    [rows, today]
  );
  const past = useMemo(
    () =>
      rows.filter(
        (item) => statusKey(item.status) === 'cancelled' || item.appointment_date < today
      ),
    [rows, today]
  );

  function renderCard(item) {
    const waHref = whatsappLink(
      salonWhatsApp,
      buildBookingMessage({ t, lang, booking: item, salonName: salon?.name })
    );
    const isOpen = statusKey(item.status) === 'pending' && item.appointment_date >= today;

    return (
      <div className="card" key={item.id}>
        <div className="spread">
          <div>
            <div className="cell-strong">
              {serviceName({ name_en: item.service_name, name_hi: item.service_name_hi }, lang)}
            </div>
            <div className="cell-sub">
              {formatDate(item.appointment_date, lang)} · {formatTime(item.appointment_time, lang)}
            </div>
            <div className="cell-sub">
              {t('account.reference')} #{shortRef(item.id)} · {formatINR(item.price_inr)}
            </div>
          </div>
          <span className={`status-chip status-${statusKey(item.status)}`}>
            {t(statusLabelKey(item.status))}
          </span>
        </div>

        <div className="btn-row mt-2">
          {waHref && (
            <a className="btn btn-wa btn-sm" href={waHref} target="_blank" rel="noopener noreferrer">
              <WhatsAppIcon style={{ width: 16, height: 16 }} />
              {t('common.whatsapp')}
            </a>
          )}
          {isOpen && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => cancelAppointment(item)}
              disabled={cancelling === item.id}
            >
              {cancelling === item.id ? t('account.cancelling') : t('account.cancel')}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="container section">
      <div className="page-head">
        <span className="eyebrow">{t('account.lead')}</span>
        <h1>{t('account.title')}</h1>
        <p className="help">
          {t('account.memberSince')} {formatDateTime(profile?.created_at || user?.created_at, lang)}
        </p>
      </div>

      <div className="info-grid">
        <form className="card" onSubmit={saveProfile}>
          <h2 className="section-title">{t('account.profile')}</h2>

          <div className="field">
            <label className="label" htmlFor="account-name">
              {t('account.name')}
            </label>
            <input
              id="account-name"
              className="input"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              maxLength={80}
              required
            />
          </div>

          <div className="field">
            <label className="label" htmlFor="account-phone">
              {t('account.phone')}
            </label>
            <input
              id="account-phone"
              className="input"
              inputMode="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              maxLength={20}
            />
          </div>

          <div className="field">
            <label className="label" htmlFor="account-email">
              {t('account.email')}
            </label>
            <input id="account-email" className="input" value={user?.email || ''} readOnly />
          </div>

          {saved && <p className="notice notice-ok">{t('account.updated')}</p>}
          {saveError && <p className="notice notice-error">{saveError}</p>}

          <button type="submit" className="btn btn-gold" disabled={saving}>
            {saving ? t('common.saving') : t('account.update')}
          </button>
        </form>

        <div className="card">
          <h2 className="section-title">{t('account.appointments')}</h2>

          {loading ? (
            <p className="help">{t('common.loading')}</p>
          ) : error ? (
            <p className="notice notice-error">{error}</p>
          ) : rows.length === 0 ? (
            <div className="empty">
              <p>{t('account.empty')}</p>
              <Link className="btn btn-gold mt-2" to="/book">
                {t('account.emptyCta')}
              </Link>
            </div>
          ) : (
            <>
              {upcoming.length > 0 && (
                <>
                  <h3 className="mini-title">{t('account.upcoming')}</h3>
                  <div className="stack">{upcoming.map(renderCard)}</div>
                </>
              )}
              {past.length > 0 && (
                <>
                  <h3 className="mini-title mt-3">{t('account.past')}</h3>
                  <div className="stack">{past.map(renderCard)}</div>
                </>
              )}
            </>
          )}

          <div className="btn-row mt-3">
            <Link className="btn btn-outline" to="/book">
              {t('nav.book')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
