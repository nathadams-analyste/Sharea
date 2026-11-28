import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Ignore registration error in restricted environments
  });
}

createRoot(document.getElementById('root')!).render(<App />);
