import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { clearSaveError, subscribeSaveState, type SaveState } from '../lib/saveTracker';
import { can, ROLE_LABEL } from '../lib/permissions';
import { signOut, useSession } from '../lib/session';
import { useTasks } from '../lib/taskStore';
import { retryFailedUploads, subscribeUploadQueue, type QueueSummary } from '../services/uploadQueue';

function SaveIndicator() {
  const [s, setS] = useState<SaveState>({ pending: 0, online: true });
  useEffect(() => subscribeSaveState(setS), []);
  if (s.error)
    return (
      <button type="button" className="saveState error" onClick={clearSaveError} title={s.error}>
        Uloženie zlyhalo – {s.error}
      </button>
    );
  if (!s.online) return <span className="saveState offline">Offline – zmeny sú uložené v zariadení a odošlú sa po pripojení</span>;
  if (s.pending > 0) return <span className="saveState">Ukladám…</span>;
  return <span className="saveState ok">Uložené</span>;
}

function UploadIndicator() {
  const [q, setQ] = useState<QueueSummary>({ pending: 0, uploading: 0, failed: 0 });
  useEffect(() => subscribeUploadQueue(setQ), []);
  return (
    <div className="uploadQueue">
      {q.uploading > 0 && <span>Nahráva sa fotografií: {q.uploading}</span>}
      {q.pending > 0 && <span>Čaká na nahranie: {q.pending}</span>}
      {q.failed > 0 && (
        <button type="button" onClick={() => void retryFailedUploads()}>
          Nenahrané: {q.failed} • skúsiť znova
        </button>
      )}
    </div>
  );
}

function TaskBadge() {
  const { tasks } = useTasks();
  return (
    <Link to="/tasks" className={`taskBadge${tasks.length ? ' has' : ''}`}>
      Moje úlohy{tasks.length ? ` (${tasks.length})` : ''}
    </Link>
  );
}

function UserBadge() {
  const user = useSession();
  if (!user) return null;
  return (
    <span className="userBadge">
      <Link to="/settings" className="workerBadge" title="Nastavenia účtu">
        {user.name} • {ROLE_LABEL[user.role]}
      </Link>
      <button
        type="button"
        className="workerBadge"
        onClick={() => {
          if (window.confirm(`Odhlásiť používateľa ${user.name}?`)) signOut();
        }}
      >
        Odhlásiť
      </button>
    </span>
  );
}

export function Shell({ title, children }: { title: string; children: ReactNode }) {
  const user = useSession();
  return (
    <>
      <header>
        <Link className="brand" to="/">
          <img src="./zos-trnava-logo.png" alt="ŽOS Trnava" />
          <span>Digitálne protokoly</span>
        </Link>
        <nav>
          <TaskBadge />
          <Link to="/">Súpravy</Link>
          {can(user, 'template.manage') && <Link to="/templates">Správa protokolov</Link>}
          <Link to="/findings">Evidencia chýb</Link>
          {can(user, 'readiness.view') && <Link to="/readiness">Pripravenosť</Link>}
          {can(user, 'catalog.manage') && <Link to="/catalog">Vozidlá a jednotky</Link>}
          {can(user, 'reports.export') && <Link to="/reports">Reporty</Link>}
          {can(user, 'users.manage') && <Link to="/users">Používatelia</Link>}
        </nav>
        <div className="headerStatus">
          <SaveIndicator />
          <UploadIndicator />
          <UserBadge />
        </div>
        <b className="appVersion">v{__APP_VERSION__}</b>
      </header>
      <main>
        <h1>{title}</h1>
        {children}
      </main>
    </>
  );
}
