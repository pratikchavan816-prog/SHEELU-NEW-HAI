import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import {
  availableSlots,
  createBooking,
  listSalons,
  salonDetail,
  friendlyError,
} from '../lib/platform.js';
import { useBi, inr, fmtTime, fmtDate, todayISO, addDaysISO, Loading, Notice, Empty } from '../components/ui.jsx';

export default function Booking() {
  const bi = useBi();
  const { supabase, user, profile, configured } = useApp();
  const [params] = useSearchParams();
  const salonId = params.get('salon');

  const [salons, setSalons] = useState(null);
  const [detail, setDetail] = useState(null);
  const [selected, setSelected] = useState([]);
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState('');
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [method, setMethod] = useState('cash');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  /* ------------------------------------------------------------ salons */
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    listSalons(supabase)
      .then((rows) => alive && setSalons(Array.isArray(rows) ? rows : []))
      .catch((err) => alive && setError(friendlyError(err)));
    return () => {
      alive = false;
    };
  }, [supabase]);

  const activeSalonId = salonId || (salons && salons.length === 1 ? salons[0].id : null);

  useEffect(() => {
    if (!supabase || !activeSalonId) return;
    let alive = true;
    setDetail(null);
    salonDetail(supabase, activeSalonId)
      .then((d) => alive && setDetail(d))
      .catch((err) => alive && setError(friendlyError(err)));
    return () => {
      alive = false;
    };
  }, [supabase, activeSalonId]);

  useEffect(() => {
    if (profile?.full_name) setName((current) => current || profile.full_name);
    if (profile?.phone) setPhone((current) => current || profile.phone);
  }, [profile]);

  const services = detail?.services || [];
  const salon = detail?.salon || null;

  const chosen = useMemo(
    () => services.filter((service) => selected.includes(service.id)),
    [services, selected]
  );
  const total = chosen.reduce((sum, service) => sum + Number(service.price || 0), 0);
  const duration = chosen.reduce((sum, service) => sum + Number(service.duration || 30), 0);

  const loadSlots = useCallback(async () => {
    if (!supabase || !activeSalonId || !date) return;
    setSlotsLoading(true);
    try {
      const list = await availableSlots(supabase, activeSalonId, date, duration || 30);
      setSlots(Array.isArray(list) ? list : []);
      setTime((current) => (Array.isArray(list) && list.includes(current) ? current : ''));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSlotsLoading(false);
    }
  }, [supabase, activeSalonId, date, duration]);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  const toggleService = (id) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
    );
  };

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (!user) {
      setError(bi('Please sign in to book.', 'बुक करने के लिए साइन इन करें।'));
      return;
    }
    if (!activeSalonId || chosen.length === 0) {
      setError(bi('Select at least one service.', 'कम से कम एक सेवा चुनें।'));
      return;
    }
    if (!time) {
      setError(bi('Choose an available time slot.', 'उपलब्ध समय चुनें।'));
      return;
    }
    setSubmitting(true);
    try {
      const booking = await createBooking(supabase, {
        salonId: activeSalonId,
        serviceIds: chosen.map((service) => service.id),
        date,
        time: `${time}:00`,
        name: name.trim() || profile?.full_name || 'Customer',
        phone: phone.trim(),
        notes: notes.trim(),
        paymentMethod: method,
      });
      setResult(booking);
      setSelected([]);
      setNotes('');
      setTime('');
      loadSlots();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (!configured) {
    return (
      <div className="container section">
        <Notice tone="warn">
          {bi('Database not configured yet.', 'डेटाबेस अभी कॉन्फ़िगर नहीं है।')}{' '}
          <Link to="/setup">{bi('Open setup', 'सेटअप')}</Link>
        </Notice>
      </div>
    );
  }

  if (result) {
    const waNumber = String(result.salonWhatsapp || '').replace(/\D/g, '');
    const message = encodeURIComponent(
      `Booking ${result.reference || ''} · ${result.serviceName} · ${result.date} ${fmtTime(result.time)}`
    );
    return (
      <div className="container section">
        <div className="success-card">
          <div className="success-icon" aria-hidden="true">
            ✓
          </div>
          <h1>{bi('Appointment requested', 'अपॉइंटमेंट अनुरोध भेजा गया')}</h1>
          <p className="lead">
            {bi(
              'Your request is saved and the salon owner has been notified in the app.',
              'आपका अनुरोध सुरक्षित है और सैलून मालिक को ऐप में सूचित कर दिया गया है।'
            )}
          </p>
          <div className="summary">
            <div className="summary-row">
              <span>{bi('Reference', 'संदर्भ')}</span>
              <strong className="ref-badge">{result.reference}</strong>
            </div>
            <div className="summary-row">
              <span>{bi('Salon', 'सैलून')}</span>
              <strong>{result.salonName}</strong>
            </div>
            <div className="summary-row">
              <span>{bi('Services', 'सेवाएँ')}</span>
              <strong>{result.serviceName}</strong>
            </div>
            <div className="summary-row">
              <span>{bi('When', 'कब')}</span>
              <strong>
                {fmtDate(result.date)} · {fmtTime(result.time)}
              </strong>
            </div>
            <div className="summary-row">
              <span>{bi('Duration', 'अवधि')}</span>
              <strong>{result.duration} {bi('min', 'मिनट')}</strong>
            </div>
            <div className="summary-total">
              <span>{bi('Total', 'कुल')}</span>
              <strong>{inr(result.price)}</strong>
            </div>
            <div className="summary-row">
              <span>{bi('Payment', 'भुगतान')}</span>
              <strong>
                {result.paymentMethod === 'online'
                  ? bi('Online (pending)', 'ऑनलाइन (लंबित)')
                  : bi('Cash at salon', 'सैलून में नकद')}
              </strong>
            </div>
          </div>

          <p className="muted">
            {bi(
              'Automatic WhatsApp messages are only sent after the salon connects the WhatsApp Business API. Until then this app shows every status change in your account, and the button below opens WhatsApp with the booking details filled in.',
              'सैलून द्वारा WhatsApp Business API जोड़े जाने तक स्वचालित संदेश नहीं भेजे जाते। तब तक हर स्थिति बदलाव आपके खाते में दिखेगा और नीचे का बटन विवरण सहित WhatsApp खोलता है।'
            )}
          </p>

          <div className="btn-row">
            <Link className="btn btn-gold" to="/account">
              {bi('View my bookings', 'मेरी बुकिंग देखें')}
            </Link>
            {waNumber ? (
              <a
                className="btn btn-wa"
                href={`https://wa.me/${waNumber}?text=${message}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {bi('Send on WhatsApp', 'WhatsApp पर भेजें')}
              </a>
            ) : null}
            <button type="button" className="btn btn-outline" onClick={() => setResult(null)}>
              {bi('Book another', 'और बुक करें')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container section">
      <header className="page-head">
        <p className="eyebrow">{bi('Booking', 'बुकिंग')}</p>
        <h1>{bi('Book your appointment', 'अपना अपॉइंटमेंट बुक करें')}</h1>
        <p className="lead">
          {bi(
            'Pick one or more services, choose a free slot and confirm. Prices and duration are calculated automatically.',
            'एक या अधिक सेवाएँ चुनें, खाली समय चुनें और पुष्टि करें। दाम और अवधि स्वतः जुड़ जाते हैं।'
          )}
        </p>
      </header>

      {error && <Notice tone="error">{error}</Notice>}

      {salons && salons.length === 0 ? (
        <Empty>
          {bi('No salon is available for booking yet.', 'अभी कोई सैलून बुकिंग के लिए उपलब्ध नहीं है।')}{' '}
          <Link to="/owner">{bi('Register a salon', 'सैलून रजिस्टर करें')}</Link>
        </Empty>
      ) : null}

      {salons && salons.length > 1 && !salonId ? (
        <section className="section section--tight">
          <div className="section-head">
            <h2>{bi('Choose a salon', 'सैलून चुनें')}</h2>
          </div>
          <div className="services-grid">
            {salons.map((row) => (
              <Link className="service-card" key={row.id} to={`/book?salon=${row.id}`}>
                <div className="service-card-head">
                  <h3 className="service-name">{row.name}</h3>
                  <span className="service-price">{inr(row.minPrice)}</span>
                </div>
                <p className="service-desc">{row.city || row.address || ''}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {activeSalonId && !detail ? <Loading /> : null}

      {detail ? (
        <form className="booking-form" onSubmit={handleSubmit}>
          <div className="booking-grid">
            <div className="panel">
              <h3 className="step-title">
                1. {bi('Services', 'सेवाएँ')} · {salon?.name}
              </h3>
              {services.length === 0 ? (
                <Empty>{bi('No services published.', 'कोई सेवा उपलब्ध नहीं।')}</Empty>
              ) : (
                <div className="service-options">
                  {services.map((service) => (
                    <label
                      className={`service-option${selected.includes(service.id) ? ' selected' : ''}`}
                      key={service.id}
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(service.id)}
                        onChange={() => toggleService(service.id)}
                      />
                      <span className="cell-strong">
                        {bi(service.name, service.nameHi || service.name)}
                      </span>
                      <span className="cell-sub">
                        {service.duration} {bi('min', 'मिनट')}
                      </span>
                      <span className="service-price">{inr(service.price)}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="panel">
              <h3 className="step-title">2. {bi('Date & time', 'तारीख और समय')}</h3>
              <div className="form-grid">
                <label className="field">
                  <span className="label">{bi('Date', 'तारीख')}</span>
                  <input
                    className="input"
                    type="date"
                    value={date}
                    min={todayISO()}
                    max={addDaysISO(todayISO(), 60)}
                    onChange={(event) => setDate(event.target.value)}
                    required
                  />
                </label>
                <div className="field">
                  <span className="label">
                    {bi('Free slots', 'खाली समय')} {duration ? `· ${duration} ${bi('min', 'मिनट')}` : ''}
                  </span>
                  {slotsLoading ? (
                    <Loading label={bi('Checking slots…', 'समय जाँच रहे हैं…')} />
                  ) : slots.length === 0 ? (
                    <p className="muted">
                      {bi(
                        'No free slot on this date. Try another day.',
                        'इस तारीख को कोई खाली समय नहीं। दूसरा दिन चुनें।'
                      )}
                    </p>
                  ) : (
                    <div className="slot-grid">
                      {slots.map((slot) => (
                        <button
                          type="button"
                          key={slot}
                          className={`slot${time === slot ? ' selected' : ''}`}
                          onClick={() => setTime(slot)}
                          aria-pressed={time === slot}
                        >
                          {fmtTime(slot)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="panel">
              <h3 className="step-title">3. {bi('Your details', 'आपका विवरण')}</h3>
              <div className="form-grid">
                <label className="field">
                  <span className="label">{bi('Name', 'नाम')}</span>
                  <input
                    className="input"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span className="label">{bi('Mobile number', 'मोबाइल नंबर')}</span>
                  <input
                    className="input"
                    value={phone}
                    inputMode="tel"
                    onChange={(event) => setPhone(event.target.value)}
                    placeholder="98XXXXXXXX"
                  />
                </label>
              </div>
              <label className="field">
                <span className="label">{bi('Notes for the salon', 'सैलून के लिए टिप्पणी')}</span>
                <textarea
                  className="textarea"
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={bi('Optional', 'वैकल्पिक')}
                />
              </label>
            </div>

            <div className="panel">
              <h3 className="step-title">4. {bi('Payment', 'भुगतान')}</h3>
              <label className="service-option">
                <input
                  type="radio"
                  name="method"
                  value="cash"
                  checked={method === 'cash'}
                  onChange={() => setMethod('cash')}
                />
                <span className="cell-strong">{bi('Pay at salon (cash)', 'सैलून में नकद भुगतान')}</span>
              </label>
              <label className="service-option">
                <input
                  type="radio"
                  name="method"
                  value="online"
                  checked={method === 'online'}
                  disabled={!salon?.onlinePayments}
                  onChange={() => setMethod('online')}
                />
                <span className="cell-strong">{bi('Pay online', 'ऑनलाइन भुगतान')}</span>
                <span className="cell-sub">
                  {salon?.onlinePayments
                    ? bi('UPI, cards, net banking', 'UPI, कार्ड, नेट बैंकिंग')
                    : bi('Not enabled for this salon', 'इस सैलून के लिए उपलब्ध नहीं')}
                </span>
              </label>

              <div className="summary">
                <div className="summary-title">{bi('Summary', 'सारांश')}</div>
                {chosen.length === 0 ? (
                  <p className="muted">{bi('No service selected.', 'कोई सेवा नहीं चुनी।')}</p>
                ) : (
                  chosen.map((service) => (
                    <div className="summary-row" key={service.id}>
                      <span>{bi(service.name, service.nameHi || service.name)}</span>
                      <span>{inr(service.price)}</span>
                    </div>
                  ))
                )}
                <div className="summary-row">
                  <span>{bi('Estimated duration', 'अनुमानित अवधि')}</span>
                  <span>{duration} {bi('min', 'मिनट')}</span>
                </div>
                <div className="summary-total">
                  <span>{bi('Total', 'कुल')}</span>
                  <strong>{inr(total)}</strong>
                </div>
              </div>

              {!user ? (
                <Notice tone="warn">
                  <Link to="/login">{bi('Sign in', 'साइन इन')}</Link>{' '}
                  {bi('to confirm this booking.', 'इस बुकिंग की पुष्टि के लिए।')}
                </Notice>
              ) : (
                <button className="btn btn-gold btn-block" type="submit" disabled={submitting}>
                  {submitting
                    ? bi('Sending request…', 'अनुरोध भेज रहे हैं…')
                    : bi('Request appointment', 'अपॉइंटमेंट का अनुरोध करें')}
                </button>
              )}
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}
