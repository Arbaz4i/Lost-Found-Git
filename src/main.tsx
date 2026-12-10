import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LocalizationProvider } from './i18n/localization';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <LocalizationProvider>
      <App />
    </LocalizationProvider>
  </ErrorBoundary>
);
