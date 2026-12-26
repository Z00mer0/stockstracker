import { formatNumber } from '../../utils/format.js';
import { useEffect, useId, useMemo, useState } from "react";
import { useT } from "../../context/LanguageContext";
import TermsText from '../TermsText.jsx';
import "./auth.css";

/* ---------- GPW session status ---------- */
const GPW_HOLIDAYS = new Set([
  // 2025
  '2025-01-01','2025-01-06','2025-04-18','2025-04-21','2025-05-01',
  '2025-06-19','2025-08-15','2025-11-11','2025-12-24','2025-12-25','2025-12-26','2025-12-31',
  // 2026
  '2026-01-01','2026-01-06','2026-04-03','2026-04-06','2026-05-01',
  '2026-06-04','2026-11-11','2026-12-24','2026-12-25','2026-12-31',
  // 2027
  '2027-01-01','2027-01-06','2027-03-26','2027-03-29','2027-05-03',
  '2027-05-27','2027-11-01','2027-11-11','2027-12-24','2027-12-31',
]);

function isGpwSessionOpen() {
  const now = new Date();
  const waw = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Warsaw' }));
  const year  = waw.getFullYear();
  const month = String(waw.getMonth() + 1).padStart(2, '0');
  const day   = String(waw.getDate()).padStart(2, '0');
  const dow   = waw.getDay(); // 0=Sun, 6=Sat
  const mins  = waw.getHours() * 60 + waw.getMinutes();
  if (dow === 0 || dow === 6) return false;
  if (GPW_HOLIDAYS.has(`${year}-${month}-${day}`)) return false;
  return mins >= 9 * 60 && mins <= 17 * 60 + 5;
}

/* ---------- password strength (0–4) ---------- */
function scorePassword(pw) {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(s, 4);
}


export default function AuthScreen({
  variant = "terminal",
  defaultMode = "login",
  onLogin,
  onRegister,
  onResetPassword,
  onEmailCode,
  onDemo,
  onPasskey,
}) {
  const t = useT();
  const PW_META = [
    { label: t('pw_strength_empty'),  color: '' },
    { label: t('pw_strength_weak'),   color: 'var(--down)' },
    { label: t('pw_strength_medium'), color: 'var(--warn)' },
    { label: t('pw_strength_good'),   color: 'var(--info)' },
    { label: t('pw_strength_strong'), color: 'var(--up)'   },
  ];
  const [mode, setMode]           = useState(window.location.hash === "#register" ? "register" : defaultMode);
  const [showPw, setShowPw]       = useState(false);
  const [username, setUsername]   = useState("");
  const [pw, setPw]               = useState("");
  const [pw2, setPw2]             = useState("");
  const [code, setCode]           = useState("");
  const [remember, setRemember]   = useState(true);
  const [need2fa, setNeed2fa]     = useState(false);
  const [loading, setLoading]     = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [serverError, setServerError] = useState(null);
  const [info, setInfo]               = useState(null);
  const [wig20, setWig20]             = useState(null);
  const uid = useId();
  // Wersja obowiązującego regulaminu; pusta — jeszcze go nie ma i o nic nie pytamy.
  const [termsVersion, setTermsVersion] = useState('');
  const [termsOk, setTermsOk]         = useState(false);
  // Konta na e-mail (serwer ma skonfigurowaną wysyłkę): najpierw kod z wiadomości, potem konto albo nowe hasło.
  const [mail, setMail]               = useState(false);
  const [sentTo, setSentTo]           = useState(null);
  const [byRecovery, setByRecovery]   = useState(false);

  // Notice left by AppContext when a session expired (e.g. backend restart)
  useEffect(() => {
    const notice = sessionStorage.getItem('myfund_auth_notice');
    if (!notice) return;
    sessionStorage.removeItem('myfund_auth_notice');
    setInfo(notice === 'demo_expired' ? t('auth_demo_expired') : t('auth_session_expired'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const base = import.meta.env.VITE_API_URL ?? '';
    fetch(`${base}/api/wig20-quote`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.changePct != null) setWig20(d); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/terms`).then(r => (r.ok ? r.json() : null)).then(d => { setTermsVersion(d?.version || ''); setMail(!!d?.mail); }).catch(() => {});
  }, [serverError]);      // po odmowie jeszcze raz: pierwsze pytanie mogło nie dojść i brakuje pola zgody

  const isReg     = mode === "register";
  const isReset   = mode === "reset";
  const viaMail   = mail && (isReg || (isReset && !byRecovery));
  const askCode   = viaMail && !sentTo;                    // krok 1: adres i wysłanie kodu
  const askPw     = !(isReset && askCode) && !(isReg && viaMail && sentTo);
  const strength  = useMemo(() => scorePassword(pw), [pw]);
  const meta      = PW_META[strength];
  const mismatch  = (isReg || isReset) && pw2.length > 0 && pw2 !== pw;

  async function sendCode() {
    setServerError(null); setInfo(null); setLoading(true);
    try {
      const to = username.trim().toLowerCase();
      await onEmailCode?.({ email: to, kind: mode });
      setSentTo(to); setCode("");
      setInfo(t(isReg ? 'auth_mail_sent' : 'auth_mail_sent_reset').replace('{email}', to));
    } catch (err) { setServerError(err.message); } finally { setLoading(false); }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (askCode) {
      if (!isReg || (!mismatch && pw.length >= 8 && pw === pw2)) await sendCode();
      return;
    }
    setServerError(null);
    setInfo(null);
    setLoading(true);
    try {
      if (isReg) {
        if (mismatch || pw.length < 8) return;
        await onRegister?.({ ...(viaMail ? { email: sentTo, code } : { username }), password: pw, terms: termsOk ? termsVersion : undefined });
      } else if (isReset) {
        if (mismatch || pw.length < 8) return;
        await onResetPassword?.({ ...(viaMail ? { email: sentTo } : { username }), code, newPassword: pw });
        setMode("login"); setSentTo(null);
        setInfo(t('auth_reset_success'));
        setPw(""); setPw2(""); setCode("");
      } else {
        await onLogin?.({ username, password: pw, remember, code: need2fa ? code.trim() : undefined });
      }
    } catch (err) {
      // Hasło przyjęte, serwer czeka na kod — to nie błąd, tylko drugi krok.
      if (err.need2fa && !need2fa) {
        setNeed2fa(true);
        setInfo(t('auth_2fa_info'));
        return;
      }
      setServerError(err.message ||
        (isReg ? t('auth_err_register') : isReset ? t('auth_err_reset') : t('auth_err_login')));
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo() {
    setServerError(null);
    setInfo(null);
    setDemoLoading(true);
    try {
      await onDemo?.();
    } catch (err) {
      setServerError(err.message || t('auth_demo_err'));
    } finally {
      setDemoLoading(false);
    }
  }

  // #demo deep link (e.g. from the landing page) — start the demo automatically
  useEffect(() => {
    if (window.location.hash !== "#demo" || !onDemo) return;
    // clear the hash so logout doesn't re-trigger the demo
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    handleDemo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function switchTo(next) {
    setMode(next);
    setNeed2fa(false);
    setSentTo(null);
    setByRecovery(false);
    setPw("");
    setPw2("");
    setCode("");
    setServerError(null);
    setInfo(null);
  }

  function toggleMode() {
    switchTo(isReg ? "login" : "register");
  }

  const isTerm     = variant === "terminal";
  const sessionOpen = isGpwSessionOpen();

  return (
    <div className={`auth-stage ${isTerm ? "v-term" : "v-clean"}`}>
      <div className="auth-card">
        {/* brand */}
        <div className="auth-brand">
          <span className="mark"><TrendIcon size={isTerm ? 21 : 20} /></span>
          <div>
            <div className="name">Zyskomierz<span className="dot">.</span></div>
            <div className="tag">{t('brand_tagline')}</div>
          </div>
        </div>

        {/* terminal status strip */}
        {isTerm && (
          <div className="auth-status">
            <span className="live">
              <span className={`dot-status${sessionOpen ? '' : ' closed'}`} />
              {sessionOpen ? t('auth_session_open') : t('auth_session_closed')}
            </span>
            <span className="tk mono">
              <span className="sym">WIG20</span>
              {wig20 ? (
                <span style={{ color: wig20.changePct >= 0 ? 'var(--up)' : 'var(--down)' }}>
                  {wig20.changePct >= 0 ? '▲' : '▼'} {formatNumber(Math.abs(wig20.changePct), 2)}%
                </span>
              ) : (
                <span>—</span>
              )}
            </span>
          </div>
        )}

        {/* heading */}
        <div className="auth-head">
          <h1 className="auth-title">
            {isReg ? t('auth_register_title') : isReset ? t('auth_reset_title') : t('auth_login_title')}
          </h1>
          <p className="auth-sub">
            {isReg ? t('auth_register_sub') : isReset ? t(viaMail ? 'auth_reset_sub_mail' : 'auth_reset_sub') : t('auth_login_sub')}
          </p>
        </div>

        {/* form */}
        <form className="auth-form-anim" key={mode} onSubmit={handleSubmit}>
          {/* Po wysłaniu kodu adres zostaje w formularzu: menedżer haseł zapisuje go razem z hasłem. */}
          <Field label={t(viaMail ? 'auth_email_label' : mail && mode === "login" ? 'auth_login_label' : 'auth_username_label')} lead={<UserIcon />}
            link={viaMail && sentTo ? t('auth_mail_change') : undefined} onLink={() => { setSentTo(null); setInfo(null); setServerError(null); }}>
            <input
              className="auth-input" type={viaMail ? "email" : "text"} placeholder={viaMail ? 'jan@example.com' : mail && mode === "login" ? '' : t('username_placeholder')}
              autoComplete={viaMail ? "email" : "username"} value={username} readOnly={viaMail && !!sentTo}
              autoCapitalize="none" autoCorrect="off" onChange={(e) => setUsername(e.target.value)} required
            />
          </Field>

          {(isReset || viaMail) && !askCode && (
            <Field label={t(viaMail ? 'auth_mail_code_label' : 'auth_code_label')} lead={<KeyIcon />} link={viaMail ? t('auth_mail_again') : undefined} onLink={loading ? undefined : sendCode}>
              <input
                className="auth-input" type="text" placeholder={viaMail ? '123456' : t('auth_code_placeholder')} inputMode={viaMail ? "numeric" : "text"}
                autoComplete="one-time-code" value={code} autoFocus={viaMail}
                onChange={(e) => setCode(e.target.value.toUpperCase())} required
              />
            </Field>
          )}

          {askPw && <Field
            label={isReset ? t('auth_new_pw_label') : t('auth_password_label')} lead={<LockIcon />} hasTrail
            link={mode === "login" ? t('auth_forgot_password') : undefined}
            onLink={() => switchTo("reset")}
            trail={
              <button type="button" className="input-trail" tabIndex={-1}
                onClick={() => setShowPw((v) => !v)} aria-label={t('auth_show_pw')}>
                <EyeIcon open={showPw} />
              </button>
            }
          >
            <input
              className="auth-input"
              type={showPw ? "text" : "password"}
              placeholder={isReg || isReset ? t('auth_pw_min') : "••••••••••"}
              autoComplete={isReg || isReset ? "new-password" : "current-password"}
              value={pw} onChange={(e) => setPw(e.target.value)} required
            />
          </Field>}

          {need2fa && mode === "login" && (
            <Field label={t('auth_2fa_label')} lead={<KeyIcon />}>
              <input
                className="auth-input" type="text" placeholder="123 456" autoFocus
                inputMode="text" autoComplete="one-time-code" value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())} required
              />
            </Field>
          )}
          {need2fa && mode === "login" && (
            <div className="field-hint" style={{ marginTop: -6 }}>{t('auth_2fa_hint')}</div>
          )}

          {(isReg || isReset) && askPw && pw.length > 0 && (
            <div className="pw-strength">
              <div className="pw-bars">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="pw-bar"
                    style={{ background: i < strength ? meta.color : undefined }} />
                ))}
              </div>
              <div className="pw-meta">
                <span className="pw-label" style={{ color: meta.color }}>{meta.label}</span>
                <span className="pw-tip">{t('auth_pw_tip')}</span>
              </div>
            </div>
          )}

          {(isReg || isReset) && askPw && (
            <Field label={t('auth_repeat_pw')} lead={<LockIcon />}>
              <input
                className="auth-input"
                type={showPw ? "text" : "password"}
                placeholder={t('auth_repeat_pw')} autoComplete="new-password"
                value={pw2} onChange={(e) => setPw2(e.target.value)} required
              />
            </Field>
          )}
          {(isReg || isReset) && askPw && pw2.length > 0 && (
            <div className={`field-hint ${mismatch ? 'err' : 'ok'}`} style={{ margin: '-9px 0 16px' }}>{t(mismatch ? 'auth_pw_mismatch' : 'auth_pw_match')}</div>
          )}

          {mode === "login" && (
            <div className="check-row">
              <label className="checkbox" htmlFor={`${uid}-rm`}>
                <input id={`${uid}-rm`} type="checkbox" checked={remember}
                  onChange={(e) => setRemember(e.target.checked)} />
                <span className="box"><CheckIcon /></span>
                {t('auth_remember_me')}
              </label>
            </div>
          )}
          {isReg && askPw && termsVersion && (
            <div className="check-row">
              <label className="checkbox" htmlFor={`${uid}-terms`} style={{ alignItems: 'flex-start' }}>
                <input id={`${uid}-terms`} type="checkbox" checked={termsOk} onChange={(e) => setTermsOk(e.target.checked)} />
                <span className="box" style={{ flexShrink: 0 }}><CheckIcon /></span>
                <span><TermsText version={termsVersion} /></span>
              </label>
            </div>
          )}
          {(isReg || isReset) && <div style={{ height: 4 }} />}

          {serverError && (
            <div className="auth-server-error">{serverError}</div>
          )}
          {info && (
            <div className="auth-server-info">{info}</div>
          )}

          <button type="submit" className="auth-btn" disabled={loading || demoLoading || (isReg && !!termsVersion && !termsOk)}>
            {askCode ? t(loading ? 'auth_mail_sending' : 'auth_mail_send') : loading
              ? (isReg ? t('auth_creating') : isReset ? t('auth_resetting') : t('auth_logging_in'))
              : (isReg ? t('auth_create_account') : isReset ? t('auth_reset_btn') : t('auth_login_btn'))}
            {!loading && <ArrowRightIcon />}
          </button>

          {/* Klucz dostępu: Face ID / Touch ID zamiast hasła (dodaje się go w Ustawieniach). */}
          {!isReg && !isReset && !need2fa && onPasskey && (
            <button type="button" className="auth-btn demo" disabled={loading || demoLoading}
              onClick={async () => {
                setServerError(null); setInfo(null); setLoading(true);
                try { await onPasskey(); } catch (err) { setServerError(err.message); } finally { setLoading(false); }
              }}>
              {t('pk_login_btn')}
            </button>
          )}

          {!isReset && onDemo && (
            <button type="button" className="auth-btn demo" disabled={loading || demoLoading}
              onClick={handleDemo}>
              {demoLoading ? t('auth_demo_loading') : t('auth_demo_btn')}
              {!demoLoading && <PlayIcon />}
            </button>
          )}
        </form>

        {/* footer switch */}
        <div className="auth-foot">
          {isReset ? (
            <>
              {mail && <><span className="switch" onClick={() => { setByRecovery(!byRecovery); setSentTo(null); setCode(""); setInfo(null); setServerError(null); }}>{t(byRecovery ? 'auth_reset_by_mail' : 'auth_reset_by_code')}</span><br /></>}
              <span className="switch" onClick={() => switchTo("login")}>
                {t('auth_back_to_login')}
              </span>
            </>
          ) : (
            <>
              {isReg ? t('auth_have_account') : t('auth_no_account')}
              <span className="switch" onClick={toggleMode}>
                {isReg ? t('auth_switch_login') : t('auth_switch_register')}
              </span>
            </>
          )}
        </div>

        <div className="auth-legal">
          <a href="/start.html">{t('auth_about')}</a> · <a href="/polityka-prywatnosci.html" target="_blank" rel="noopener">{t('auth_privacy')}</a>
        </div>
      </div>
    </div>
  );
}

/* ---------- field wrapper ---------- */
function Field({ label, link, onLink, lead, trail, hasTrail, children }) {
  return (
    <div className="field">
      <div className="field-label-row">
        <label className="auth-field-label">{label}</label>
        {link && <a className="field-link" onClick={onLink}>{link}</a>}
      </div>
      <div className={`input-wrap${lead ? " has-lead" : ""}${hasTrail ? " has-trail" : ""}`}>
        {lead && <span className="lead">{lead}</span>}
        {children}
        {trail}
      </div>
    </div>
  );
}

/* ---------- icons ---------- */
function TrendIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 17 9 11 13 15 21 7" /><polyline points="15 7 21 7 21 13" />
    </svg>
  );
}
function EyeIcon({ open }) {
  return open ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a13.2 13.2 0 0 1-2.16 3.19" />
      <path d="M6.6 6.6C3.7 8.27 2 11 2 11s3.5 7 10 7a8.9 8.9 0 0 0 4.4-1.15" />
      <line x1="3" y1="3" x2="21" y2="21" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}
function UserIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
    </svg>
  );
}
function KeyIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7.5" cy="15.5" r="4.5" /><path d="m10.7 12.3 8.8-8.8M15 5l3 3M18 2l3 3" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}
function PlayIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="6 3 20 12 6 21 6 3" />
    </svg>
  );
}
function ArrowRightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
    </svg>
  );
}
