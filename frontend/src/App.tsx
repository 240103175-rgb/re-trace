import type { ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Icon } from './components/icons';
import { Shell } from './components/Shell';
import { Loading } from './components/ui';
import { AuthProvider, useAuth } from './lib/auth';
import { ConfirmProvider } from './lib/confirm';
import { PrefsProvider } from './lib/prefs';
import { T } from './lib/text';
import { ToastProvider } from './lib/toast';
import { useTitle } from './lib/useTitle';
import { AdminPage } from './pages/AdminPage';
import { CasePage } from './pages/CasePage';
import { CasesPage } from './pages/CasesPage';
import { LoginPage } from './pages/LoginPage';
import { ReportPage } from './pages/ReportPage';
import type { RetraceApi } from './services/api';
import { ApiProvider } from './services/ApiContext';

function Message({ icon, title, children }: { icon: 'shield' | 'target'; title: string; children?: ReactNode }) {
  useTitle(title);
  return (
    <section className="panel center message-page">
      <span className="message-icon" aria-hidden="true">
        <Icon name={icon} size={28} />
      </span>
      <h1>{title}</h1>
      {children}
      <Link to="/cases" className="btn btn-ghost btn-sm">
        {T.toCases}
      </Link>
    </section>
  );
}

function RequireUser({ admin = false, children }: { admin?: boolean; children: ReactNode }) {
  const { user, checking } = useAuth();
  const location = useLocation();
  if (checking) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (admin && user.role !== 'admin') {
    return (
      <Message icon="shield" title={T.noAccess}>
        <p className="muted">{T.noAccessHint}</p>
      </Message>
    );
  }
  return <>{children}</>;
}

export function AppRoutes({ mock }: { mock: boolean }) {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage mock={mock} />} />
      <Route
        path="*"
        element={
          <Shell mock={mock}>
            <Routes>
              <Route path="/" element={<Navigate to="/cases" replace />} />
              <Route path="/cases" element={<RequireUser><CasesPage /></RequireUser>} />
              <Route path="/cases/:id" element={<RequireUser><CasePage /></RequireUser>} />
              <Route path="/cases/:id/reports/:reportId" element={<RequireUser><ReportPage /></RequireUser>} />
              <Route path="/admin" element={<RequireUser admin><AdminPage /></RequireUser>} />
              <Route path="*" element={<Message icon="target" title={T.notFound}><p className="muted">{T.notFoundHint}</p></Message>} />
            </Routes>
          </Shell>
        }
      />
    </Routes>
  );
}

export function App({ api, mock, router = true }: { api: RetraceApi; mock: boolean; router?: boolean }) {
  const tree = (
    <ApiProvider api={api}>
      <PrefsProvider>
        <ToastProvider>
          <ConfirmProvider>
            <AuthProvider>
              <AppRoutes mock={mock} />
            </AuthProvider>
          </ConfirmProvider>
        </ToastProvider>
      </PrefsProvider>
    </ApiProvider>
  );
  return router ? <BrowserRouter>{tree}</BrowserRouter> : tree;
}
