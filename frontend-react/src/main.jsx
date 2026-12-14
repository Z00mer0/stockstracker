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

ReactDOM.createRoot(document.getElementById('root')).render(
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
);
