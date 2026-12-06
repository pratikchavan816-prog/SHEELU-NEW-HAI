import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import { isMissingSchemaError } from '../lib/api.js';

const STATUS_KEY = {
  checking: 'db.status.checking',
  applied: 'db.status.applied',
  missing: 'db.status.missing',
  noconfig: 'db.status.noconfig',
  error: 'db.status.error',
};

/**
 * Database setup without the AppJet review link.
 *
 * The owner copies the migration straight from this deployment (served from
 * supabase/schema.sql, so it cannot drift) into their own Supabase SQL editor,
 * runs it, and presses "Check again" here. The page then calls the same RPC the
 * site uses, so the status is real, not an assumption.
 */
export default function DatabaseSetup() {
  const { t } = useI18n();
  const { config, configured, supabase, reloadSalon } = useApp();
  const [sql, setSql] = useState('');
  const [sqlError, setSqlError] = useState(false);
  const [copyState, setCopyState] = useState('idle');
  const [status, setStatus] = useState('checking');
  const preRef = useRef(null);

  const projectRef = config?.supabaseProjectRef || '';
  const editorUrl = projectRef
    ? `https://supabase.com/dashboard/project/${projectRef}/sql/new`
    : 'https://supabase.com/dashboard/projects';

  useEffect(() => {
    let cancelled = false;
    fetch('/api/migration/sql')
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
      .then((text) => {
        if (!cancelled) setSql(text);
      })
      .catch(() => {
        if (!cancelled) setSqlError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const check = useCallback(async () => {
    if (!configured || !supabase) {
      setStatus('noconfig');
      return;
    }
    setStatus('checking');
    try {
      const { error } = await supabase.rpc('sheelu_services');
      if (!error) {
        setStatus('applied');
        reloadSalon();
        return;
      }
      setStatus(isMissingSchemaError(error) ? 'missing' : 'error');
    } catch {
      setStatus('error');
    }
  }, [configured, supabase, reloadSalon]);

  useEffect(() => {
    check();
  }, [check]);

  const copy = useCallback(async () => {
    if (!sql) return;
    try {
      await navigator.clipboard.writeText(sql);
      setCopyState('copied');
    } catch {
      const node = preRef.current;
      if (node) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setCopyState('manual');
    }
    window.setTimeout(() => setCopyState('idle'), 8000);
  }, [sql]);

  // Build the file inside the page from the SQL that is already loaded, so
  // downloading never navigates the document away from the setup steps.
  const download = useCallback(() => {
    if (!sql) return;
    const blob = new Blob([sql], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'schema.sql';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, [sql]);

  const steps = [
    { title: t('db.step1.title'), body: t('db.step1.body') },
    { title: t('db.step2.title'), body: t('db.step2.body') },
    { title: t('db.step3.title'), body: t('db.step3.body') },
    { title: t('db.step4.title'), body: t('db.step4.body') },
  ];

  const statusTone =
    status === 'applied' ? 'notice-ok' : status === 'checking' ? 'notice' : 'notice-warn';

  return (
    <div className="container section">
      <div className="section-head">
        <span className="eyebrow">{t('db.eyebrow')}</span>
        <h1>{t('db.title')}</h1>
        <p className="lead">{t('db.lead')}</p>
      </div>

      <div className={`notice ${statusTone}`} id="migration-status">
        <strong>{t('db.status')}: </strong>
        {t(STATUS_KEY[status] || 'db.status.checking')}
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
              <div className="btn-row mt-2">
                <a className="btn btn-gold" href={editorUrl} target="_blank" rel="noreferrer">
                  {t('db.openEditor')}
                </a>
                {!projectRef && <span className="help">{t('db.editorHint')}</span>}
              </div>
            )}
            {index === 1 && (
              <div className="btn-row mt-2">
                <button type="button" className="btn btn-outline" onClick={copy} disabled={!sql}>
                  {t('db.copy')}
                </button>
                <button type="button" className="btn btn-outline" onClick={download} disabled={!sql}>
                  {t('db.download')}
                </button>
              </div>
            )}
            {index === 3 && (
              <div className="btn-row mt-2">
                <button type="button" className="btn btn-gold" onClick={check}>
                  {status === 'checking' ? t('db.rechecking') : t('db.recheck')}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {copyState !== 'idle' && (
        <p className="notice notice-ok mt-3" id="copy-status">
          {copyState === 'copied' ? t('db.copied') : t('db.copyManual')}
        </p>
      )}

      <div className="card mt-3">
        <h2>{t('db.safeTitle')}</h2>
        <ul className="muted" style={{ margin: '0.75rem 0 0', paddingLeft: '1.1rem' }}>
          <li>{t('db.safe1')}</li>
          <li>{t('db.safe2')}</li>
          <li>{t('db.safe3')}</li>
        </ul>
      </div>

      <div className="card mt-3">
        <h2>{t('db.afterTitle')}</h2>
        <p className="lead">{t('db.afterBody')}</p>
        <div className="btn-row mt-2">
          <Link className="btn btn-gold" to="/register">
            {t('db.goRegister')}
          </Link>
          <Link className="btn btn-outline" to="/admin">
            {t('db.goAdmin')}
          </Link>
        </div>
      </div>

      {sqlError ? (
        <p className="notice notice-warn mt-3">{t('db.sqlError')}</p>
      ) : (
        <pre className="code mt-3" id="migration-sql" ref={preRef} aria-label="migration SQL">
          {sql || t('common.loading')}
        </pre>
      )}
    </div>
  );
}
