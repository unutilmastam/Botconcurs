import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { setupTg } from './tg';
import './styles.css';

setupTg();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
