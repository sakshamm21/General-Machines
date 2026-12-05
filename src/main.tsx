import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App';
import { useStore } from './state/store';
import { startUrlSync } from './state/urlSync';

// Load the site data and the default preset (or the inputs in the link) once, outside React (StrictMode
// double-runs effects); then keep the link in step with the inputs.
void useStore.getState().init().then(startUrlSync);

// Dev only: `?mock` swaps the engine output for a hand-made fixture (UI work before the engine lands).
if (import.meta.env.DEV && new URLSearchParams(location.search).has('mock')) {
  void import('./ui/devFixture').then((m) => m.installMock(new URLSearchParams(location.search).get('mock') || ''));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
