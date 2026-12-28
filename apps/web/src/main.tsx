import '@xyflow/react/dist/style.css';
import './index.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { AppErrorBoundary } from '@/components/layout/AppErrorBoundary';
import { initPwa } from '@/lib/pwa';
import { initSession } from '@/lib/session';

import { App } from './App';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found.');
}

const root = rootElement;
initPwa();

// Who is signed in decides where sheets are stored, so it is known before the first render.
void initSession().finally(() => {
  createRoot(root).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>,
  );
});
