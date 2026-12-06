import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import {
  FALLBACK_SERVICES,
  formatINR,
  serviceName,
  serviceDescription,
} from '../lib/salon.js';

export default function Services() {
  const { t, lang } = useI18n();
  const { supabase, configured } = useApp();
  const [services, setServices] = useState(FALLBACK_SERVICES);
  const [source, setSource] = useState(configured ? 'loading' : 'fallback');

  // Read the live price list from Supabase when it is connected.
  useEffect(() => {
    if (!supabase) {
      setServices(FALLBACK_SERVICES);
      setSource('fallback');
      return;
    }
    let active = true;
    supabase
      .from('services')
      .select('id, slug, name_en, name_hi, description_en, description_hi, price_inr, duration_minutes, sort_order, active')
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data || data.length === 0) {
          setServices(FALLBACK_SERVICES);
          setSource('fallback');
          return;
        }
        setServices(data);
        setSource('database');
      });
    return () => {
      active = false;
    };
  }, [supabase]);

  return (
    <div className="container section">
      <div className="section-head">
        <span className="eyebrow">{t('services.eyebrow')}</span>
        <h1>{t('services.title')}</h1>
        <p className="lead">{t('services.lead')}</p>
      </div>

      <div className="services-grid">
        {services.map((service) => (
          <article className="service-card" key={service.slug}>
            <div className="service-card-head">
              <h2 className="service-name">{serviceName(service, lang)}</h2>
              <span className="service-price">{formatINR(service.price_inr)}</span>
            </div>
            <p className="service-desc">{serviceDescription(service, lang)}</p>
            <div className="service-meta">
              <span>
                {service.duration_minutes} {t('common.min')}
              </span>
              <Link className="service-link" to={`/book?service=${service.slug}`}>
                {t('services.book')} →
              </Link>
            </div>
          </article>
        ))}
      </div>

      <div className={`notice mt-3 ${source === 'database' ? 'notice-ok' : 'notice-warn'}`}>
        {source === 'database' ? t('config.statusReady') : t('services.note')}
      </div>

      <div className="btn-row mt-3">
        <Link className="btn btn-gold" to="/book">
          {t('home.ctaPrimary')}
        </Link>
        <Link className="btn btn-outline" to="/register">
          {t('nav.register')}
        </Link>
      </div>
    </div>
  );
}
