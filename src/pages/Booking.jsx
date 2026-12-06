import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import ConfigRequired from '../components/ConfigRequired.jsx';
import { CheckIcon, WhatsAppIcon, ScissorsIcon } from '../components/Icons.jsx';
import {
  FALLBACK_SERVICES,
  TIME_SLOTS,
  formatDate,
  formatINR,
  formatTime,
  maxBookingISO,
  serviceName,
  shortRef,
  todayISO,
  whatsappLink,
  buildBookingMessage,
} from '../lib/salon.js';

export default function Booking() {
  const { t, lang } = useI18n();
  const { supabase, configured, user, profile, salonWhatsApp } = useApp();
  const [searchParams] = useSearchParams();

  const [services, setServices] = useState(FALLBACK_SERVICES);
  const [slug, setSlug] = useState(searchParams.get('service') || FALLBACK_SERVICES[0].slug);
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

  const service = useMemo(
    () => services.find((s) => s.slug === slug) || services[0],
    [services, slug]
  );

  // Live price list (falls back to the salon's published list if the DB is not ready).
  useEffect(() => {
    if (!supabase) {
      setServices(FALLBACK_SERVICES);
      return;
    }
    let active = true;
    supabase
      .from('services')
      .select('id, slug, name_en, name_hi, description_en, description_hi, price_inr, duration_minutes, sort_order, active')
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .then(({ data }) => {
        if (!active || !data || data.length === 0) return;
        setServices(data);
      });
    return () => {
      active = false;
    };
  }, [supabase]);

  const loadSlots = useCallback(async () => {
    if (!supabase || !date) {
      setTaken([]);
      return;
    }
    setSlotsLoading(true);
    const { data, error: slotError } = await supabase.rpc('booked_slots', { p_date: date });
    setSlotsLoading(false);
    if (slotError) {
      setTaken([]);
      return;
    }
    setTaken(
      (data || []).map((row) => {
        const value = typeof row === 'string' ? row : row.appointment_time;
        return String(value || '').slice(0, 5);
      })
    );
  }, [supabase, date]);

  useEffect(() => {
    if (!user) return;
    loadSlots();
  }, [user, loadSlots]);

  const waMessage = created
    ? buildBookingMessage({
        t,
        lang,
        booking: {
          ...created,
          service_name: created.service_name,
        },
      })
    : '';
  const waHref = created ? whatsappLink(salonWhatsApp, waMessage) : null;

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (!service || !date || !time) {
      setError(t('book.errorRequired'));
      return;
    }
    if (taken.includes(time)) {
      setError(t('book.slotTaken'));
      return;
    }
    setSubmitting(true);
    const { data, error: insertError } = await supabase
      .from('appointments')
      .insert({
        customer_id: user.id,
        customer_name: profile?.full_name || user.email,
        customer_phone: profile?.phone || null,
        service_id: service.id || null,
        service_name: serviceName(service, lang),
        price_inr: service.price_inr,
        appointment_date: date,
        appointment_time: `${time}:00`,
        notes: notes.trim() || null,
        status: 'pending',
      })
      .select()
      .single();
    setSubmitting(false);

    if (insertError) {
      const msg = insertError.message || '';
      if (msg.includes('duplicate') || msg.includes('unique')) setError(t('book.slotTaken'));
      else setError(`${t('book.errorGeneric')} (${msg})`);
      return;
    }
    setCreated(data);
    setTime('');
    setNotes('');
    loadSlots();
  }

  function resetForm() {
    setCreated(null);
    setError('');
    setTime('');
    setNotes('');
    loadSlots();
  }

  if (!configured) {
    return (
      <div className="container section">
        <ConfigRequired />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container section">
        <div className="auth-wrap">
          <div className="card auth-card">
            <div className="auth-head">
              <span className="eyebrow">{t('nav.book')}</span>
              <h1>{t('book.signInTitle')}</h1>
              <p className="lead" style={{ margin: '0 auto' }}>
                {t('book.signInBody')}
              </p>
            </div>
            <div className="stack">
              <Link className="btn btn-gold btn-block" to="/login?next=%2Fbook">
                {t('book.signInCta')}
              </Link>
              <Link className="btn btn-outline btn-block" to="/register">
                {t('nav.register')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (created) {
    return (
      <div className="container section">
        <div className="card success-card">
          <div className="success-icon">
            <CheckIcon />
          </div>
          <h1>{t('book.successTitle')}</h1>
          <p className="lead" style={{ margin: '0 auto' }}>
            {t('book.successBody')}
          </p>
          <span className="ref-badge">
            {t('book.reference')}: {shortRef(created.id)}
          </span>

          <div className="stack-sm" style={{ width: '100%', maxWidth: 420 }}>
            <div className="summary-row">
              <span className="k">{t('book.service')}</span>
              <span className="v">{created.service_name}</span>
            </div>
            <div className="summary-row">
              <span className="k">{t('book.date')}</span>
              <span className="v">{formatDate(created.appointment_date, lang)}</span>
            </div>
            <div className="summary-row">
              <span className="k">{t('book.time')}</span>
              <span className="v">{formatTime(created.appointment_time, lang)}</span>
            </div>
            <div className="summary-row">
              <span className="k">{t('book.total')}</span>
              <span className="v gold">{formatINR(created.price_inr)}</span>
            </div>
            <div className="summary-row" style={{ borderBottom: 0 }}>
              <span className="k">{t('admin.col.status')}</span>
              <span className="status-chip status-pending">{t('status.pending')}</span>
            </div>
          </div>

          <p className="help">{t('book.statusNote')}</p>

          <div className="btn-row" style={{ justifyContent: 'center' }}>
            {waHref ? (
              <a className="btn btn-wa" href={waHref} target="_blank" rel="noopener noreferrer">
                <WhatsAppIcon style={{ width: 18, height: 18 }} />
                {t('book.successWhatsApp')}
              </a>
            ) : (
              <span className="notice notice-warn">{t('book.successNoWhatsApp')}</span>
            )}
            <Link className="btn btn-outline" to="/account">
              {t('account.appointments')}
            </Link>
            <button type="button" className="btn btn-ghost" onClick={resetForm}>
              {t('book.successNew')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container section">
      <div className="page-head">
        <div>
          <span className="eyebrow">{t('nav.book')}</span>
          <h1>{t('book.title')}</h1>
          <p className="lead">{t('book.lead')}</p>
        </div>
        <Link className="btn btn-ghost btn-sm" to="/account">
          {t('account.appointments')}
        </Link>
      </div>

      <form className="booking-grid" onSubmit={handleSubmit}>
        <div className="card booking-form">
          <div className="step-block">
            <div className="step-title">
              <span className="num">1</span>
              {t('book.step1')}
            </div>
            <div className="service-options">
              {services.map((item) => (
                <button
                  type="button"
                  key={item.slug}
                  className={`service-option${slug === item.slug ? ' active' : ''}`}
                  onClick={() => setSlug(item.slug)}
                  aria-pressed={slug === item.slug}
                >
                  <span>{serviceName(item, lang)}</span>
                  <span className="opt-price">{formatINR(item.price_inr)}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="step-block">
            <div className="step-title">
              <span className="num">2</span>
              {t('book.step2')}
            </div>
            <div className="field">
              <label className="label" htmlFor="appointment-date">
                {t('book.date')}
              </label>
              <input
                id="appointment-date"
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

          <div className="step-block">
            <div className="step-title">
              <span className="num">3</span>
              {t('book.step3')}
            </div>
            {slotsLoading && (
              <p className="help">
                <span className="spinner" aria-hidden="true" /> {t('common.loading')}
              </p>
            )}
            <div className="slot-grid">
              {TIME_SLOTS.map((slot) => {
                const isTaken = taken.includes(slot);
                return (
                  <button
                    type="button"
                    key={slot}
                    className={`slot${time === slot ? ' active' : ''}${isTaken ? ' taken' : ''}`}
                    disabled={isTaken}
                    onClick={() => setTime(slot)}
                    aria-pressed={time === slot}
                    title={isTaken ? t('book.slotTaken') : formatTime(slot, lang)}
                  >
                    {formatTime(slot, lang)}
                  </button>
                );
              })}
            </div>
            <p className="help">{t('book.pendingSlots')}</p>
          </div>

          <div className="field">
            <label className="label" htmlFor="notes">
              {t('book.notes')} ({t('common.optional')})
            </label>
            <textarea
              id="notes"
              className="textarea"
              value={notes}
              maxLength={400}
              placeholder={t('book.notesPh')}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>

          {error && <div className="notice notice-error">{error}</div>}

          <button type="submit" className="btn btn-gold btn-block" disabled={submitting}>
            {submitting ? (
              <>
                <span className="spinner" aria-hidden="true" /> {t('book.submitting')}
              </>
            ) : (
              <>
                <ScissorsIcon style={{ width: 18, height: 18 }} />
                {t('book.submit')}
              </>
            )}
          </button>
        </div>

        <aside className="card summary">
          <h2 className="summary-title">{t('book.summary')}</h2>
          <div className="summary-row">
            <span className="k">{t('book.service')}</span>
            <span className="v">{service ? serviceName(service, lang) : '—'}</span>
          </div>
          <div className="summary-row">
            <span className="k">{t('book.date')}</span>
            <span className="v">{date ? formatDate(date, lang) : '—'}</span>
          </div>
          <div className="summary-row">
            <span className="k">{t('book.time')}</span>
            <span className="v">{time ? formatTime(time, lang) : '—'}</span>
          </div>
          <div className="summary-row">
            <span className="k">{t('book.duration')}</span>
            <span className="v">
              {service ? `${service.duration_minutes} ${t('common.min')}` : '—'}
            </span>
          </div>
          <div className="summary-total">
            <span className="k">{t('book.total')}</span>
            <span className="v">{formatINR(service?.price_inr || 0)}</span>
          </div>
          <p className="help">{t('book.statusNote')}</p>
          <div className="notice">
            {t('book.notes')}: {notes ? notes.slice(0, 80) : '—'}
          </div>
        </aside>
      </form>
    </div>
  );
}
