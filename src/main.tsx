import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { I18n } from './lib/i18n';
import Login from './pages/Login';
import Setup, { LinkExpired } from './pages/Setup';
import { Placeholder, Root } from './pages/Landing';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode><I18n><BrowserRouter><Routes>
    <Route path="/" element={<Root />} />
    <Route path="/login" element={<Login />} />
    <Route path="/coach/login" element={<Login coach />} />
    <Route path="/setup/:token" element={<Setup />} />
    <Route path="/link-expired" element={<LinkExpired />} />
    <Route path="/coach" element={<Placeholder role="coach" />} />
    <Route path="/home" element={<Placeholder role="client" />} />
  </Routes></BrowserRouter></I18n></StrictMode>
);
