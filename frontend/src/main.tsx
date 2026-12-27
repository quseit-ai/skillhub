import './index.css';
import './i18n';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { HubPage } from './routes/hub/HubPage';
import { SkillDetailPage } from './routes/hub/SkillDetailPage';
import { LoginPage } from './routes/public/LoginPage';
import { RegisterPage } from './routes/public/RegisterPage';
import { lazy, Suspense } from 'react';

const Console = lazy(() => import('./routes/Console'));
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HubPage />} />
        <Route path="/hub" element={<HubPage />} />
        <Route path="/skills/:slug" element={<SkillDetailPage />} />
        <Route path="/plugins/:slug" element={<SkillDetailPage />} />
        <Route
          path="/login"
          element={
            <div className="flex min-h-screen items-center justify-center p-4 sm:p-6">
              <LoginPage />
            </div>
          }
        />
        <Route
          path="/register"
          element={
            <div className="flex min-h-screen items-center justify-center p-4 sm:p-6">
              <RegisterPage />
            </div>
          }
        />
        <Route
          path="/console/*"
          element={
            <Suspense fallback={<p className="p-6">正在加载…</p>}>
              <Console />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
  </QueryClientProvider>
);
