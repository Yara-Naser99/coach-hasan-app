import Schedule from './coach/Schedule';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { I18n } from './lib/i18n';
import Login from './pages/Login';
import Setup, { LinkExpired } from './pages/Setup';
import { Root } from './pages/Landing';
import { ClientLayout, Home, Classes, Payments } from './client/App';
import { CoachLayout, Placeholder, ToastProvider } from './coach/common';
import Clients from './coach/Clients';
import ClientForm from './coach/ClientForm';
import ClientPage from './coach/ClientPage';
import Archived from './coach/Archived';
import SettingsPage from './coach/Settings';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode><I18n><ToastProvider><BrowserRouter><Routes>
    <Route path="/" element={<Root />} />
    <Route path="/login" element={<Login />} />
    <Route path="/coach/login" element={<Login coach />} />
    <Route path="/setup/:token" element={<Setup />} />
    <Route path="/link-expired" element={<LinkExpired />} />
    <Route element={<ClientLayout />}>
      <Route path="/home" element={<Home />} />
      <Route path="/classes" element={<Classes />} />
      <Route path="/payments" element={<Payments />} />
    </Route>
    <Route path="/coach" element={<CoachLayout />}>
      <Route index element={<Navigate to="schedule" replace />} />
      <Route path="schedule" element={<Schedule />} />
      <Route path="clients" element={<Clients />} />
      <Route path="clients/new" element={<ClientForm />} />
      <Route path="clients/:id" element={<ClientPage />} />
      <Route path="clients/:id/edit" element={<ClientForm edit />} />
      <Route path="stats" element={<Placeholder title="stats" text="statsPlaceholder" />} />
      <Route path="archived" element={<Archived />} />
      <Route path="settings" element={<SettingsPage />} />
    </Route>
  </Routes></BrowserRouter></ToastProvider></I18n></StrictMode>
);
