import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import { listSalons, friendlyError } from '../lib/platform.js';
import { useBi, inr, Loading, Notice, Empty } from '../components/ui.jsx';

export default function Salons() {
  const bi = useBi();
  const { supabase, configured } = useApp();
  const [salons, setSalons] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    (async () => {
      try {
        const rows = await listSalons(supabase);
        if (alive) setSalons(Array.isArray(rows) ? rows : []);
      } catch (err) {
        if (alive) setError(friendlyError(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, [supabase]);

  return (
    <div className="container section">
      <header className="page-head">
        <p className="eyebrow">{bi('Book anywhere', 'कहीं भी बुक करें')}</p>
        <h1>{bi('Choose your salon', 'अपना सैलून चुनें')}</h1>
        <p className="lead">
          {bi(
            'Browse verified men’s salons, compare services and book multiple services in one appointment.',
            'सत्यापित पुरुष सैलून देखें, सेवाओं की तुलना करें और एक ही अपॉइंटमेंट में कई सेवाएँ बुक करें।'
          )}
        </p>
      </header>

      {!configured && (
        <Notice tone="warn">
          {bi('Database not configured yet.', 'डेटाबेस अभी कॉन्फ़िगर नहीं है।')}{' '}
          <Link to="/setup">{bi('Open setup', 'सेटअप खोलें')}</Link>
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}

      {salons === null && !error ? (
        <Loading />
      ) : salons && salons.length === 0 ? (
        <Empty>
          {bi('No salons are listed yet.', 'अभी कोई सैलून सूचीबद्ध नहीं है।')}{' '}
          <Link to="/owner">{bi('Register your salon', 'अपना सैलून रजिस्टर करें')}</Link>
        </Empty>
      ) : (
        <div className="services-grid">
          {(salons || []).map((salon) => (
            <article className="service-card" key={salon.id}>
              <div className="service-card-head">
                <h3 className="service-name">{salon.name}</h3>
                {salon.rating ? <span className="badge-gold">★ {salon.rating}</span> : null}
              </div>
              <p className="service-desc">
                {[salon.city, salon.address].filter(Boolean).join(' · ') ||
                  bi('Address not added yet', 'पता अभी नहीं जोड़ा गया')}
              </p>
              <div className="service-meta">
                <span>{salon.openTime}–{salon.closeTime}</span>
                <span>
                  {salon.serviceCount}{' '}
                  {bi('services', 'सेवाएँ')}
                </span>
              </div>
              <div className="spread">
                <span className="service-price">
                  {bi('from', 'शुरू')} {inr(salon.minPrice)}
                </span>
                <Link className="btn btn-gold btn-sm" to={`/salons/${salon.id}`}>
                  {bi('View & book', 'देखें और बुक करें')}
                </Link>
              </div>
              {salon.onlinePayments ? (
                <span className="badge-soft">{bi('Online payment available', 'ऑनलाइन भुगतान उपलब्ध')}</span>
              ) : (
                <span className="badge-soft">{bi('Pay at salon', 'सैलून में भुगतान')}</span>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
