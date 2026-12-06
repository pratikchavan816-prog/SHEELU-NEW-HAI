import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import {
  ownerSalon,
  ownerUpdateSalon,
  ownerUpsertService,
  ownerDeleteService,
  ownerSetHours,
  ownerToggleHoliday,
  registerOwner,
  salonBookings,
  salonPayments,
  updateBooking,
  markCashPaid,
  bookingMessages,
  sendBookingMessage,
  statusMeta,
  friendlyError,
} from '../lib/platform.js';
import {
  useBi,
  inr,
  fmtDate,
  fmtTime,
  fmtDateTime,
  todayISO,
  StatusChip,
  Notice,
  Loading,
  Tabs,
  Stat,
  Empty,
} from '../components/ui.jsx';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_HI = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const STATUS_ACTIONS = [
  { status: 'accepted', en: 'Accept', hi: 'स्वीकार', tone: 'btn-gold' },
  { status: 'confirmed', en: 'Confirm', hi: 'पुष्टि', tone: 'btn-gold' },
  { status: 'rejected', en: 'Reject', hi: 'अस्वीकार करें', tone: 'btn-ghost' },
  { status: 'completed', en: 'Completed', hi: 'पूर्ण', tone: 'btn-outline' },
  { status: 'no_show', en: 'No show', hi: 'अनुपस्थित', tone: 'btn-ghost' },
];

const EMPTY_SERVICE = { id: '', name: '', nameHi: '', price: '', duration: 30, description: '' };

export default function Owner() {
  const bi = useBi();
  const { supabase, user, me, reloadMe, configured } = useApp();
  const [tab, setTab] = useState('bookings');
  const [data, setData] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [payments, setPayments] = useState([]);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState('');
  const [serviceForm, setServiceForm] = useState(EMPTY_SERVICE);
  const [hours, setHours] = useState([]);
  const [holidayDate, setHolidayDate] = useState(todayISO());
  const [profileForm, setProfileForm] = useState({});
  const [reschedule, setReschedule] = useState({ id: '', date: '', time: '' });
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [registerForm, setRegisterForm] = useState({
    salonName: '',
    ownerName: '',
    phone: '',
    city: '',
    whatsapp: '',
  });

  const salonId = useMemo(() => {
    if (!me) return null;
    return me.salonId || (me.backupSalonIds && me.backupSalonIds[0]) || null;
  }, [me]);

  const load = useCallback(async () => {
    if (!supabase || !salonId) return;
    try {
      const [detail, bookingRows, paymentRows] = await Promise.all([
        ownerSalon(supabase, salonId),
        salonBookings(supabase, salonId),
        salonPayments(supabase, salonId),
      ]);
      setData(detail);
      setBookings(Array.isArray(bookingRows) ? bookingRows : []);
      setPayments(Array.isArray(paymentRows) ? paymentRows : []);
      setProfileForm({
        name: detail?.salon?.name || '',
        city: detail?.salon?.city || '',
        address: detail?.salon?.address || '',
        phone: detail?.salon?.phone || '',
        whatsapp: detail?.salon?.whatsapp || '',
        about: detail?.salon?.about || '',
        onlinePayments: Boolean(detail?.salon?.onlinePayments),
        paymentPolicy: detail?.salon?.paymentPolicy || 'both',
        cancellationHours: detail?.salon?.cancellationHours || 2,
      });
      const rows = (detail?.hours || []).map((row) => ({
        weekday: row.weekday,
        closed: Boolean(row.closed),
        openTime: row.openTime || row.open_time || '10:00',
        closeTime: row.closeTime || row.close_time || '21:00',
      }));
      setHours(
        rows.length
          ? rows.sort((a, b) => a.weekday - b.weekday)
          : Array.from({ length: 7 }, (_, weekday) => ({
              weekday,
              closed: weekday === 0,
              openTime: '10:00',
              closeTime: '21:00',
            }))
      );
      setError('');
    } catch (err) {
      setError(friendlyError(err));
    }
  }, [supabase, salonId]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(key, action, successMessage) {
    setBusy(key);
    setError('');
    setInfo('');
    try {
      await action();
      if (successMessage) setInfo(successMessage);
      await load();
      await reloadMe?.();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  async function handleRegister(event) {
    event.preventDefault();
    await run('register', () => registerOwner(supabase, registerForm), bi('Salon registered.', 'सैलून रजिस्टर हो गया।'));
  }

  async function handleStatus(booking, status) {
    await run(
      `${booking.id}-${status}`,
      () => updateBooking(supabase, booking.id, { status }),
      bi('Booking updated.', 'बुकिंग अपडेट हुई।')
    );
  }

  async function handleReschedule(event) {
    event.preventDefault();
    await run(
      'reschedule',
      () =>
        updateBooking(supabase, reschedule.id, {
          status: 'reschedule_requested',
          date: reschedule.date,
          time: reschedule.time ? `${reschedule.time}:00` : null,
        }),
      bi('Reschedule request sent to the customer.', 'समय बदलने का अनुरोध ग्राहक को भेजा गया।')
    );
    setReschedule({ id: '', date: '', time: '' });
  }

  async function handleServiceSubmit(event) {
    event.preventDefault();
    await run(
      'service',
      () =>
        ownerUpsertService(supabase, salonId, {
          id: serviceForm.id || null,
          name: serviceForm.name,
          nameHi: serviceForm.nameHi,
          price: serviceForm.price,
          duration: serviceForm.duration,
          description: serviceForm.description,
        }),
      bi('Service saved.', 'सेवा सहेजी गई।')
    );
    setServiceForm(EMPTY_SERVICE);
  }

  async function handleHours(event) {
    event.preventDefault();
    await run('hours', () => ownerSetHours(supabase, salonId, hours), bi('Opening hours saved.', 'समय सहेजा गया।'));
  }

  async function handleProfile(event) {
    event.preventDefault();
    await run(
      'profile',
      () => ownerUpdateSalon(supabase, salonId, profileForm),
      bi('Salon profile saved.', 'सैलून प्रोफ़ाइल सहेजी गई।')
    );
  }

  async function openThread(booking) {
    setThread(booking);
    setMessages([]);
    try {
      const rows = await bookingMessages(supabase, booking.id);
      setMessages(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!draft.trim()) return;
    setBusy('message');
    try {
      await sendBookingMessage(supabase, thread.id, draft.trim());
      setDraft('');
      const rows = await bookingMessages(supabase, thread.id);
      setMessages(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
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

  if (!user) {
    return (
      <div className="container section">
        <div className="auth-card">
          <h1>{bi('Owner sign in', 'मालिक साइन इन')}</h1>
          <p className="lead">
            {bi('Sign in with your salon owner account.', 'अपने सैलून मालिक खाते से साइन इन करें।')}
          </p>
          <div className="btn-row">
            <Link className="btn btn-gold" to="/login">{bi('Sign in', 'साइन इन')}</Link>
            <Link className="btn btn-outline" to="/register">{bi('Create owner account', 'मालिक खाता बनाएँ')}</Link>
          </div>
        </div>
      </div>
    );
  }

  if (!salonId) {
    return (
      <div className="container section">
        <header className="page-head">
          <p className="eyebrow">{bi('Salon owner', 'सैलून मालिक')}</p>
          <h1>{bi('Register your salon', 'अपना सैलून रजिस्टर करें')}</h1>
          <p className="lead">
            {bi(
              'Your account does not manage a salon yet. Create one to publish services and receive bookings.',
              'आपका खाता अभी किसी सैलून का मालिक नहीं है। सेवाएँ प्रकाशित करने और बुकिंग पाने के लिए सैलून जोड़ें।'
            )}
          </p>
        </header>
        {error && <Notice tone="error">{error}</Notice>}
        {info && <Notice tone="ok">{info}</Notice>}
        <form className="panel" onSubmit={handleRegister}>
          <div className="form-grid">
            <label className="field">
              <span className="label">{bi('Salon name', 'सैलून का नाम')}</span>
              <input
                className="input"
                required
                value={registerForm.salonName}
                onChange={(event) => setRegisterForm({ ...registerForm, salonName: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('Owner name', 'मालिक का नाम')}</span>
              <input
                className="input"
                value={registerForm.ownerName}
                onChange={(event) => setRegisterForm({ ...registerForm, ownerName: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('Phone', 'फ़ोन')}</span>
              <input
                className="input"
                value={registerForm.phone}
                onChange={(event) => setRegisterForm({ ...registerForm, phone: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('City', 'शहर')}</span>
              <input
                className="input"
                value={registerForm.city}
                onChange={(event) => setRegisterForm({ ...registerForm, city: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('WhatsApp number', 'WhatsApp नंबर')}</span>
              <input
                className="input"
                inputMode="tel"
                value={registerForm.whatsapp}
                onChange={(event) => setRegisterForm({ ...registerForm, whatsapp: event.target.value })}
                placeholder="919876543210"
              />
            </label>
          </div>
          <button className="btn btn-gold" type="submit" disabled={busy === 'register'}>
            {bi('Create my salon', 'मेरा सैलून बनाएँ')}
          </button>
        </form>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container section">
        {error ? <Notice tone="error" onRetry={load} retryLabel={bi('Retry', 'फिर कोशिश')}>{error}</Notice> : <Loading />}
      </div>
    );
  }

  const stats = data.stats || {};
  const pendingCount = bookings.filter((row) => row.status === 'pending').length;

  return (
    <div className="container section">
      <header className="page-head">
        <p className="eyebrow">{bi('Owner dashboard', 'मालिक डैशबोर्ड')}</p>
        <h1>{data.salon?.name}</h1>
        <p className="lead">
          {[data.salon?.city, data.salon?.address].filter(Boolean).join(' · ')}
        </p>
        <div className="btn-row">
          <Link className="btn btn-outline" to={`/salons/${salonId}`}>{bi('Public page', 'सार्वजनिक पेज')}</Link>
          {data.salon?.whatsapp ? (
            <a
              className="btn btn-wa"
              href={`https://wa.me/${String(data.salon.whatsapp).replace(/\D/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp
            </a>
          ) : null}
        </div>
      </header>

      {error && <Notice tone="error" onRetry={load} retryLabel={bi('Retry', 'फिर कोशिश')}>{error}</Notice>}
      {info && <Notice tone="ok">{info}</Notice>}

      <div className="admin-stats">
        <Stat label={bi('Pending', 'लंबित')} value={pendingCount} />
        <Stat label={bi('Today', 'आज')} value={stats.today ?? 0} />
        <Stat label={bi('Total bookings', 'कुल बुकिंग')} value={bookings.length} />
        <Stat label={bi('Payments', 'भुगतान')} value={payments.length} />
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'bookings', en: 'Bookings', hi: 'बुकिंग', count: pendingCount },
          { id: 'services', en: 'Services', hi: 'सेवाएँ', count: data.services?.length || 0 },
          { id: 'hours', en: 'Hours & holidays', hi: 'समय और अवकाश' },
          { id: 'salon', en: 'Salon profile', hi: 'सैलून प्रोफ़ाइल' },
          { id: 'payments', en: 'Payments', hi: 'भुगतान' },
          { id: 'reports', en: 'Reports', hi: 'रिपोर्ट' },
        ]}
      />

      {tab === 'bookings' ? (
        bookings.length === 0 ? (
          <Empty>{bi('No booking requests yet.', 'अभी कोई बुकिंग अनुरोध नहीं।')}</Empty>
        ) : (
          <div className="stack">
            {bookings.map((booking) => (
              <article className="card" key={booking.id}>
                <div className="spread">
                  <div>
                    <h3 className="mt-0">{booking.customerName}</h3>
                    <p className="cell-sub">
                      {booking.reference} · {booking.customerPhone || bi('no phone', 'फ़ोन नहीं')}
                    </p>
                  </div>
                  <StatusChip status={booking.status} meta={statusMeta(booking.status)} />
                </div>
                <p className="cell-strong">{booking.serviceName}</p>
                <div className="service-meta">
                  <span>{fmtDate(booking.date)}</span>
                  <span>{fmtTime(booking.time)}</span>
                  <span>{booking.duration} {bi('min', 'मिनट')}</span>
                  <span>{inr(booking.price)}</span>
                  <span>
                    {booking.paymentMethod === 'online' ? bi('Online', 'ऑनलाइन') : bi('Cash', 'नकद')} ·{' '}
                    {booking.paymentStatus}
                  </span>
                </div>
                {booking.notes ? <p className="muted">“{booking.notes}”</p> : null}
                {booking.assignedOwner ? (
                  <p className="help">
                    {bi('Responsible', 'ज़िम्मेदार')}: {booking.assignedOwner}
                  </p>
                ) : null}
                <div className="row-actions">
                  {STATUS_ACTIONS.map((action) => (
                    <button
                      key={action.status}
                      type="button"
                      className={`btn ${action.tone} btn-sm`}
                      disabled={busy === `${booking.id}-${action.status}` || booking.status === action.status}
                      onClick={() => handleStatus(booking, action.status)}
                    >
                      {bi(action.en, action.hi)}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setReschedule({ id: booking.id, date: booking.date, time: '' })}
                  >
                    {bi('Reschedule', 'समय बदलें')}
                  </button>
                  {booking.paymentMethod === 'cash' && booking.paymentStatus !== 'paid' ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busy === `cash-${booking.id}`}
                      onClick={() =>
                        run(
                          `cash-${booking.id}`,
                          () => markCashPaid(supabase, booking.id),
                          bi('Cash received recorded.', 'नकद प्राप्ति दर्ज हुई।')
                        )
                      }
                    >
                      {bi('Cash received', 'नकद प्राप्त')}
                    </button>
                  ) : null}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openThread(booking)}>
                    {bi('Messages', 'संदेश')}
                  </button>
                </div>

                {reschedule.id === booking.id ? (
                  <form className="row mt-2" onSubmit={handleReschedule}>
                    <input
                      className="input"
                      type="date"
                      required
                      value={reschedule.date}
                      min={todayISO()}
                      onChange={(event) => setReschedule({ ...reschedule, date: event.target.value })}
                    />
                    <input
                      className="input"
                      type="time"
                      required
                      value={reschedule.time}
                      onChange={(event) => setReschedule({ ...reschedule, time: event.target.value })}
                    />
                    <button className="btn btn-gold btn-sm" type="submit" disabled={busy === 'reschedule'}>
                      {bi('Send new time', 'नया समय भेजें')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setReschedule({ id: '', date: '', time: '' })}
                    >
                      {bi('Cancel', 'रद्द')}
                    </button>
                  </form>
                ) : null}
              </article>
            ))}
          </div>
        )
      ) : null}

      {tab === 'services' ? (
        <div className="info-grid">
          <form className="panel" onSubmit={handleServiceSubmit}>
            <h3 className="mt-0">
              {serviceForm.id ? bi('Edit service', 'सेवा संपादित करें') : bi('Add service', 'सेवा जोड़ें')}
            </h3>
            <label className="field">
              <span className="label">{bi('Name (English)', 'नाम (अंग्रेज़ी)')}</span>
              <input
                className="input"
                required
                value={serviceForm.name}
                onChange={(event) => setServiceForm({ ...serviceForm, name: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('Name (Hindi)', 'नाम (हिंदी)')}</span>
              <input
                className="input"
                value={serviceForm.nameHi}
                onChange={(event) => setServiceForm({ ...serviceForm, nameHi: event.target.value })}
              />
            </label>
            <div className="form-grid">
              <label className="field">
                <span className="label">{bi('Price (₹)', 'दाम (₹)')}</span>
                <input
                  className="input"
                  type="number"
                  min="0"
                  required
                  value={serviceForm.price}
                  onChange={(event) => setServiceForm({ ...serviceForm, price: event.target.value })}
                />
              </label>
              <label className="field">
                <span className="label">{bi('Duration (min)', 'अवधि (मिनट)')}</span>
                <input
                  className="input"
                  type="number"
                  min="5"
                  step="5"
                  value={serviceForm.duration}
                  onChange={(event) => setServiceForm({ ...serviceForm, duration: event.target.value })}
                />
              </label>
            </div>
            <label className="field">
              <span className="label">{bi('Description', 'विवरण')}</span>
              <textarea
                className="textarea"
                rows={2}
                value={serviceForm.description}
                onChange={(event) => setServiceForm({ ...serviceForm, description: event.target.value })}
              />
            </label>
            <div className="btn-row">
              <button className="btn btn-gold" type="submit" disabled={busy === 'service'}>
                {bi('Save service', 'सेवा सहेजें')}
              </button>
              {serviceForm.id ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setServiceForm(EMPTY_SERVICE)}
                >
                  {bi('New service', 'नई सेवा')}
                </button>
              ) : null}
            </div>
          </form>

          <div className="panel">
            <h3 className="mt-0">{bi('Price list', 'मूल्य सूची')}</h3>
            {(data.services || []).length === 0 ? (
              <Empty>{bi('No services yet.', 'अभी कोई सेवा नहीं।')}</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{bi('Service', 'सेवा')}</th>
                      <th>{bi('Price', 'दाम')}</th>
                      <th>{bi('Min', 'मिनट')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.services.map((service) => (
                      <tr key={service.id}>
                        <td className="cell-strong">
                          {service.name}
                          {service.active === false ? (
                            <span className="badge-soft"> {bi('hidden', 'छिपी')}</span>
                          ) : null}
                        </td>
                        <td>{inr(service.price)}</td>
                        <td>{service.duration}</td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() =>
                                setServiceForm({
                                  id: service.id,
                                  name: service.name,
                                  nameHi: service.nameHi || '',
                                  price: service.price,
                                  duration: service.duration,
                                  description: service.description || '',
                                })
                              }
                            >
                              {bi('Edit', 'संपादन')}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={busy === `del-${service.id}`}
                              onClick={() =>
                                run(
                                  `del-${service.id}`,
                                  () => ownerDeleteService(supabase, salonId, service.id),
                                  bi('Service removed.', 'सेवा हटाई गई।')
                                )
                              }
                            >
                              {bi('Remove', 'हटाएँ')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'hours' ? (
        <div className="info-grid">
          <form className="panel" onSubmit={handleHours}>
            <h3 className="mt-0">{bi('Working hours', 'काम के घंटे')}</h3>
            {hours.map((row, index) => (
              <div className="hours-row" key={row.weekday}>
                <span>{bi(WEEKDAYS[row.weekday], WEEKDAYS_HI[row.weekday])}</span>
                <span className="row-actions">
                  <input
                    className="input"
                    type="time"
                    value={row.openTime}
                    onChange={(event) => {
                      const next = [...hours];
                      next[index] = { ...row, openTime: event.target.value };
                      setHours(next);
                    }}
                  />
                  <input
                    className="input"
                    type="time"
                    value={row.closeTime}
                    onChange={(event) => {
                      const next = [...hours];
                      next[index] = { ...row, closeTime: event.target.value };
                      setHours(next);
                    }}
                  />
                  <label className="chip">
                    <input
                      type="checkbox"
                      checked={row.closed}
                      onChange={(event) => {
                        const next = [...hours];
                        next[index] = { ...row, closed: event.target.checked };
                        setHours(next);
                      }}
                    />{' '}
                    {bi('Closed', 'बंद')}
                  </label>
                </span>
              </div>
            ))}
            <button className="btn btn-gold" type="submit" disabled={busy === 'hours'}>
              {bi('Save hours', 'समय सहेजें')}
            </button>
          </form>

          <div className="panel">
            <h3 className="mt-0">{bi('Holidays', 'अवकाश')}</h3>
            <div className="row">
              <input
                className="input"
                type="date"
                value={holidayDate}
                min={todayISO()}
                onChange={(event) => setHolidayDate(event.target.value)}
              />
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busy === 'holiday'}
                onClick={() =>
                  run(
                    'holiday',
                    () => ownerToggleHoliday(supabase, salonId, holidayDate),
                    bi('Holiday updated.', 'अवकाश अपडेट हुआ।')
                  )
                }
              >
                {bi('Toggle holiday', 'अवकाश बदलें')}
              </button>
            </div>
            {(data.holidays || []).length === 0 ? (
              <p className="muted">{bi('No holidays scheduled.', 'कोई अवकाश नहीं।')}</p>
            ) : (
              <ul className="hours-list">
                {data.holidays.map((row) => (
                  <li className="hours-row" key={row.date || row.id}>
                    <span>{fmtDate(row.date)}</span>
                    <span className="cell-sub">{row.reason || bi('Holiday', 'अवकाश')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'salon' ? (
        <form className="panel" onSubmit={handleProfile}>
          <h3 className="mt-0">{bi('Salon information', 'सैलून जानकारी')}</h3>
          <div className="form-grid">
            <label className="field">
              <span className="label">{bi('Salon name', 'सैलून नाम')}</span>
              <input
                className="input"
                value={profileForm.name || ''}
                onChange={(event) => setProfileForm({ ...profileForm, name: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('City', 'शहर')}</span>
              <input
                className="input"
                value={profileForm.city || ''}
                onChange={(event) => setProfileForm({ ...profileForm, city: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('Address', 'पता')}</span>
              <input
                className="input"
                value={profileForm.address || ''}
                onChange={(event) => setProfileForm({ ...profileForm, address: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('Phone', 'फ़ोन')}</span>
              <input
                className="input"
                value={profileForm.phone || ''}
                onChange={(event) => setProfileForm({ ...profileForm, phone: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('WhatsApp number', 'WhatsApp नंबर')}</span>
              <input
                className="input"
                inputMode="tel"
                value={profileForm.whatsapp || ''}
                onChange={(event) => setProfileForm({ ...profileForm, whatsapp: event.target.value })}
                placeholder="919876543210"
              />
              <span className="help">
                {bi('International format without +. Used for one-tap WhatsApp messages.', 'अंतरराष्ट्रीय प्रारूप, + के बिना।')}
              </span>
            </label>
            <label className="field">
              <span className="label">{bi('Cancellation window (hours)', 'रद्द करने की समय सीमा (घंटे)')}</span>
              <input
                className="input"
                type="number"
                min="0"
                value={profileForm.cancellationHours || 2}
                onChange={(event) =>
                  setProfileForm({ ...profileForm, cancellationHours: Number(event.target.value) })
                }
              />
            </label>
          </div>
          <label className="field">
            <span className="label">{bi('About the salon', 'सैलून के बारे में')}</span>
            <textarea
              className="textarea"
              rows={3}
              value={profileForm.about || ''}
              onChange={(event) => setProfileForm({ ...profileForm, about: event.target.value })}
            />
          </label>
          <label className="service-option">
            <input
              type="checkbox"
              checked={Boolean(profileForm.onlinePayments)}
              onChange={(event) => setProfileForm({ ...profileForm, onlinePayments: event.target.checked })}
            />
            <span className="cell-strong">{bi('Accept online payments', 'ऑनलाइन भुगतान स्वीकारें')}</span>
            <span className="cell-sub">
              {bi(
                'Only works after the payment gateway keys are added in Settings.',
                'भुगतान गेटवे कुंजियाँ Settings में जोड़ने के बाद ही काम करेगा।'
              )}
            </span>
          </label>
          <button className="btn btn-gold" type="submit" disabled={busy === 'profile'}>
            {bi('Save profile', 'प्रोफ़ाइल सहेजें')}
          </button>
        </form>
      ) : null}

      {tab === 'payments' ? (
        <div className="panel">
          <h3 className="mt-0">{bi('Payments & collections', 'भुगतान और वसूली')}</h3>
          {payments.length === 0 ? (
            <Empty>{bi('No payments recorded yet.', 'अभी कोई भुगतान दर्ज नहीं।')}</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{bi('Date', 'तारीख')}</th>
                    <th>{bi('Customer', 'ग्राहक')}</th>
                    <th>{bi('Method', 'माध्यम')}</th>
                    <th>{bi('Amount', 'राशि')}</th>
                    <th>{bi('Status', 'स्थिति')}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((row) => (
                    <tr key={row.id}>
                      <td>{fmtDateTime(row.createdAt || row.created_at)}</td>
                      <td>{row.customerName || row.customer_name || '—'}</td>
                      <td>{row.method || row.provider || 'cash'}</td>
                      <td>{inr(row.amount)}</td>
                      <td>{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'reports' ? (
        <div className="panel">
          <h3 className="mt-0">{bi('Booking & revenue report', 'बुकिंग और आय रिपोर्ट')}</h3>
          <div className="admin-stats">
            <Stat label={bi('Total bookings', 'कुल बुकिंग')} value={bookings.length} />
            <Stat
              label={bi('Completed', 'पूर्ण')}
              value={bookings.filter((row) => row.status === 'completed').length}
            />
            <Stat
              label={bi('Cancelled', 'रद्द')}
              value={bookings.filter((row) => row.status === 'cancelled').length}
            />
            <Stat
              label={bi('Collected', 'वसूल')}
              value={inr(payments.filter((row) => row.status === 'paid').reduce((sum, row) => sum + Number(row.amount || 0), 0))}
            />
          </div>
          <p className="help">
            {bi(
              'Totals are calculated from the bookings and payments stored in your database.',
              'कुल आँकड़े आपके डेटाबेस की बुकिंग और भुगतान से बनते हैं।'
            )}
          </p>
          <h4>{bi('Backup owners assigned by Super Admin', 'सुपर एडमिन द्वारा नियुक्त बैकअप मालिक')}</h4>
          {(data.backups || []).length === 0 ? (
            <p className="muted">{bi('None assigned.', 'कोई नियुक्त नहीं।')}</p>
          ) : (
            <ul className="hours-list">
              {data.backups.map((row) => (
                <li className="hours-row" key={row.id}>
                  <span>{row.name || row.email}</span>
                  <span className="cell-sub">{row.email}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {thread ? (
        <div className="panel mt-3">
          <div className="spread">
            <h3 className="mt-0">
              {bi('Messages', 'संदेश')} · {thread.reference}
            </h3>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setThread(null)}>
              {bi('Close', 'बंद करें')}
            </button>
          </div>
          {messages.length === 0 ? (
            <Empty>{bi('No messages yet.', 'अभी कोई संदेश नहीं।')}</Empty>
          ) : (
            <ul className="hours-list">
              {messages.map((row) => (
                <li className="hours-row" key={row.id}>
                  <span>
                    <strong>{row.senderRole || row.sender_role || 'message'}</strong>
                    <span className="cell-sub">{row.body}</span>
                  </span>
                  <span className="cell-sub">{fmtDateTime(row.createdAt || row.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
          <form className="row" onSubmit={sendMessage}>
            <input
              className="input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={bi('Write to the customer…', 'ग्राहक को लिखें…')}
            />
            <button className="btn btn-gold btn-sm" type="submit" disabled={busy === 'message'}>
              {bi('Send', 'भेजें')}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
