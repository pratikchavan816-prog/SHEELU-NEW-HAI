import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import {
  SALON,
  FALLBACK_SERVICES,
  formatINR,
  serviceName,
  serviceDescription,
  whatsappLink,
} from '../lib/salon.js';
import {
  ScissorsIcon,
  RazorIcon,
  SparkleIcon,
  ShieldIcon,
  ClockIcon,
  PhoneIcon,
  MapPinIcon,
  WhatsAppIcon,
} from '../components/Icons.jsx';

export default function Home() {
  const { t, lang } = useI18n();
  const { config, salonWhatsApp } = useApp();

  const waHref = whatsappLink(salonWhatsApp, t('wa.customerHeading'));

  return (
    <>
      <section className="hero">
        <div className="hero-glow a" aria-hidden="true" />
        <div className="hero-glow b" aria-hidden="true" />
        <div className="container hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">{t('home.eyebrow')}</span>
            <h1 className="hero-title">
              {t('home.titleA')}
              <em>{t('home.titleB')}</em>
            </h1>
            <p className="lead">{t('home.lead')}</p>

            <div className="hero-cta">
              <Link className="btn btn-gold" to="/book">
                <ScissorsIcon style={{ width: 18, height: 18 }} />
                {t('home.ctaPrimary')}
              </Link>
              <Link className="btn btn-outline" to="/services">
                {t('home.ctaSecondary')}
              </Link>
              {waHref && (
                <a className="btn btn-wa" href={waHref} target="_blank" rel="noopener noreferrer">
                  <WhatsAppIcon style={{ width: 18, height: 18 }} />
                  {t('common.whatsapp')}
                </a>
              )}
            </div>

            <div className="hero-chips">
              <span className="chip">{t('home.chip1')}</span>
              <span className="chip">{t('home.chip2')}</span>
              <span className="chip">{t('home.chip3')}</span>
            </div>

            <div className="hero-stats">
              <div className="hero-stat">
                <div className="value">{t('home.stat1v')}</div>
                <div className="label">{t('home.stat1')}</div>
              </div>
              <div className="hero-stat">
                <div className="value">{t('home.stat2v')}</div>
                <div className="label">{t('home.stat2')}</div>
              </div>
              <div className="hero-stat">
                <div className="value">{t('home.stat3v')}</div>
                <div className="label">{t('home.stat3')}</div>
              </div>
            </div>
          </div>

          <div className="hero-visual">
            <div className="visual-card">
              <div className="visual-top">
                <span>{t('brand.short')}</span>
                <span>{t('nav.book')}</span>
              </div>
              <div className="visual-pole" aria-hidden="true" />
              <div className="visual-center">
                <div className="visual-ring">
                  <ScissorsIcon />
                </div>
              </div>
              <div className="visual-bottom">
                <div>
                  <div className="price-line">{formatINR(60)}</div>
                  <div className="price-caption">{t('services.title')}</div>
                </div>
                <span className="visual-badge">{t('home.chip2')}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <span className="eyebrow">{t('home.services.eyebrow')}</span>
            <h2>{t('home.services.title')}</h2>
            <p className="lead">{t('home.services.lead')}</p>
          </div>

          <div className="services-grid">
            {FALLBACK_SERVICES.map((service) => (
              <article className="service-card" key={service.slug}>
                <div className="service-card-head">
                  <h3 className="service-name">{serviceName(service, lang)}</h3>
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

          <div className="btn-row mt-3">
            <Link className="btn btn-outline" to="/services">
              {t('common.viewAll')}
            </Link>
            <Link className="btn btn-gold" to="/book">
              {t('home.ctaPrimary')}
            </Link>
          </div>
        </div>
      </section>

      <hr className="hairline" />

      <section className="section">
        <div className="container">
          <div className="section-head center">
            <span className="eyebrow">{t('home.why.eyebrow')}</span>
            <h2>{t('home.why.title')}</h2>
            <p className="lead">{t('home.why.lead')}</p>
          </div>

          <div className="why-grid">
            <article className="why-card">
              <div className="why-icon">
                <RazorIcon />
              </div>
              <h3>{t('home.why.f1t')}</h3>
              <p>{t('home.why.f1d')}</p>
            </article>
            <article className="why-card">
              <div className="why-icon">
                <SparkleIcon />
              </div>
              <h3>{t('home.why.f2t')}</h3>
              <p>{t('home.why.f2d')}</p>
            </article>
            <article className="why-card">
              <div className="why-icon">
                <ShieldIcon />
              </div>
              <h3>{t('home.why.f3t')}</h3>
              <p>{t('home.why.f3d')}</p>
            </article>
          </div>
        </div>
      </section>

      <section className="section section--tight">
        <div className="container">
          <div className="info-grid">
            <div className="card">
              <span className="eyebrow">{t('home.hours.title')}</span>
              <div className="hours-list">
                {SALON.hours.map((row) => (
                  <div className="hours-row" key={row.day}>
                    <span className="day">{t(`day.${row.day}`)}</span>
                    <span className="time">
                      {row.open} – {row.close}
                    </span>
                  </div>
                ))}
              </div>
              <p className="help mt-2">{t('home.hours.note')}</p>
            </div>

            <div className="card">
              <span className="eyebrow">{t('home.contact.title')}</span>
              <div className="contact-list">
                {config?.salonPhone && (
                  <div className="contact-item">
                    <PhoneIcon />
                    <div>
                      <span className="label">Phone</span>
                      <a href={`tel:${config.salonPhone.replace(/\s/g, '')}`}>{config.salonPhone}</a>
                    </div>
                  </div>
                )}
                {salonWhatsApp && (
                  <div className="contact-item">
                    <WhatsAppIcon style={{ width: 18, height: 18, fill: 'var(--gold)' }} />
                    <div>
                      <span className="label">WhatsApp</span>
                      {waHref ? (
                        <a href={waHref} target="_blank" rel="noopener noreferrer">
                          +{salonWhatsApp}
                        </a>
                      ) : (
                        `+${salonWhatsApp}`
                      )}
                    </div>
                  </div>
                )}
                {config?.salonAddress ? (
                  <div className="contact-item">
                    <MapPinIcon />
                    <div>
                      <span className="label">Address</span>
                      {config.salonMapUrl ? (
                        <a href={config.salonMapUrl} target="_blank" rel="noopener noreferrer">
                          {config.salonAddress}
                        </a>
                      ) : (
                        config.salonAddress
                      )}
                    </div>
                  </div>
                ) : null}
                <div className="contact-item">
                  <ClockIcon />
                  <div>
                    <span className="label">{t('footer.hours')}</span>
                    {SALON.hours[0].open} – {SALON.hours[5].close}
                  </div>
                </div>
              </div>
              {!config?.salonPhone && !config?.salonAddress && !salonWhatsApp && (
                <p className="notice notice-warn mt-2">{t('config.lead')}</p>
              )}
              <div className="btn-row mt-2">
                <Link className="btn btn-gold btn-sm" to="/book">
                  {t('home.ctaPrimary')}
                </Link>
                <Link className="btn btn-ghost btn-sm" to="/setup">
                  {t('config.bannerCta')}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section section--tight">
        <div className="container">
          <div className="cta-band">
            <div>
              <h2>{t('home.cta.title')}</h2>
              <p>{t('home.cta.lead')}</p>
            </div>
            <div className="btn-row">
              <Link className="btn btn-gold" to="/book">
                {t('home.cta.btn')}
              </Link>
              <Link className="btn btn-outline" to="/register">
                {t('nav.register')}
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="section section--tight">
        <div className="container">
          <div className="section-head">
            <span className="eyebrow">{t('home.about.eyebrow')}</span>
            <h2>{t('home.about.title')}</h2>
            <p className="lead">{t('home.about.body')}</p>
          </div>
        </div>
      </section>
    </>
  );
}
