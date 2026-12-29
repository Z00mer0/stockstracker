import { useState } from 'react';
import { api } from '../../hooks/useApi';
import AuthScreen from './AuthScreen';
import RecoveryCodes from './RecoveryCodes';
import { useLanguage, useT } from '../../context/LanguageContext';
import { loginWithPasskey, passkeySupported, isCancel } from '../../services/passkey.js';

/**
 * Bridges AuthScreen (pure UI) with the myfund REST API.
 * Throws on failure so AuthScreen's internal error state catches and displays it.
 * After a successful registration it shows the one-time recovery codes and only
 * then completes the login, so the user cannot miss them.
 */
export default function AuthGate({ onLogin }) {
  const t = useT();
  const { language } = useLanguage();
  // { token, displayName, codes } — set after registration, before entering the app
  const [pendingCodes, setPendingCodes] = useState(null);

  // Konto z logowaniem dwuetapowym: pierwsza odpowiedź (samo hasło) ma
  // need_2fa — AuthScreen pokazuje wtedy pole na kod i wysyła oba.
  async function handleLogin({ username, password, code }) {
    try {
      const res = await api.post('/api/login', { username, password, ...(code ? { code } : {}) });
      await onLogin(res.data.display_name);
    } catch (err) {
      const e = new Error(err.response?.data?.error ?? t('auth_err_login'), { cause: err });
      e.need2fa = !!err.response?.data?.need_2fa;
      throw e;
    }
  }

  async function handleEmailCode({ email, kind }) {
    try { await api.post('/api/email/code', { email, kind, lang: language }); } catch (err) {
      throw new Error(err.response?.data?.error ?? t('auth_mail_err'), { cause: err });
    }
  }

  async function handleRegister({ username, email, code, password, terms }) {
    let res;
    if (email) {      // hasło odzyskuje się e-mailem, więc bez ekranu z kodami odzyskiwania
      try { res = await api.post('/api/email/register', { email, code, password, ...(terms ? { terms } : {}) }); } catch (err) {
        throw new Error(err.response?.data?.error ?? t('auth_err_register'), { cause: err });
      }
      await onLogin(res.data.display_name);
      return;
    }
    try {
      res = await api.post('/api/register', {
        username,
        display_name: username,
        password,
        ...(terms ? { terms } : {}),
      });
    } catch (err) {
      throw new Error(err.response?.data?.error ?? t('auth_err_register'), { cause: err });
    }
    try {
      // Bez nagłówka — ciasteczko sesji ustawiła już odpowiedź na /api/register.
      const rc = await api.post('/api/recovery-codes', { password });
      setPendingCodes({
        displayName: res.data.display_name,
        codes: rc.data.codes,
      });
    } catch {
      // Codes are a bonus — never block a successful registration on them.
      await onLogin(res.data.display_name);
    }
  }

  async function handleDemo() {
    try {
      const res = await api.post('/api/demo', {});
      await onLogin(res.data.display_name, { demo: true });
    } catch (err) {
      throw new Error(err.response?.data?.error ?? t('auth_demo_err'), { cause: err });
    }
  }

  async function handlePasskey() {
    try {
      const data = await loginWithPasskey();
      await onLogin(data.display_name);
    } catch (err) {
      if (isCancel(err)) return;
      throw new Error(err.response?.data?.error ?? t('pk_login_err'), { cause: err });
    }
  }

  async function handleResetPassword({ username, email, code, newPassword }) {
    try {
      if (email) await api.post('/api/email/reset', { email, code, password: newPassword });
      else await api.post('/api/reset-password', {
        username,
        recovery_code: code,
        new_password: newPassword,
      });
    } catch (err) {
      throw new Error(err.response?.data?.error ?? t('auth_err_reset'), { cause: err });
    }
  }

  if (pendingCodes) {
    return (
      <RecoveryCodes
        codes={pendingCodes.codes}
        onContinue={() => onLogin(pendingCodes.displayName)}
      />
    );
  }

  return (
    <AuthScreen
      variant="terminal"
      onLogin={handleLogin}
      onRegister={handleRegister}
      onResetPassword={handleResetPassword}
      onEmailCode={handleEmailCode}
      onDemo={handleDemo}
      onPasskey={passkeySupported() ? handlePasskey : undefined}
    />
  );
}
