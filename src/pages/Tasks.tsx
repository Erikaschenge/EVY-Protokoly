import { Link } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice } from '../components/ui';
import { useTasks } from '../lib/taskStore';
import { TASK_SECTION, type TaskKind } from '../lib/tasks';

const ORDER: TaskKind[] = ['mine', 'fix', 'returned', 'spot', 'approve', 'verify', 'repeat', 'unassigned', 'assign'];

export function TasksPage() {
  const { tasks, loading, error, reload } = useTasks();
  return (
    <Shell title="Moje úlohy">
      <div className="toolbar">
        <button type="button" className="secondary" onClick={reload}>
          Obnoviť
        </button>
      </div>
      <ErrorBox message={error} />
      {loading && <Notice>Načítavam úlohy…</Notice>}
      {!loading && !tasks.length && <div className="empty">Nemáte žiadne otvorené úlohy.</div>}
      {ORDER.map((kind) => {
        const list = tasks.filter((t) => t.kind === kind);
        if (!list.length) return null;
        return (
          <section key={kind} className="taskSection">
            <h2>
              {TASK_SECTION[kind]} ({list.length})
            </h2>
            <div className="taskList">
              {list.map((t) => (
                <Link key={t.link} to={t.link} className="taskItem">
                  <strong>{t.title}</strong>
                  <span>{t.detail}</span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </Shell>
  );
}
