import './index.css';
import ErrorBoundary from './components/common/ErrorBoundary';
import { StrictMode, useLayoutEffect } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App.jsx';
import { PortalProvider } from './context/PortalContext';

function Ready({ onReady }) {
  useLayoutEffect(() => {
    queueMicrotask(onReady);
  }, [onReady]);
  return null;
}

export function mount(onReady) {
  const root = document.getElementById('root');
  const portal = (
    <StrictMode>
      <ErrorBoundary>
        <PortalProvider>
          <App />
          <Ready onReady={onReady} />
        </PortalProvider>
      </ErrorBoundary>
    </StrictMode>
  );

  if (root.hasChildNodes()) hydrateRoot(root, portal);
  else createRoot(root).render(portal);
}
