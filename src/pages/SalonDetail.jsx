import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import { salonDetail, friendlyError } from '../lib/platform.js';
import { useBi, inr, fmtTime, Loading, Notice, Empty } from '../components/ui.jsx';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export default function SalonDetail() {
  const bi = useBi();
  const { id } = useParams();
  const { supabase } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase || !id) return;
    let alive = true;
    (async () => {
      try {
        const detail = await salonDetail(supabase, id);
        if (alive) setData(detail);
      } catch (err) {
        if (alive) setError(friendlyError(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, [supabase, id]);

  if (error) {
    return (
      <div className="container section">
        <Notice tone="error">{error}</Notice>
        <Link className="btn btn-outline" to="/salons">
          {bi('Back to salons', 'सैलून सूची')}
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container section">
        <Loading />
      </div>
    );
  }

  const salon = data.salon || {};
  const services = data.services || [];
  const hours = data.hours || [];
  const holidays = data.holidays || [];

  return (
    <div className="container section">
      <header className="page-head">
        <p className="eyebrow">{bi('Salon', 'सैलून')}</p>
        <h1>{salon.name}</h1>
        <p className="lead">
          {[salon.city, salon.address].filter(Boolean).join(' · ') ||
            bi('Address not added yet', 'पता अभी नहीं जोड़ा गया')}
        </p>
        <div className="hero-chips">
          <span className="chip">🕒 {salon.openTime}–{salon.closeTime}</span>
          <span className="chip">
            {salon.onlinePayments
              ? bi('Online payment available', 'ऑनलाइन भुगतान उपलब्ध')
              : bi('Pay at salon', 'सैलून में भुगतान')}
          </span>
          {salon.phone ? <a className="chip" href={`tel:${salon.phone}`}>📞 {salon.phone}</a> : null}
        </div>
        <div className="btn-row">
          <Link className="btn btn-gold" to={`/book?salon=${salon.id}`}>
            {bi('Book appointment', 'अपॉइंटमेंट बुक करें')}
          </Link>
          {salon.whatsapp ? (
            <a
              className="btn btn-outline"
              href={`https://wa.me/${String(salon.whatsapp).replace(/\D/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp
            </a>
          ) : null}
        </div>
      </header>

      {salon.about ? <p className="lead">{salon.about}</p> : null}

      <section className="section section--tight">
        <div className="section-head">
          <h2>{bi('Services & prices', 'सेवाएँ और दाम')}</h2>
        </div>
        {services.length === 0 ? (
          <Empty>{bi('This salon has not published services yet.', 'इस सैलून ने अभी सेवाएँ नहीं जोड़ी हैं।')}</Empty>
        ) : (
          <div className="services-grid">
            {services.map((service) => (
              <article className="service-card" key={service.id}>
                <div className="service-card-head">
                  <h3 className="service-name">
                    {bi(service.name, service.nameHi || service.name)}
                  </h3>
                  <span className="service-price">{inr(service.price)}</span>
                </div>
                {service.description ? <p className="service-desc">{service.description}</p> : null}
                <div className="service-meta">
                  <span>⏱ {service.duration} {bi('min', 'मिनट')}</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="section section--tight">
        <div className="info-grid">
          <div className="panel">
            <h3>{bi('Opening hours', 'खुलने का समय')}</h3>
            <ul className="hours-list">
              {hours.length === 0 ? (
                <li className="hours-row">
                  <span>{bi('Every day', 'रोज़')}</span>
                  <span>{salon.openTime}–{salon.closeTime}</span>
                </li>
              ) : (
                hours.map((row) => (
                  <li className="hours-row" key={row.weekday}>
                    <span>{bi(WEEKDAYS[row.weekday] || '', WEEKDAYS[row.weekday] || '')}</span>
                    <span>
                      {row.closed
                        ? bi('Closed', 'बंद')
                        : `${fmtTime(row.openTime || row.open_time || salon.openTime)} – ${fmtTime(
                            row.closeTime || row.close_time || salon.closeTime
                          )}`}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="panel">
            <h3>{bi('Holidays', 'अवकाश')}</h3>
            {holidays.length === 0 ? (
              <p className="muted">{bi('No holidays scheduled.', 'कोई अवकाश निर्धारित नहीं है।')}</p>
            ) : (
              <ul className="hours-list">
                {holidays.map((row) => (
                  <li className="hours-row" key={row.date || row.id}>
                    <span>{row.date}</span>
                    <span>{row.reason || bi('Holiday', 'अवकाश')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
