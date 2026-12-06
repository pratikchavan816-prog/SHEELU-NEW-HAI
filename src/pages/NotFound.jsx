import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';

export default function NotFound() {
  const { t } = useI18n();
  return (
    <div className="container section">
      <div className="card center" style={{ maxWidth: 560, margin: '0 auto' }}>
        <span className="eyebrow">404</span>
        <h1>{t('notfound.title')}</h1>
        <p className="lead" style={{ margin: '0 auto 18px' }}>
          {t('notfound.body')}
        </p>
        <Link className="btn btn-gold" to="/">
          {t('notfound.cta')}
        </Link>
      </div>
    </div>
  );
}
