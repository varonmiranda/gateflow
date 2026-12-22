import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { ERPConfigProvider } from './context/ERPConfigContext.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ERPConfigProvider>
      <App />
    </ERPConfigProvider>
  </StrictMode>
);
