import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App';
import { useStore } from './state/store';

// Load the site data and the default preset once, outside React (StrictMode double-runs effects).
void useStore.getState().init();

// Dev only: `?mock` swaps the engine output for a hand-made fixture (UI work before the engine lands).
if (import.meta.env.DEV && new URLSearchParams(location.search).has('mock')) {
  void import('./ui/devFixture').then((m) => m.installMock(new URLSearchParams(location.search).get('mock') || ''));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
