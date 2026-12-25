import { isStandalone } from './hooks/useViewportReset.js';
import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './utils/numberGrouping.js';
import './index.css';
import './tabs.css';
import { PrivacyProvider } from './context/PrivacyContext';
import { LanguageProvider } from './context/LanguageContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { installFetchRetry, warmupBackend } from './services/apiClient';
import { inject } from '@vercel/analytics';
import { installErrorReporting } from './services/errorReport.js';
import { loadEnglish } from './utils/i18n.js';

inject();
installErrorReporting();
warmupBackend();

function FetchRetryInstaller() {
  const { showToast } = useToast();
  useEffect(() => {
    installFetchRetry(showToast);
  }, [showToast]);
  return null;
}

// Zapisany angielski: doładuj przed pierwszym renderem, żeby nie mignął polski.
let savedLang = 'pl';
try { savedLang = localStorage.getItem('myfund_language') || 'pl'; } catch { /* brak dostępu */ }
if (isStandalone()) document.documentElement.classList.add('pwa'); // wysokość strony na iPhonie, zob. index.css

// Nowa osoba (w przeglądarce nie ma jeszcze śladu aplikacji) zaczyna od strony, która ją opisuje.
// Linki z tej strony mają #login, #register albo #demo, więc prowadzą już do aplikacji.
function isNewVisitor() {
  if (location.pathname !== '/' || location.search || location.hash || isStandalone()) return false;
  try { return !Object.keys(localStorage).some(k => k.startsWith('myfund')); } catch { return false; }
}

if (isNewVisitor()) location.replace('/start.html');
else (savedLang === 'en' ? loadEnglish().catch(() => {}) : Promise.resolve()).then(() => ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LanguageProvider>
      <PrivacyProvider>
        <ToastProvider>
          <FetchRetryInstaller />
          <App />
        </ToastProvider>
      </PrivacyProvider>
    </LanguageProvider>
  </React.StrictMode>
));
