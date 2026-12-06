import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import {
  myBookings,
  myNotifications,
  myPayments,
  myTickets,
  updateBooking,
  markNotificationsRead,
  bookingMessages,
  sendBookingMessage,
  createTicket,
  statusMeta,
  friendlyError,
} from '../lib/platform.js';
import { STATUS_META } from '../lib/platform.js';
import {
  useBi,
  inr,
  fmtDate,
  fmtTime,
  fmtDateTime,
  StatusChip,
  Notice,
  Loading,
  Tabs,
  Empty,
} from '../components/ui.jsx';

const PAY_TONE = {
  paid: 'status-confirmed',
  unpaid: 'status-pending',
  refunded: 'badge-soft',
  failed: 'status-cancelled',
  pending: 'status-pending',
};

export default function Account() {
  const bi = useBi();
  const { supabase, user, profile, me, reloadMe, signOut } = useApp();
  const [tab, setTab] = useState('bookings');
  const [bookings, setBookings] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [payments, setPayments] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [ticketForm, setTicketForm] = useState({ category: 'booking', subject: '', message: '' });

  const loadAll = useCallback(async () => {
    if (!supabase || !user) return;
    try {
      const [b, n, p, t] = await Promise.all([
        myBookings(supabase),
        myNotifications(supabase),
        myPayments(supabase),
        myTickets(supabase),
      ]);
      setBookings(Array.isArray(b) ? b : []);
      setNotifications(Array.isArray(n) ? n : []);
      setPayments(Array.isArray(p) ? p : []);
      setTickets(Array.isArray(t) ? t : []);
      setError('');
    } catch (err) {
      setError(friendlyError(err));
      setBookings([]);
    }
  }, [supabase, user]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCancel(booking) {
    setBusy(booking.id);
    try {
      await updateBooking(supabase, booking.id, { status: 'cancelled' });
      await loadAll();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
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

  async function submitTicket(event) {
    event.preventDefault();
    setBusy('ticket');
    try {
      await createTicket(supabase, ticketForm);
      setTicketForm({ category: 'booking', subject: '', message: '' });
      await loadAll();
      setTab('support');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  async function markRead() {
    try {
      await markNotificationsRead(supabase);
      await loadAll();
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  if (!user) {
    return (
      <div className="container section">
        <div className="auth-card">
          <h1>{bi('Sign in required', 'साइन इन आवश्यक')}</h1>
          <p className="lead">{bi('Sign in to see your bookings and receipts.', 'अपनी बुकिंग और रसीदें देखने के लिए साइन इन करें।')}</p>
          <div className="btn-row">
            <Link className="btn btn-gold" to="/login">{bi('Sign in', 'साइन इन')}</Link>
            <Link className="btn btn-outline" to="/register">{bi('Create account', 'खाता बनाएँ')}</Link>
          </div>
        </div>
      </div>
    );
  }

  const unread = notifications.filter((row) => !row.readAt && !row.read_at).length;

  return (
    <div className="container section">
      <header className="page-head">
        <p className="eyebrow">{bi('My account', 'मेरा खाता')}</p>
        <h1>{me?.fullName || profile?.full_name || user.email}</h1>
        <p className="lead">
          {user.email}
          {me?.role ? ` · ${me.role === 'owner' ? bi('Salon owner', 'सैलून मालिक') : me.role === 'super_admin' || me.role === 'admin' ? bi('Super Admin', 'सुपर एडमिन') : bi('Customer', 'ग्राहक')}` : ''}
        </p>
        <div className="btn-row">
          {me?.salonId || (me?.backupSalonIds || []).length > 0 ? (
            <Link className="btn btn-gold" to="/owner">{bi('Owner dashboard', 'मालिक डैशबोर्ड')}</Link>
          ) : (
            <Link className="btn btn-outline" to="/owner">{bi('Register my salon', 'अपना सैलून जोड़ें')}</Link>
          )}
          {me?.isSuper ? <Link className="btn btn-outline" to="/admin">{bi('Super Admin', 'सुपर एडमिन')}</Link> : null}
          <button type="button" className="btn btn-ghost" onClick={signOut}>{bi('Log out', 'लॉग आउट')}</button>
        </div>
      </header>

      {error && <Notice tone="error" onRetry={loadAll} retryLabel={bi('Retry', 'फिर कोशिश')}>{error}</Notice>}

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'bookings', en: 'Bookings', hi: 'बुकिंग', count: bookings?.length || 0 },
          { id: 'notifications', en: 'Notifications', hi: 'सूचनाएँ', count: unread },
          { id: 'receipts', en: 'Payments', hi: 'भुगतान' },
          { id: 'support', en: 'Support', hi: 'सहायता' },
        ]}
      />

      {tab === 'bookings' ? (
        bookings === null ? (
          <Loading />
        ) : bookings.length === 0 ? (
          <Empty>
            {bi('No bookings yet.', 'अभी कोई बुकिंग नहीं।')}{' '}
            <Link to="/book">{bi('Book an appointment', 'अपॉइंटमेंट बुक करें')}</Link>
          </Empty>
        ) : (
          <div className="stack">
            {bookings.map((booking) => {
              const meta = statusMeta(booking.status);
              const cancellable = ['pending', 'accepted', 'confirmed', 'reschedule_requested'].includes(
                booking.status
              );
              return (
                <article className="card" key={booking.id}>
                  <div className="spread">
                    <div>
                      <h3 className="mt-0">{booking.salonName}</h3>
                      <p className="cell-sub">
                        {booking.reference} · {fmtDate(booking.date)} · {fmtTime(booking.time)}
                      </p>
                    </div>
                    <StatusChip status={booking.status} meta={meta} />
                  </div>
                  <p className="cell-strong">{booking.serviceName}</p>
                  <div className="service-meta">
                    <span>{booking.duration} {bi('min', 'मिनट')}</span>
                    <span>{inr(booking.price)}</span>
                    <span>
                      {booking.paymentMethod === 'online'
                        ? bi('Online', 'ऑनलाइन')
                        : bi('Cash', 'नकद')}{' '}
                      · {booking.paymentStatus}
                    </span>
                  </div>
                  {booking.notes ? <p className="muted">“{booking.notes}”</p> : null}
                  {booking.ownerNote ? (
                    <p className="notice notice-warn">
                      {bi('Salon note', 'सैलून टिप्पणी')}: {booking.ownerNote}
                    </p>
                  ) : null}
                  {booking.rescheduleDate ? (
                    <p className="notice notice-warn">
                      {bi('Salon suggested', 'सैलून ने सुझाया')}: {fmtDate(booking.rescheduleDate)}{' '}
                      {booking.rescheduleTime ? fmtTime(booking.rescheduleTime) : ''}
                    </p>
                  ) : null}
                  <div className="row-actions">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => openThread(booking)}>
                      {bi('Messages', 'संदेश')}
                    </button>
                    {booking.salonWhatsapp ? (
                      <a
                        className="btn btn-wa btn-sm"
                        href={`https://wa.me/${String(booking.salonWhatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(
                          `Booking ${booking.reference} · ${booking.serviceName} · ${booking.date} ${fmtTime(booking.time)}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        WhatsApp
                      </a>
                    ) : null}
                    {cancellable ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy === booking.id}
                        onClick={() => handleCancel(booking)}
                      >
                        {bi('Cancel', 'रद्द करें')}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : null}

      {tab === 'notifications' ? (
        <div className="panel">
          <div className="spread">
            <h3 className="mt-0">{bi('Notification history', 'सूचना इतिहास')}</h3>
            {notifications.length > 0 ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={markRead}>
                {bi('Mark all read', 'सभी पढ़ी हुई')}
              </button>
            ) : null}
          </div>
          {notifications.length === 0 ? (
            <Empty>{bi('No notifications yet.', 'अभी कोई सूचना नहीं।')}</Empty>
          ) : (
            <ul className="hours-list">
              {notifications.map((row) => (
                <li className="hours-row" key={row.id}>
                  <span>
                    <strong>{row.title}</strong>
                    <span className="cell-sub">{row.body}</span>
                  </span>
                  <span className="cell-sub">
                    {row.channel || 'in_app'} · {fmtDateTime(row.createdAt || row.created_at)}
                    {row.readAt || row.read_at ? '' : ` · ${bi('new', 'नया')}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {tab === 'receipts' ? (
        <div className="panel">
          <h3 className="mt-0">{bi('Payment history', 'भुगतान इतिहास')}</h3>
          {payments.length === 0 ? (
            <Empty>{bi('No payments recorded yet.', 'अभी कोई भुगतान दर्ज नहीं।')}</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{bi('Date', 'तारीख')}</th>
                    <th>{bi('Reference', 'संदर्भ')}</th>
                    <th>{bi('Method', 'माध्यम')}</th>
                    <th>{bi('Amount', 'राशि')}</th>
                    <th>{bi('Status', 'स्थिति')}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((row) => (
                    <tr key={row.id}>
                      <td>{fmtDateTime(row.createdAt || row.created_at)}</td>
                      <td className="cell-strong">{row.reference || row.bookingReference || '—'}</td>
                      <td>{row.method || row.provider || 'cash'}</td>
                      <td>{inr(row.amount)}</td>
                      <td>
                        <span className={`status-chip ${PAY_TONE[row.status] || 'badge-soft'}`}>
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'support' ? (
        <div className="info-grid">
          <form className="panel" onSubmit={submitTicket}>
            <h3 className="mt-0">{bi('Raise a support request', 'सहायता अनुरोध भेजें')}</h3>
            <label className="field">
              <span className="label">{bi('Category', 'श्रेणी')}</span>
              <select
                className="select"
                value={ticketForm.category}
                onChange={(event) => setTicketForm({ ...ticketForm, category: event.target.value })}
              >
                <option value="booking">{bi('Booking problem', 'बुकिंग समस्या')}</option>
                <option value="payment">{bi('Payment problem', 'भुगतान समस्या')}</option>
                <option value="login">{bi('Login problem', 'लॉगिन समस्या')}</option>
                <option value="other">{bi('Other', 'अन्य')}</option>
              </select>
            </label>
            <label className="field">
              <span className="label">{bi('Subject', 'विषय')}</span>
              <input
                className="input"
                required
                value={ticketForm.subject}
                onChange={(event) => setTicketForm({ ...ticketForm, subject: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">{bi('Describe the issue', 'समस्या लिखें')}</span>
              <textarea
                className="textarea"
                rows={4}
                required
                value={ticketForm.message}
                onChange={(event) => setTicketForm({ ...ticketForm, message: event.target.value })}
              />
            </label>
            <button className="btn btn-gold" type="submit" disabled={busy === 'ticket'}>
              {bi('Send request', 'अनुरोध भेजें')}
            </button>
          </form>

          <div className="panel">
            <h3 className="mt-0">{bi('My requests', 'मेरे अनुरोध')}</h3>
            {tickets.length === 0 ? (
              <Empty>{bi('No support requests yet.', 'अभी कोई अनुरोध नहीं।')}</Empty>
            ) : (
              <ul className="hours-list">
                {tickets.map((row) => (
                  <li className="hours-row" key={row.id}>
                    <span>
                      <strong>{row.subject}</strong>
                      <span className="cell-sub">{row.message}</span>
                    </span>
                    <span className="status-chip badge-soft">{row.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
              placeholder={bi('Write a message…', 'संदेश लिखें…')}
            />
            <button className="btn btn-gold btn-sm" type="submit" disabled={busy === 'message'}>
              {bi('Send', 'भेजें')}
            </button>
          </form>
          <p className="help">
            {bi(
              'Messages are stored in your account and shown to the salon. They are not sent to WhatsApp automatically.',
              'संदेश आपके खाते में सुरक्षित रहते हैं और सैलून को दिखते हैं। ये स्वतः WhatsApp पर नहीं जाते।'
            )}
          </p>
        </div>
      ) : null}

      <p className="help">
        {bi('Status list', 'स्थितियाँ')}:{' '}
        {Object.values(STATUS_META)
          .slice(0, 8)
          .map((meta) => bi(meta.en, meta.hi))
          .join(' · ')}
      </p>
    </div>
  );
}
