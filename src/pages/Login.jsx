import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import ConfigRequired from '../components/ConfigRequired.jsx';
import { authErrorKey } from '../lib/authErrors.js';

export default function Login() {
  const { t } = useI18n();
  const { supabase, configured, user } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/account';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (user) navigate(next, { replace: true });
  }, [user, next, navigate]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (signInError) {
      setError(t(authErrorKey(signInError)));
      return;
    }
    navigate(next, { replace: true });
  }

  async function handleReset() {
    setError('');
    if (!email.trim()) {
      setError(t('auth.err.email'));
      return;
    }
    setBusy(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/login`,
    });
    setBusy(false);
    if (resetError) {
      setError(t(authErrorKey(resetError)));
      return;
    }
    setResetSent(true);
  }

  if (!configured) {
    return (
      <div className="container section">
        <ConfigRequired />
      </div>
    );
  }

  return (
    <div className="container section">
      <div className="auth-wrap">
        <div className="card auth-card">
          <div className="auth-head">
            <span className="eyebrow">{t('nav.login')}</span>
            <h1>{t('auth.login.title')}</h1>
            <p className="lead" style={{ margin: '0 auto' }}>
              {t('auth.login.lead')}
            </p>
          </div>

          <form className="form" onSubmit={handleSubmit}>
            <div className="field">
              <label className="label" htmlFor="login-email">
                {t('auth.login.email')}
              </label>
              <input
                id="login-email"
                className="input"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="login-password">
                {t('auth.login.password')}
              </label>
              <input
                id="login-password"
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>

            {error && <div className="notice notice-error">{error}</div>}
            {resetSent && <div className="notice notice-ok">{t('auth.login.resetSent')}</div>}

            <button type="submit" className="btn btn-gold btn-block" disabled={busy}>
              {busy ? t('auth.login.submitting') : t('auth.login.submit')}
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={handleReset}
              disabled={busy}
            >
              {t('auth.login.forgot')}
            </button>
          </form>

          <p className="auth-foot">
            {t('auth.login.noAccount')} <Link to="/register">{t('auth.login.create')}</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
