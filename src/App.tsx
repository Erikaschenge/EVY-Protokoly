import React, { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { RequirePermission } from './components/Guard';
import { Shell } from './components/Shell';
import { useSession } from './lib/session';
import { setCatalog } from './lib/catalog';
import { catalogRepo } from './repository';
import { CatalogPage } from './pages/Catalog';
import { Dashboard } from './pages/Dashboard';
import { FindingDetailPage, FindingEditorPage, FindingsPage } from './pages/FindingsPage';
import { Login } from './pages/Login';
import { PinOffer, SettingsPage } from './pages/Settings';
import { NewSet } from './pages/NewSet';
import { PackageEditor, PackageList } from './pages/Packages';
import { PrintView } from './pages/PrintView';
import { ProtocolPage } from './pages/ProtocolPage';
import { ReadinessPage } from './pages/Readiness';
import { ReportsPage } from './pages/Reports';
import { TasksPage } from './pages/Tasks';
import { SetDetail } from './pages/SetDetail';
import { TemplateEditor } from './pages/TemplateEditor';
import { TemplateList } from './pages/Templates';
import { TravelerEditor, TravelerList } from './pages/Travelers';
import { TravelerPage, TravelerPrint } from './pages/TravelerPage';
import { UsersPage } from './pages/Users';

export class Boundary extends React.Component<{ children: React.ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="fatal">
        <img src="./zos-trnava-logo.png" alt="ŽOS Trnava" />
        <h1>Aplikáciu sa nepodarilo zobraziť</h1>
        <p>{this.state.error.message}</p>
        <button type="button" onClick={() => location.assign(`${location.pathname}#/`)}>
          Späť na úvod
        </button>
      </div>
    );
  }
}

/** Bez prihlásenia sa zobrazí výber používateľa. */
function SessionGate({ children }: { children: ReactNode }) {
  const user = useSession();
  // Číselník vozidiel a jednotiek pre celú aplikáciu (rozpoznanie z kódu, výbery); bez neho platí predvolený.
  const userId = user?.id;
  useEffect(() => {
    if (userId) catalogRepo.get().then(setCatalog).catch(() => undefined);
  }, [userId]);
  if (user === undefined) return <div className="fatal">Načítavam…</div>;
  if (!user) return <Login />;
  // Pri prvom prihlásení bez PIN-u ponúknuť jeho nastavenie (len raz).
  if (!user.pinHash && !user.pinPrompted) return <PinOffer user={user} />;
  return <>{children}</>;
}

const templates = (page: ReactNode) => (
  <RequirePermission permission="template.manage" title="Správa protokolov">
    {page}
  </RequirePermission>
);

export default function App() {
  return (
    <SessionGate>
      <Routes>
      <Route path="/" element={<Dashboard />} />
      <Route
        path="/sets/new"
        element={
          <RequirePermission permission="set.manage" title="Nová zákazka">
            <NewSet />
          </RequirePermission>
        }
      />
      <Route path="/sets/:id" element={<SetDetail />} />
      <Route path="/sets/:sid/protocol/:pid" element={<ProtocolPage />} />
      <Route path="/sets/:sid/protocol/:pid/print" element={<PrintView />} />
      <Route path="/sets/:sid/traveler/:tid/:vid" element={<TravelerPage />} />
      <Route path="/sets/:sid/traveler/:tid/:vid/print" element={<TravelerPrint />} />
      <Route path="/travelers" element={templates(<TravelerList />)} />
      <Route path="/travelers/new" element={templates(<TravelerEditor />)} />
      <Route path="/travelers/:id" element={templates(<TravelerEditor />)} />
      <Route path="/templates" element={templates(<TemplateList />)} />
      <Route path="/templates/new" element={templates(<TemplateEditor />)} />
      <Route path="/templates/:id" element={templates(<TemplateEditor />)} />
      <Route path="/packages" element={templates(<PackageList />)} />
      <Route path="/packages/new" element={templates(<PackageEditor />)} />
      <Route path="/packages/:id" element={templates(<PackageEditor />)} />
      <Route path="/catalog" element={<CatalogPage />} />
      <Route path="/reports" element={<ReportsPage />} />
      <Route path="/readiness" element={<ReadinessPage />} />
      <Route path="/tasks" element={<TasksPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/users" element={<UsersPage />} />
      <Route path="/findings" element={<FindingsPage />} />
      <Route
        path="/findings/new"
        element={
          <RequirePermission permission="finding.create" title="Nová chyba">
            <FindingEditorPage />
          </RequirePermission>
        }
      />
      <Route path="/findings/:id" element={<FindingDetailPage />} />
      <Route
        path="*"
        element={
          <Shell title="Stránka sa nenašla">
            <Link to="/">Späť na úvod</Link>
          </Shell>
        }
      />
      </Routes>
    </SessionGate>
  );
}
