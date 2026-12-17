import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice } from '../components/ui';
import { useSession } from '../lib/session';
import { useTasks } from '../lib/taskStore';
import { TASK_SECTION, type TaskKind } from '../lib/tasks';

const ORDER: TaskKind[] = ['mine', 'fix', 'returned', 'spot', 'confirm', 'approve', 'verify', 'repeat', 'unassigned', 'assign'];
/** Sekcie s viac úlohami sú predvolene zbalené. */
const COLLAPSE_OVER = 8;
const STORE = 'evy-task-sections';

function readState(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}');
  } catch {
    return {};
  }
}

export function TasksPage() {
  const { tasks, loading, error, reload } = useTasks();
  const me = useSession();
  const [query, setQuery] = useState('');
  // Ktoré sekcie má používateľ rozbalené/zbalené (zapamätá sa v prehliadači).
  const [open, setOpen] = useState<Record<string, boolean>>(readState);
  const toggle = (kind: TaskKind, value: boolean) => {
    const next = { ...open, [kind]: value };
    setOpen(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      /* úložisko nedostupné – stav sa len nezapamätá */
    }
  };
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (t: (typeof tasks)[number]) => {
    const text = `${t.title} ${t.detail} ${t.search || ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const found = words.length ? tasks.filter(matches) : tasks;
  if (me?.role === 'admin')
    return (
      <Shell title="Moje úlohy">
        <Notice>
          Administrátor nemá úlohy z procesu (pridelenie, vypĺňanie, schvaľovanie, chyby). Protokoly a chyby môžete otvoriť a upraviť
          cez Súpravy a Evidenciu chýb.
        </Notice>
      </Shell>
    );
  return (
    <Shell title="Moje úlohy">
      <div className="taskTools">
        <input
          type="search"
          placeholder="Hľadať: číslo chyby, číslo nálepky, protokol, súprava, vozidlo…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className="secondary" onClick={reload}>
          Obnoviť
        </button>
      </div>
      <ErrorBox message={error} />
      {loading && <Notice>Načítavam úlohy…</Notice>}
      {!loading && !tasks.length && <div className="empty">Nemáte žiadne otvorené úlohy.</div>}
      {!loading && tasks.length > 0 && words.length > 0 && !found.length && <div className="empty">Hľadaniu nezodpovedá žiadna úloha.</div>}
      {ORDER.map((kind) => {
        const list = found.filter((t) => t.kind === kind);
        if (!list.length) return null;
        // Pri hľadaní sa sekcie s výsledkami vždy rozbalia.
        const isOpen = words.length > 0 || (open[kind] ?? list.length <= COLLAPSE_OVER);
        return (
          <details
            key={kind}
            className="taskSection"
            open={isOpen}
            onToggle={(e) => !words.length && (e.currentTarget as HTMLDetailsElement).open !== isOpen && toggle(kind, (e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary>
              <h2>
                {TASK_SECTION[kind]} ({list.length})
              </h2>
            </summary>
            <div className="taskList">
              {list.map((t) => (
                <Link key={t.link} to={t.link} className="taskItem">
                  <strong>{t.title}</strong>
                  <span>{t.detail}</span>
                </Link>
              ))}
            </div>
          </details>
        );
      })}
    </Shell>
  );
}
