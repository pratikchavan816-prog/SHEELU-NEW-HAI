import { Navigate, useLocation } from 'react-router-dom';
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

/**
 * Requires a signed-in customer.
 *
 * The `admin` flag only marks an owner route: authorization itself is decided by
 * the database (the salon owner or a profile with role = 'admin') and rendered by
 * the Admin page, so a new owner can create the salon row without being blocked
 * here.
 */
export default function RequireAuth({ children }) {
  const { loading, configured, user } = useApp();
  const location = useLocation();

  if (loading) return <Loading />;

  if (!configured) {
    return (
      <div className="container section--tight">
        <ConfigRequired />
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(location.pathname);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  return children;
}
