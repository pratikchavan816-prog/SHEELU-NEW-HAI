import { Link, Navigate, useLocation } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import ConfigRequired from './ConfigRequired.jsx';

function Loading() {
  const { t } = useI18n();
  return (
    <div className="loading-block">
      <span className="spinner" aria-hidden="true" />
      <span>{t('common.loading')}</span>
    </div>
  );
}

function NotAuthorized() {
  const { t } = useI18n();
  return (
    <div className="container section--tight">
      <div className="card">
        <h1>{t('admin.notAuthorized.title')}</h1>
        <p className="lead">{t('admin.notAuthorized.body')}</p>
        <ol className="stack-sm" style={{ paddingLeft: '1.2rem' }}>
          <li>{t('admin.notAuthorized.step1')}</li>
          <li>{t('admin.notAuthorized.step2')}</li>
        </ol>
        <div className="btn-row mt-2">
          <Link className="btn btn-gold" to="/account">
            {t('nav.account')}
          </Link>
          <Link className="btn btn-outline" to="/">
            {t('nav.home')}
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function RequireAuth({ children, admin = false }) {
  const { loading, configured, user, profile } = useApp();
  const location = useLocation();

  if (loading) return <Loading />;
  if (!configured)
    return (
      <div className="container section--tight">
        <ConfigRequired />
      </div>
    );

  if (!user) {
    const next = encodeURIComponent(location.pathname);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  if (admin) {
    // The profile row (which carries the role) may still be loading.
    if (!profile) return <Loading />;
    if (profile.role !== 'admin') return <NotAuthorized />;
  }

  return children;
}
