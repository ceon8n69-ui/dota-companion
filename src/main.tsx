import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { queryClient } from './lib/queries';
import './styles/globals.css';

window.addEventListener('error', (e) => window.api?.logError(e.message, e.error?.stack));
window.addEventListener('unhandledrejection', (e) => window.api?.logError(String(e.reason?.message ?? e.reason), e.reason?.stack));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
