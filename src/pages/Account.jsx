import { useCallback, useEffect, useState } from 'react';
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
  statusLabelKey,
  whatsappLink,
} from '../lib/salon.js';
import { WhatsAppIcon, ScissorsIcon } from '../components/Icons.jsx';

export default function Account() {
  const { t, lang } = useI18n();
  const { supabase, user, profile, reloadProfile, salonWhatsApp } = useApp();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [profileError, setProfileError] = useState('');

  const [appointments, setAppointments] = useState([]);
  const [loadingBookings, setLoadingBookings] = useState(true);
  const [bookingsError, setBookingsError] = useState('');
  const [cancelling, setCancelling] = useState('');

  useEffect(() => {
    setFullName(profile?.full_name || '');
    setPhone(profile?.phone || '');
  }, [profile]);

  const loadAppointments = useCallback(async () => {
    if (!supabase || !user) return;
    setLoadingBookings(true);
    const { data, error } = await supabase
      .from('appointments')
      .select('*')
      .eq('customer_id', user.id)
      .order('appointment_date', { ascending: false })
      .order('appointment_time', { ascending: false });
    setLoadingBookings(false);
    if (error) {
      setBookingsError(error.message);
      return;
    }
    setBookingsError('');
    setAppointments(data || []);
  }, [supabase, user]);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  async function saveProfile(event) {
    event.preventDefault();
    setProfileError('');
    setSaved(false);
    if (normalizePhone(phone).length < 10) {
      setProfileError(t('auth.err.phone'));
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({ full_name: fullName.trim(), phone: normalizePhone(phone) })
      .eq('id', user.id);
    setSaving(false);
    if (error) {
      setProfileError(error.message);
      return;
    }
    await reloadProfile();
    setSaved(true);
  }

  async function cancelAppointment(id) {
    setCancelling(id);
    const { error } = await supabase
      .from('appointments')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .eq('customer_id', user.id);
    setCancelling('');
    if (error) {
      setBookingsError(error.message);
      return;
    }
    await loadAppointments();
  }

  const upcoming = appointments.filter(
    (item) => item.status !== 'cancelled' && item.appointment_date >= new Date().toISOString().slice(0, 10)
  );
  const past = appointments.filter((item) => !upcoming.includes(item));

  return (
    <div className="container section">
      <div className="page-head">
        <div>
          <span className="eyebrow">{t('account.lead')}</span>
          <h1>{t('account.title')}</h1>
          <p className="lead">
            {t('account.memberSince')} {formatDateTime(profile?.created_at || user?.created_at, lang)}
          </p>
        </div>
        <Link className="btn btn-gold btn-sm" to="/book">
          <ScissorsIcon style={{ width: 16, height: 16 }} />
          {t('nav.book')}
        </Link>
      </div>

      <div className="dashboard-grid">
        <section className="card">
          <h2 className="section-title">{t('account.profile')}</h2>
          <form className="form" onSubmit={saveProfile}>
            <div className="field">
              <label className="label" htmlFor="acc-name">
                {t('account.name')}
              </label>
              <input
                id="acc-name"
                className="input"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="acc-phone">
                {t('account.phone')}
              </label>
              <input
                id="acc-phone"
                className="input"
                type="tel"
                inputMode="numeric"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="acc-email">
                {t('account.email')}
              </label>
              <input id="acc-email" className="input" value={user?.email || ''} readOnly disabled />
            </div>

            {profileError && <div className="notice notice-error">{profileError}</div>}
            {saved && <div className="notice notice-ok">{t('account.updated')}</div>}

            <button type="submit" className="btn btn-gold" disabled={saving}>
              {saving ? t('common.loading') : t('account.update')}
            </button>
          </form>
        </section>

        <section className="card">
          <h2 className="section-title">{t('account.appointments')}</h2>

          {loadingBookings && (
            <p className="help">
              <span className="spinner" aria-hidden="true" /> {t('common.loading')}
            </p>
          )}
          {bookingsError && <div className="notice notice-error">{bookingsError}</div>}

          {!loadingBookings && appointments.length === 0 && (
            <div className="empty-state">
              <p>{t('account.empty')}</p>
              <Link className="btn btn-outline btn-sm" to="/book">
                {t('account.emptyCta')}
              </Link>
            </div>
          )}

          {upcoming.length > 0 && <h3 className="mini-title">{t('account.upcoming')}</h3>}
          <div className="stack-sm">
            {upcoming.map((item) => (
              <article className="booking-card" key={item.id}>
                <div className="booking-card-head">
                  <strong>{item.service_name}</strong>
                  <span className={`status-chip status-${statusKey(item.status)}`}>
                    {t(`status.${statusKey(item.status)}`)}
                  </span>
                </div>
                <p className="booking-meta">
                  {formatDate(item.appointment_date, lang)} · {formatTime(item.appointment_time, lang)} ·{' '}
                  {formatINR(item.price_inr)}
                </p>
                <p className="booking-ref">
                  {t('book.reference')}: {shortRef(item.id)}
                </p>
                <div className="btn-row">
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
                  {item.status !== 'cancelled' && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={cancelling === item.id}
                      onClick={() => cancelAppointment(item.id)}
                    >
                      {cancelling === item.id ? t('account.cancelling') : t('account.cancel')}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>

          {past.length > 0 && <h3 className="mini-title">{t('account.past')}</h3>}
          <div className="stack-sm">
            {past.map((item) => (
              <article className="booking-card muted" key={item.id}>
                <div className="booking-card-head">
                  <strong>{item.service_name}</strong>
                  <span className={`status-chip status-${statusKey(item.status)}`}>
                    {t(`status.${statusKey(item.status)}`)}
                  </span>
                </div>
                <p className="booking-meta">
                  {formatDate(item.appointment_date, lang)} · {formatTime(item.appointment_time, lang)}
                </p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
