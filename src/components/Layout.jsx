import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import { SALON, whatsappLink } from '../lib/salon.js';
import { PhoneIcon, MapPinIcon, ClockIcon, WhatsAppIcon } from './Icons.jsx';

function Brand() {
  const { t } = useI18n();
  return (
    <Link to="/" className="brand" aria-label={t('brand.name')}>
      <span className="brand-mark" aria-hidden="true">
        S
      </span>
      <span className="brand-text">
        <span className="brand-name">{t('brand.name')}</span>
        <span className="brand-sub">{t('brand.tagline')}</span>
      </span>
    </Link>
  );
}

function LangToggle() {
  const { lang, setLang, t } = useI18n();
  return (
    <div className="lang-toggle" role="group" aria-label={t('lang.switchLabel')}>
      <button
        type="button"
        className={`lang-btn${lang === 'en' ? ' active' : ''}`}
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
      >
        {t('lang.en')}
      </button>
      <button
        type="button"
        className={`lang-btn${lang === 'hi' ? ' active' : ''}`}
        onClick={() => setLang('hi')}
        aria-pressed={lang === 'hi'}
      >
        {t('lang.hi')}
      </button>
    </div>
  );
}

export default function Layout() {
  const { t, lang } = useI18n();
  const { configured, user, isAdmin, me, profile, signOut, salonWhatsApp, config } = useApp();
  const isSuper = Boolean(me?.isSuper || me?.role === 'super_admin');
  const isOwner = Boolean(me?.salonId || (me?.backupSalonIds && me.backupSalonIds.length));
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname]);

  const waHref = whatsappLink(salonWhatsApp, t('wa.customerHeading'));
  const links = [
    { to: '/', label: t('nav.home'), end: true },
    { to: '/services', label: t('nav.services') },
    { to: '/salons', label: t('nav.salons') },
    { to: '/book', label: t('nav.book') },
  ];
  if (user) links.push({ to: '/account', label: t('nav.account') });
  if (user && (isOwner || isAdmin)) links.push({ to: '/owner', label: t('nav.owner') });
  if (isSuper) links.push({ to: '/admin', label: t('nav.admin') });
  links.push({ to: '/install', label: t('nav.install') });

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <Brand />

          <nav className="nav" aria-label={t('nav.menu')}>
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              >
                {link.label}
              </NavLink>
            ))}
          </nav>

          <div className="header-actions">
            <LangToggle />
            {user ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={signOut}>
                {t('nav.logout')}
              </button>
            ) : (
              <>
                <Link className="btn btn-ghost btn-sm" to="/login">
                  {t('nav.login')}
                </Link>
                <Link className="btn btn-gold btn-sm" to="/register">
                  {t('nav.register')}
                </Link>
              </>
            )}
            <button
              type="button"
              className={`hamburger${menuOpen ? ' open' : ''}`}
              aria-label={menuOpen ? t('nav.close') : t('nav.menu')}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span />
              <span />
              <span />
            </button>
          </div>
        </div>

        <div className={`mobile-menu${menuOpen ? ' open' : ''}`}>
          <div className="mobile-nav">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              >
                {link.label}
              </NavLink>
            ))}
            {user ? (
              <button type="button" className="btn btn-outline" onClick={signOut}>
                {t('nav.logout')}
              </button>
            ) : (
              <div className="mobile-nav-actions">
                <Link className="btn btn-ghost" to="/login">
                  {t('nav.login')}
                </Link>
                <Link className="btn btn-gold" to="/register">
                  {t('nav.register')}
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {!configured && (
        <div className="banner-config" role="status">
          <div className="banner-config-inner">
            <span>
              <strong>{t('config.bannerTitle')}</strong> {t('config.bannerBody')}
            </span>
            <Link className="btn btn-outline btn-sm" to="/setup">
              {t('config.bannerCta')}
            </Link>
          </div>
        </div>
      )}

      <main className="site-main">
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div className="footer-brand">
              <Brand />
              <p>{t('footer.tagline')}</p>
              {user && (
                <p className="muted" style={{ fontSize: '0.82rem' }}>
                  {t('nav.account')}: {profile?.full_name || user.email}
                </p>
              )}
            </div>

            <div className="footer-col">
              <h4>{t('footer.explore')}</h4>
              <ul>
                <li>
                  <Link to="/">{t('nav.home')}</Link>
                </li>
                <li>
                  <Link to="/services">{t('nav.services')}</Link>
                </li>
                <li>
                  <Link to="/salons">{t('nav.salons')}</Link>
                </li>
                <li>
                  <Link to="/book">{t('nav.book')}</Link>
                </li>
                <li>
                  <Link to="/install">{t('nav.install')}</Link>
                </li>
                <li>
                  <Link to="/setup">{t('config.bannerCta')}</Link>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h4>{t('footer.hours')}</h4>
              <ul>
                {SALON.hours.map((row) => (
                  <li key={row.day}>
                    {t(`day.${row.day}`)} · {row.open}–{row.close}
                  </li>
                ))}
              </ul>
            </div>

            <div className="footer-col">
              <h4>{t('footer.contact')}</h4>
              <ul>
                {config?.salonPhone && (
                  <li>
                    <a href={`tel:${config.salonPhone.replace(/\s/g, '')}`}>{config.salonPhone}</a>
                  </li>
                )}
                {config?.salonAddress && <li>{config.salonAddress}</li>}
                {waHref && (
                  <li>
                    <a href={waHref} target="_blank" rel="noopener noreferrer">
                      WhatsApp
                    </a>
                  </li>
                )}
                <li>
                  <Link to="/login">{t('footer.account')}</Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>
              © {new Date().getFullYear()} {t('brand.name')}. {t('footer.rights')}
            </span>
            <span>
              {lang === 'hi' ? 'पावर: Supabase' : 'Powered by Supabase'} · AppJet
            </span>
          </div>
        </div>
      </footer>

      {waHref && (
        <a
          className="fab-whatsapp"
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('common.whatsapp')}
          title={t('common.whatsapp')}
        >
          <WhatsAppIcon />
        </a>
      )}
    </>
  );
}
