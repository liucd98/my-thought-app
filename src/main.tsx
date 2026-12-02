import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register PWA service worker for offline caching & standalone installability
if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisterError() {
      // Silently ignore SW registration errors in restricted preview iframes
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
