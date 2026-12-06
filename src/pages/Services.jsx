import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import { formatINR, serviceName, serviceDescription } from '../lib/salon.js';

export default function Services() {
  const { t, lang } = useI18n();
  // Live price list from public.services, merged with the salon's published
  // catalogue by AppContext. Prices shown here are the database prices.
  const { services } = useApp();
  const source = services.some((service) => service.inDb) ? 'database' : 'fallback';

  return (
    <div className="container section">
      <div className="section-head">
        <span className="eyebrow">{t('services.eyebrow')}</span>
        <h1>{t('services.title')}</h1>
        <p className="lead">{t('services.lead')}</p>
      </div>

      <div className="services-grid">
        {services.filter((service) => service.published !== false).map((service) => (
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

      {source !== 'database' && (
        <div className="btn-row mt-2">
          <Link className="btn btn-outline" to="/setup/database">
            {t('db.title')}
          </Link>
        </div>
      )}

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
