import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useApp } from '../context/AppContext.jsx';
import ConfigRequired from '../components/ConfigRequired.jsx';
import { authErrorKey } from '../lib/authErrors.js';
import { normalizePhone } from '../lib/salon.js';

export default function Register() {
  const { t } = useI18n();
  const { supabase, configured, user } = useApp();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmEmail, setConfirmEmail] = useState(false);

  useEffect(() => {
    if (user && !confirmEmail) navigate('/account', { replace: true });
  }, [user, confirmEmail, navigate]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (fullName.trim().length < 2) {
      setError(t('auth.err.name'));
      return;
    }
    if (normalizePhone(phone).length < 10) {
      setError(t('auth.err.phone'));
      return;
    }
    if (password.length < 6) {
      setError(t('auth.err.password'));
      return;
    }
    if (password !== confirm) {
      setError(t('auth.err.passwordMatch'));
      return;
    }

    setBusy(true);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          phone: normalizePhone(phone),
        },
      },
    });
    setBusy(false);

    if (signUpError) {
      setError(t(authErrorKey(signUpError)));
      return;
    }

    if (data?.session) {
      navigate('/account', { replace: true });
      return;
    }
    setConfirmEmail(true);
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
            <span className="eyebrow">{t('nav.register')}</span>
            <h1>{t('auth.register.title')}</h1>
            <p className="lead" style={{ margin: '0 auto' }}>
              {t('auth.register.lead')}
            </p>
          </div>

          {confirmEmail ? (
            <div className="stack">
              <div className="notice notice-ok">
                <strong>{t('auth.register.confirmEmailTitle')}</strong>
                <p style={{ margin: '8px 0 0' }}>{t('auth.register.confirmEmailBody')}</p>
              </div>
              <Link className="btn btn-gold btn-block" to="/login">
                {t('auth.register.goLogin')}
              </Link>
            </div>
          ) : (
            <form className="form" onSubmit={handleSubmit}>
              <div className="field">
                <label className="label" htmlFor="reg-name">
                  {t('auth.register.name')}
                </label>
                <input
                  id="reg-name"
                  className="input"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="reg-phone">
                  {t('auth.register.phone')}
                </label>
                <input
                  id="reg-phone"
                  className="input"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  placeholder="98765 43210"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="reg-email">
                  {t('auth.register.email')}
                </label>
                <input
                  id="reg-email"
                  className="input"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>

              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="reg-password">
                    {t('auth.register.password')}
                  </label>
                  <input
                    id="reg-password"
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    minLength={6}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="reg-confirm">
                    {t('auth.register.confirm')}
                  </label>
                  <input
                    id="reg-confirm"
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    minLength={6}
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    required
                  />
                </div>
              </div>

              {error && <div className="notice notice-error">{error}</div>}

              <button type="submit" className="btn btn-gold btn-block" disabled={busy}>
                {busy ? t('auth.register.submitting') : t('auth.register.submit')}
              </button>
            </form>
          )}

          <p className="auth-foot">
            {t('auth.register.haveAccount')}{' '}
            <Link to="/login">{t('auth.register.signIn')}</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
