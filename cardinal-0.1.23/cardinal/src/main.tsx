import React from 'react';
import ReactDOM from 'react-dom/client';
import './i18n/config';
import App from './App';
import { initializeAppMenu } from './menu';
import { initializeTauriEventRuntime } from './runtime/tauriEventRuntime';
import { initializeGlobalShortcuts } from './utils/globalShortcuts';
import { initializeThemePreference } from './theme';
import { initializeUsageTracking } from './lib/usage';
import { isWindowsPlatform } from './utils/platform';

if (isWindowsPlatform()) {
  document.documentElement.classList.add('platform-windows');
}

initializeThemePreference();
void initializeGlobalShortcuts();
void initializeAppMenu();
void initializeTauriEventRuntime();
initializeUsageTracking();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Unable to initialize application: #root element is missing.');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
