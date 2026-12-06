import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';

export default function Setup() {
  const { t } = useI18n();
  const { config, configured } = useApp();
  const missing = (config?.missing || []).filter(Boolean);

  const steps = [
    { title: t('config.step1.title'), body: t('config.step1.body') },
    { title: t('config.step2.title'), body: t('config.step2.body') },
    { title: t('config.step3.title'), body: t('config.step3.body') },
    { title: t('config.step4.title'), body: t('config.step4.body') },
  ];

  return (
    <div className="container section">
      <div className="section-head">
        <span className="eyebrow">Setup</span>
        <h1>{t('config.title')}</h1>
        <p className="lead">{t('config.lead')}</p>
      </div>

      <div className={`notice ${configured ? 'notice-ok' : 'notice-warn'}`}>
        {configured ? t('config.statusReady') : t('config.statusMissing')}
        {!configured && missing.length > 0 && (
          <>
            {' '}
            <code>{missing.join(', ')}</code>
          </>
        )}
      </div>

      <div className="stack mt-3">
        {steps.map((step, index) => (
          <div className="card" key={step.title}>
            <div className="step-title">
              <span className="num">{index + 1}</span>
              {step.title}
            </div>
            <p className="muted mt-2" style={{ marginBottom: 0 }}>
              {step.body}
            </p>
            {index === 0 && (
              <p className="help mt-2">
                {t('config.envNames')}
                <code className="code">SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-public-key
SALON_WHATSAPP_NUMBER=919876543210</code>
              </p>
            )}
            {index === 1 && (
              <code className="code mt-2">{'-- File: supabase/schema.sql in this repository\n-- Supabase Dashboard → SQL Editor → paste → Run'}</code>
            )}
            {index === 2 && (
              <code className="code mt-2">{'-- after registering, open /admin and press the setup button\n-- or run as the owner: select public.sheelu_ensure_salon(\'SHEELU NEW HAIR\', \'919876543210\');'}</code>
            )}
          </div>
        ))}
      </div>

      <div className="card mt-3">
        <h2>{t('admin.setup.title')}</h2>
        <p className="lead">{t('admin.setup.body')}</p>
        <p className="help mt-2">{t('admin.setup.priceListNote')}</p>
        <code className="code mt-2">{'-- creates the salon + the six services for the signed-in owner\nselect public.sheelu_ensure_salon(\'SHEELU NEW HAIR\', \'919876543210\');'}</code>
      </div>

      <div className="card mt-3">
        <h2>{t('db.title')}</h2>
        <p className="lead">{t('db.lead')}</p>
        <div className="btn-row mt-2">
          <Link className="btn btn-gold" to="/setup/database">
            {t('db.openEditor')}
          </Link>
        </div>
      </div>

      <div className="btn-row mt-3">
        <Link className="btn btn-gold" to="/register">
          {t('nav.register')}
        </Link>
        <Link className="btn btn-outline" to="/services">
          {t('nav.services')}
        </Link>
      </div>
    </div>
  );
}
