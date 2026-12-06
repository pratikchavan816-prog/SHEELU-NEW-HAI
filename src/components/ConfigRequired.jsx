import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';

/**
 * Shown wherever real authentication/booking cannot run yet.
 * It never pretends to work — it lists the exact configuration that is missing.
 */
export default function ConfigRequired() {
  const { t } = useI18n();
  const { config } = useApp();
  const missing = (config?.missing || []).filter(Boolean);

  return (
    <div className="card">
      <h2>{t('config.title')}</h2>
      <p className="lead">{t('config.lead')}</p>
      {missing.length > 0 && (
        <div className="notice notice-warn">
          {t('config.missing')}: <code>{missing.join(', ')}</code>
        </div>
      )}
      <p className="mt-2">
        <Link className="btn btn-gold" to="/setup">
          {t('config.bannerCta')}
        </Link>
      </p>
    </div>
  );
}
