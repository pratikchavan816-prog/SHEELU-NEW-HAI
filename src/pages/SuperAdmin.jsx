import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import {
  adminAudit,
  adminBookings,
  adminOverview,
  adminPayments,
  adminSalons,
  adminSetRole,
  adminSetSalonActive,
  adminSetStatus,
  adminUsers,
  adminAssignBackup,
  adminRemoveBackup,
  claimSuperAdmin,
  listErrors,
  listTickets,
  resolveError,
  updateTicket,
  statusMeta,
  friendlyError,
} from '../lib/platform.js';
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
  Stat,
  Empty,
} from '../components/ui.jsx';

const ROLES = ['customer', 'owner', 'super_admin'];
const TICKET_STATUSES = ['open', 'investigating', 'resolved', 'closed'];
const ERROR_STATUSES = ['open', 'investigating', 'resolved', 'closed'];

export default function SuperAdmin() {
  const bi = useBi();
  const { supabase, user, me, reloadMe, configured } = useApp();
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [salons, setSalons] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [payments, setPayments] = useState([]);
  const [errors, setErrors] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [audit, setAudit] = useState([]);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState('');
  const [backupForm, setBackupForm] = useState({ salonId: '', email: '' });
  const [claiming, setClaiming] = useState(false);

  const isSuper = Boolean(me?.isSuper || me?.role === 'super_admin');

  const load = useCallback(async () => {
    if (!supabase || !isSuper) return;
    try {
      const [summary, userRows, salonRows, bookingRows, paymentRows, errorRows, ticketRows, auditRows] =
        await Promise.all([
          adminOverview(supabase),
          adminUsers(supabase),
          adminSalons(supabase),
          adminBookings(supabase, 200),
          adminPayments(supabase),
          listErrors(supabase),
          listTickets(supabase),
          adminAudit(supabase, 100),
        ]);
      setOverview(summary || {});
      setUsers(Array.isArray(userRows) ? userRows : []);
      setSalons(Array.isArray(salonRows) ? salonRows : []);
      setBookings(Array.isArray(bookingRows) ? bookingRows : []);
      setPayments(Array.isArray(paymentRows) ? paymentRows : []);
      setErrors(Array.isArray(errorRows) ? errorRows : []);
      setTickets(Array.isArray(ticketRows) ? ticketRows : []);
      setAudit(Array.isArray(auditRows) ? auditRows : []);
      setError('');
    } catch (err) {
      setError(friendlyError(err));
    }
  }, [supabase, isSuper]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(key, action, message) {
    setBusy(key);
    setError('');
    setInfo('');
    try {
      await action();
      if (message) setInfo(message);
      await load();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  async function handleClaim() {
    setClaiming(true);
    setError('');
    setInfo('');
    try {
      await claimSuperAdmin(supabase);
      await reloadMe?.();
      await load();
      setInfo(bi('Super Admin access activated for this account.', 'इस खाते के लिए सुपर एडमिन एक्सेस सक्रिय हो गया।'));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setClaiming(false);
    }
  }

  const openErrors = useMemo(() => errors.filter((row) => row.status === 'open').length, [errors]);
  const openTickets = useMemo(() => tickets.filter((row) => row.status === 'open').length, [tickets]);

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
          <h1>{bi('Super Admin sign in', 'सुपर एडमिन साइन इन')}</h1>
          <p className="lead">{bi('Sign in with the platform owner account.', 'प्लेटफ़ॉर्म मालिक खाते से साइन इन करें।')}</p>
          <Link className="btn btn-gold" to="/login">{bi('Sign in', 'साइन इन')}</Link>
        </div>
      </div>
    );
  }

  if (!isSuper) {
    return (
      <div className="container section">
        <div className="auth-card">
          <h1>{bi('Super Admin access required', 'सुपर एडमिन एक्सेस आवश्यक')}</h1>
          <p className="lead">
            {bi(
              'This account is not a Super Admin. The first account may claim platform ownership once; after that, only an existing Super Admin can grant access.',
              'यह खाता सुपर एडमिन नहीं है। पहला खाता एक बार प्लेटफ़ॉर्म स्वामित्व ले सकता है; उसके बाद केवल मौजूदा सुपर एडमिन एक्सेस दे सकता है।'
            )}
          </p>
          {error && <Notice tone="error">{error}</Notice>}
          {info && <Notice tone="ok">{info}</Notice>}
          <div className="btn-row">
            <button className="btn btn-gold" type="button" disabled={claiming} onClick={handleClaim}>
              {bi('Claim platform ownership', 'प्लेटफ़ॉर्म स्वामित्व लें')}
            </button>
            <Link className="btn btn-outline" to="/account">{bi('My account', 'मेरा खाता')}</Link>
          </div>
          <p className="help">
            {bi(
              'Claiming only works while no Super Admin exists in the database.',
              'यह केवल तब काम करता है जब डेटाबेस में कोई सुपर एडमिन न हो।'
            )}
          </p>
        </div>
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="container section">
        {error ? <Notice tone="error" onRetry={load} retryLabel={bi('Retry', 'फिर कोशिश')}>{error}</Notice> : <Loading />}
      </div>
    );
  }

  return (
    <div className="container section">
      <header className="page-head">
        <p className="eyebrow">{bi('Super Admin', 'सुपर एडमिन')}</p>
        <h1>{bi('Platform control center', 'प्लेटफ़ॉर्म नियंत्रण केंद्र')}</h1>
        <p className="lead">
          {bi('Every salon, booking, payment and support issue in one place.', 'हर सैलून, बुकिंग, भुगतान और समस्या एक जगह।')}
        </p>
      </header>

      {error && <Notice tone="error" onRetry={load} retryLabel={bi('Retry', 'फिर कोशिश')}>{error}</Notice>}
      {info && <Notice tone="ok">{info}</Notice>}

      <div className="admin-stats">
        <Stat label={bi('Customers', 'ग्राहक')} value={overview.customers ?? 0} />
        <Stat label={bi('Salon owners', 'सैलून मालिक')} value={overview.owners ?? 0} />
        <Stat label={bi('Salons', 'सैलून')} value={overview.salons ?? 0} />
        <Stat label={bi('Bookings', 'बुकिंग')} value={overview.bookings ?? 0} />
        <Stat label={bi('Pending', 'लंबित')} value={overview.pending ?? 0} />
        <Stat label={bi('Revenue (paid)', 'आय (भुगतान)')} value={inr(overview.revenueTotal || 0)} />
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', en: 'Overview', hi: 'सारांश' },
          { id: 'users', en: 'Users', hi: 'उपयोगकर्ता', count: users.length },
          { id: 'salons', en: 'Salons', hi: 'सैलून', count: salons.length },
          { id: 'bookings', en: 'Bookings', hi: 'बुकिंग', count: bookings.length },
          { id: 'payments', en: 'Payments', hi: 'भुगतान' },
          { id: 'issues', en: 'Errors & support', hi: 'त्रुटियाँ और सहायता', count: openErrors + openTickets },
          { id: 'audit', en: 'Audit log', hi: 'ऑडिट लॉग' },
        ]}
      />

      {tab === 'overview' ? (
        <div className="info-grid">
          <div className="panel">
            <h3 className="mt-0">{bi('Today', 'आज')}</h3>
            <ul className="hours-list">
              <li className="hours-row">
                <span>{bi('Bookings today', 'आज की बुकिंग')}</span>
                <strong>{overview.bookingsToday ?? 0}</strong>
              </li>
              <li className="hours-row">
                <span>{bi('Completed', 'पूर्ण')}</span>
                <strong>{overview.completed ?? 0}</strong>
              </li>
              <li className="hours-row">
                <span>{bi('Cancelled', 'रद्द')}</span>
                <strong>{overview.cancelled ?? 0}</strong>
              </li>
              <li className="hours-row">
                <span>{bi('Suspended accounts', 'निलंबित खाते')}</span>
                <strong>{overview.suspended ?? 0}</strong>
              </li>
              <li className="hours-row">
                <span>{bi('Open errors', 'खुली त्रुटियाँ')}</span>
                <strong>{openErrors}</strong>
              </li>
              <li className="hours-row">
                <span>{bi('Open support tickets', 'खुली सहायता शिकायतें')}</span>
                <strong>{openTickets}</strong>
              </li>
            </ul>
          </div>
          <div className="panel">
            <h3 className="mt-0">{bi('Notifications & integrations', 'सूचनाएँ और इंटीग्रेशन')}</h3>
            <p className="help">
              {bi(
                'In-app notifications are stored in the database for both customers and owners. Automatic WhatsApp sending and online payments only run after the provider credentials are saved in Settings.',
                'इन-ऐप सूचनाएँ ग्राहक और मालिक दोनों के लिए डेटाबेस में सहेजी जाती हैं। स्वचालित WhatsApp और ऑनलाइन भुगतान Settings में कुंजियाँ सहेजने के बाद ही चलते हैं।'
              )}
            </p>
            <div className="btn-row">
              <Link className="btn btn-outline btn-sm" to="/install">{bi('QR & install page', 'QR और इंस्टॉल पेज')}</Link>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'users' ? (
        <div className="panel">
          <h3 className="mt-0">{bi('Accounts', 'खाते')}</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{bi('Account', 'खाता')}</th>
                  <th>{bi('Role', 'भूमिका')}</th>
                  <th>{bi('Status', 'स्थिति')}</th>
                  <th>{bi('Joined', 'जुड़े')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="cell-strong">{row.name || row.fullName || row.email}</div>
                      <div className="cell-sub">{row.email}</div>
                    </td>
                    <td>
                      <select
                        className="input"
                        value={row.role}
                        disabled={busy === `role-${row.id}`}
                        onChange={(event) =>
                          run(
                            `role-${row.id}`,
                            () => adminSetRole(supabase, row.id, event.target.value),
                            bi('Role updated.', 'भूमिका अपडेट हुई।')
                          )
                        }
                      >
                        {ROLES.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{row.status}</td>
                    <td>{fmtDate(row.createdAt || row.created_at)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={busy === `status-${row.id}`}
                        onClick={() =>
                          run(
                            `status-${row.id}`,
                            () =>
                              adminSetStatus(supabase, row.id, row.status === 'suspended' ? 'active' : 'suspended'),
                            bi('Account status updated.', 'खाता स्थिति अपडेट हुई।')
                          )
                        }
                      >
                        {row.status === 'suspended' ? bi('Reactivate', 'पुनः सक्रिय') : bi('Suspend', 'निलंबित')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'salons' ? (
        <div className="panel">
          <h3 className="mt-0">{bi('Salons', 'सैलून')}</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{bi('Salon', 'सैलून')}</th>
                  <th>{bi('Owner', 'मालिक')}</th>
                  <th>{bi('Status', 'स्थिति')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {salons.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="cell-strong">{row.name}</div>
                      <div className="cell-sub">{row.city || '—'}</div>
                    </td>
                    <td>{row.ownerName || row.ownerEmail || '—'}</td>
                    <td>{row.active === false ? bi('Disabled', 'बंद') : bi('Active', 'सक्रिय')}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={busy === `salon-${row.id}`}
                          onClick={() =>
                            run(
                              `salon-${row.id}`,
                              () => adminSetSalonActive(supabase, row.id, row.active === false),
                              bi('Salon updated.', 'सैलून अपडेट हुआ।')
                            )
                          }
                        >
                          {row.active === false ? bi('Enable', 'चालू') : bi('Disable', 'बंद')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setBackupForm({ salonId: row.id, email: '' })}
                        >
                          {bi('Assign backup', 'बैकअप नियुक्त')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {backupForm.salonId ? (
            <form
              className="row mt-2"
              onSubmit={(event) => {
                event.preventDefault();
                run(
                  'backup',
                  () => adminAssignBackup(supabase, backupForm.salonId, backupForm.email),
                  bi('Backup owner assigned and notified.', 'बैकअप मालिक नियुक्त और सूचित हुआ।')
                );
                setBackupForm({ salonId: '', email: '' });
              }}
            >
              <input
                className="input"
                type="email"
                required
                placeholder={bi('Backup owner email (existing account)', 'बैकअप मालिक ईमेल (मौजूदा खाता)')}
                value={backupForm.email}
                onChange={(event) => setBackupForm({ ...backupForm, email: event.target.value })}
              />
              <button className="btn btn-gold btn-sm" type="submit" disabled={busy === 'backup'}>
                {bi('Assign', 'नियुक्त करें')}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setBackupForm({ salonId: '', email: '' })}
              >
                {bi('Cancel', 'रद्द')}
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      {tab === 'bookings' ? (
        <div className="panel">
          <h3 className="mt-0">{bi('All bookings', 'सभी बुकिंग')}</h3>
          {bookings.length === 0 ? (
            <Empty>{bi('No bookings yet.', 'अभी कोई बुकिंग नहीं।')}</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{bi('Ref', 'संदर्भ')}</th>
                    <th>{bi('Customer', 'ग्राहक')}</th>
                    <th>{bi('Salon', 'सैलून')}</th>
                    <th>{bi('Service', 'सेवा')}</th>
                    <th>{bi('When', 'कब')}</th>
                    <th>{bi('Amount', 'राशि')}</th>
                    <th>{bi('Status', 'स्थिति')}</th>
                  </tr>
                </thead>
                <tbody>
                  {bookings.map((row) => (
                    <tr key={row.id}>
                      <td className="cell-sub">{row.reference}</td>
                      <td>{row.customerName}</td>
                      <td>{row.salonName}</td>
                      <td>{row.serviceName}</td>
                      <td>
                        {fmtDate(row.date)} {fmtTime(row.time)}
                      </td>
                      <td>{inr(row.price)}</td>
                      <td>
                        <StatusChip status={row.status} meta={statusMeta(row.status)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'payments' ? (
        <div className="panel">
          <h3 className="mt-0">{bi('Transactions', 'लेनदेन')}</h3>
          {payments.length === 0 ? (
            <Empty>{bi('No payments recorded yet.', 'अभी कोई भुगतान दर्ज नहीं।')}</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{bi('Date', 'तारीख')}</th>
                    <th>{bi('Salon', 'सैलून')}</th>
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
                      <td>{row.salonName || '—'}</td>
                      <td>{row.customerName || '—'}</td>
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

      {tab === 'issues' ? (
        <div className="stack">
          <div className="panel">
            <h3 className="mt-0">{bi('Error monitor', 'त्रुटि निगरानी')}</h3>
            {errors.length === 0 ? (
              <Empty>{bi('No errors logged.', 'कोई त्रुटि दर्ज नहीं।')}</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{bi('When', 'कब')}</th>
                      <th>{bi('Category', 'श्रेणी')}</th>
                      <th>{bi('Message', 'संदेश')}</th>
                      <th>{bi('Status', 'स्थिति')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {errors.map((row) => (
                      <tr key={row.id}>
                        <td>{fmtDateTime(row.createdAt || row.created_at)}</td>
                        <td>{row.category}</td>
                        <td className="cell-sub">{row.message}</td>
                        <td>{row.status}</td>
                        <td>
                          <select
                            className="input"
                            value={row.status}
                            disabled={busy === `err-${row.id}`}
                            onChange={(event) =>
                              run(
                                `err-${row.id}`,
                                () => resolveError(supabase, row.id, event.target.value, null),
                                bi('Issue updated.', 'समस्या अपडेट हुई।')
                              )
                            }
                          >
                            {ERROR_STATUSES.map((status) => (
                              <option key={status} value={status}>
                                {status}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="panel">
            <h3 className="mt-0">{bi('Support tickets', 'सहायता शिकायतें')}</h3>
            {tickets.length === 0 ? (
              <Empty>{bi('No support tickets.', 'कोई शिकायत नहीं।')}</Empty>
            ) : (
              <div className="stack">
                {tickets.map((row) => (
                  <article className="card" key={row.id}>
                    <div className="spread">
                      <div>
                        <h4 className="mt-0">{row.subject}</h4>
                        <p className="cell-sub">
                          {row.category} · {row.createdBy || row.email || '—'} ·{' '}
                          {fmtDateTime(row.createdAt || row.created_at)}
                        </p>
                      </div>
                      <span className="badge-soft">{row.status}</span>
                    </div>
                    <p>{row.message}</p>
                    <div className="row">
                      <select
                        className="input"
                        value={row.status}
                        disabled={busy === `ticket-${row.id}`}
                        onChange={(event) =>
                          run(
                            `ticket-${row.id}`,
                            () => updateTicket(supabase, row.id, { status: event.target.value }),
                            bi('Ticket updated.', 'शिकायत अपडेट हुई।')
                          )
                        }
                      >
                        {TICKET_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                      {row.bookingId ? (
                        <Link className="btn btn-outline btn-sm" to="/admin">
                          {bi('Booking', 'बुकिंग')}: {row.bookingId.slice(0, 8)}
                        </Link>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'audit' ? (
        <div className="panel">
          <h3 className="mt-0">{bi('Administrative audit log', 'प्रशासनिक ऑडिट लॉग')}</h3>
          {audit.length === 0 ? (
            <Empty>{bi('No actions recorded yet.', 'अभी कोई कार्रवाई दर्ज नहीं।')}</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{bi('When', 'कब')}</th>
                    <th>{bi('Actor', 'कर्ता')}</th>
                    <th>{bi('Action', 'कार्रवाई')}</th>
                    <th>{bi('Target', 'लक्ष्य')}</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((row) => (
                    <tr key={row.id}>
                      <td>{fmtDateTime(row.createdAt || row.created_at)}</td>
                      <td>{row.actorEmail || row.actor || '—'}</td>
                      <td>{row.action}</td>
                      <td className="cell-sub">{row.targetId || row.target || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
