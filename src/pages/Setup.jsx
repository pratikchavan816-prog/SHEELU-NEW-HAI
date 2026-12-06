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
              <code className="code mt-2">{"update public.app_settings set value = '919876543210' where key = 'whatsapp_number';"}</code>
            )}
          </div>
        ))}
      </div>

      <div className="card mt-3">
        <h2>{t('admin.notAuthorized.title')}</h2>
        <p className="lead">{t('admin.notAuthorized.body')}</p>
        <ol className="stack-sm" style={{ paddingLeft: '1.2rem' }}>
          <li>{t('admin.notAuthorized.step1')}</li>
          <li>{t('admin.notAuthorized.step2')}</li>
        </ol>
        <code className="code mt-2">{`update public.app_settings set value = 'owner@example.com' where key = 'admin_emails';
update public.profiles set role = 'admin' where lower(email) = 'owner@example.com';`}</code>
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
