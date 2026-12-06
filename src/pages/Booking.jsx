import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import ConfigRequired from '../components/ConfigRequired.jsx';
import { CheckIcon, WhatsAppIcon, ScissorsIcon } from '../components/Icons.jsx';
import {
  TIME_SLOTS,
  buildBookingMessage,
  formatDate,
  formatINR,
  formatTime,
  maxBookingISO,
  serviceName,
  shortRef,
  todayISO,
  whatsappLink,
} from '../lib/salon.js';
import { bookingView, createBooking, fetchBookedSlots } from '../lib/api.js';

export default function Booking() {
  const { t, lang } = useI18n();
  const { supabase, configured, user, profile, salon, services, salonWhatsApp } = useApp();
  const [searchParams] = useSearchParams();

  const bookable = useMemo(
    () => services.filter((service) => service.published !== false && service.inDb && service.active),
    [services]
  );

  const [slug, setSlug] = useState(searchParams.get('service') || '');
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState('');
  const [notes, setNotes] = useState('');
  const [taken, setTaken] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);

  const minDate = todayISO();
  const maxDate = maxBookingISO(60);

  const service = useMemo(() => {
    if (!bookable.length) return null;
    return bookable.find((item) => item.slug === slug) || bookable[0];
  }, [bookable, slug]);

  useEffect(() => {
    if (!slug && bookable.length) setSlug(bookable[0].slug);
  }, [bookable, slug]);

  /* Times already requested for the chosen date (public read, real data). */
  const loadSlots = useCallback(async () => {
    if (!supabase || !salon?.id || !date) {
      setTaken([]);
      return;
    }
    setSlotsLoading(true);
    try {
      const slots = await fetchBookedSlots(supabase, salon.id, date);
      setTaken(slots);
    } catch {
      setTaken([]);
    } finally {
      setSlotsLoading(false);
    }
  }, [supabase, salon?.id, date]);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (!service?.dbId || !date || !time) {
      setError(t('book.errorRequired'));
      return;
    }
    if (`${date}T${time}` < new Date().toISOString().slice(0, 16)) {
      setError(t('book.errorSlot'));
      return;
    }

    setSubmitting(true);
    try {
      const row = await createBooking(supabase, {
        serviceId: service.dbId,
        date,
        time,
        customerName: profile?.full_name || user?.user_metadata?.full_name || 'Customer',
        phone: profile?.phone || user?.user_metadata?.phone || '',
        notes,
      });

      setCreated(bookingView(row, services));
      setTime('');
      setNotes('');
      loadSlots();
    } catch (err) {
      const code = String(err?.code || '');
      if (code === '23505') setError(t('book.errorTaken'));
      else if (code === '28000') setError(t('book.errorSession'));
      else setError(t('book.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  }

  /* ------------------------------------------------------------ guards */
  if (!configured) {
    return (
      <div className="container section--tight">
        <ConfigRequired />
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(`/book${slug ? `?service=${slug}` : ''}`);
    return (
      <div className="container section--tight">
        <div className="auth-wrap">
          <div className="auth-card card">
            <div className="auth-head">
              <span className="eyebrow">{t('nav.book')}</span>
              <h1>{t('book.signInTitle')}</h1>
              <p className="help">{t('book.signInBody')}</p>
            </div>
            <div className="btn-row">
              <Link className="btn btn-gold" to={`/login?next=${next}`}>
                {t('book.signInCta')}
              </Link>
              <Link className="btn btn-outline" to={`/register?next=${next}`}>
                {t('nav.register')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------ success */
  if (created) {
    const message = buildBookingMessage({
      t,
      lang,
      booking: created,
      salonName: salon?.name || 'SHEELU NEW HAIR',
    });
    const waHref = whatsappLink(salonWhatsApp, message);

    return (
      <div className="container section--tight">
        <div className="success-card card">
          <div className="success-icon">
            <CheckIcon />
          </div>
          <h1>{t('book.successTitle')}</h1>
          <p className="lead">{t('book.successBody')}</p>

          <div className="summary mt-2">
            <div className="summary-row">
              <span>{t('book.service')}</span>
              <strong>{lang === 'hi' ? created.service_name_hi : created.service_name}</strong>
            </div>
            <div className="summary-row">
              <span>{t('book.date')}</span>
              <strong>{formatDate(created.appointment_date, lang)}</strong>
            </div>
            <div className="summary-row">
              <span>{t('book.time')}</span>
              <strong>{formatTime(created.appointment_time, lang)}</strong>
            </div>
            <div className="summary-row">
              <span>{t('book.reference')}</span>
              <strong className="ref-badge">{shortRef(created.id)}</strong>
            </div>
            <div className="summary-row summary-total">
              <span>{t('book.total')}</span>
              <strong>{formatINR(created.price_inr)}</strong>
            </div>
          </div>

          {waHref ? (
            <a className="btn btn-wa mt-2" href={waHref} target="_blank" rel="noopener noreferrer">
              <WhatsAppIcon style={{ width: 18, height: 18 }} />
              {t('book.successWhatsApp')}
            </a>
          ) : (
            <p className="notice notice-warn mt-2">{t('book.successNoWhatsApp')}</p>
          )}

          <div className="btn-row mt-2">
            <button type="button" className="btn btn-outline" onClick={() => setCreated(null)}>
              {t('book.successNew')}
            </button>
            <Link className="btn btn-gold" to="/account">
              {t('book.successAccount')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  /* -------------------------------------------------------------- form */
  return (
    <div className="container section section--tight">
      <div className="page-head">
        <span className="eyebrow">{t('nav.book')}</span>
        <h1>{t('book.title')}</h1>
        <p className="lead">{t('book.lead')}</p>
      </div>

      {!bookable.length && (
        <div className="notice notice-warn">
          {t('book.priceListMissing')}{' '}
          <Link to="/admin">{t('nav.admin')}</Link>
        </div>
      )}

      <div className="booking-grid">
        <form className="booking-form card" onSubmit={handleSubmit}>
          <div className="step-block">
            <h2 className="step-title">{t('book.step1')}</h2>
            <div className="service-options">
              {bookable.map((item) => (
                <label
                  key={item.slug}
                  className={`service-option${service?.slug === item.slug ? ' is-active' : ''}`}
                >
                  <input
                    type="radio"
                    name="service"
                    value={item.slug}
                    checked={service?.slug === item.slug}
                    onChange={() => setSlug(item.slug)}
                  />
                  <span className="service-name">{serviceName(item, lang)}</span>
                  <span className="service-price">{formatINR(item.price_inr)}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="step-block">
            <h2 className="step-title">{t('book.step2')}</h2>
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="booking-date">
                  {t('book.date')}
                </label>
                <input
                  id="booking-date"
                  className="input"
                  type="date"
                  value={date}
                  min={minDate}
                  max={maxDate}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setTime('');
                  }}
                  required
                />
              </div>
            </div>

            <div className="slot-grid mt-2">
              {TIME_SLOTS.map((slot) => {
                const isTaken = taken.includes(slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    className={`slot${time === slot ? ' is-active' : ''}${isTaken ? ' is-taken' : ''}`}
                    onClick={() => setTime(slot)}
                    aria-pressed={time === slot}
                    title={isTaken ? t('book.slotTaken') : undefined}
                  >
                    {formatTime(slot, lang)}
                    {isTaken && <span className="sr-only"> — {t('book.slotTaken')}</span>}
                  </button>
                );
              })}
            </div>
            <p className="help mt-2">{t('book.pendingSlots')}</p>
          </div>

          <div className="step-block">
            <h2 className="step-title">{t('book.step3')}</h2>
            <div className="field">
              <label className="label" htmlFor="booking-notes">
                {t('book.notes')} <span className="muted">({t('common.optional')})</span>
              </label>
              <textarea
                id="booking-notes"
                className="textarea"
                rows={3}
                placeholder={t('book.notesPh')}
                value={notes}
                maxLength={400}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
          </div>

          {error && <p className="notice notice-error">{error}</p>}

          <button
            type="submit"
            className="btn btn-gold btn-block"
            disabled={submitting || !bookable.length}
          >
            {submitting ? t('book.submitting') : t('book.submit')}
          </button>
          <p className="help mt-2">{t('book.statusNote')}</p>
        </form>

        <aside className="summary card">
          <span className="eyebrow">{t('book.summary')}</span>
          <div className="summary-row">
            <span>{t('book.service')}</span>
            <strong>{service ? serviceName(service, lang) : '—'}</strong>
          </div>
          <div className="summary-row">
            <span>{t('book.date')}</span>
            <strong>{formatDate(date, lang)}</strong>
          </div>
          <div className="summary-row">
            <span>{t('book.time')}</span>
            <strong>{time ? formatTime(time, lang) : '—'}</strong>
          </div>
          <div className="summary-row">
            <span>{t('book.duration')}</span>
            <strong>
              {service ? `${service.duration_minutes} ${t('common.min')}` : '—'}
            </strong>
          </div>
          <div className="summary-row summary-total">
            <span>{t('book.total')}</span>
            <strong>{service ? formatINR(service.price_inr) : '—'}</strong>
          </div>
          <p className="help mt-2">
            <ScissorsIcon style={{ width: 14, height: 14 }} /> {t('services.note')}
          </p>
          {slotsLoading && <p className="help">{t('common.loading')}</p>}
        </aside>
      </div>
    </div>
  );
}
