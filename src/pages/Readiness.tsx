import { Link } from 'react-router-dom';
import { RequirePermission } from '../components/Guard';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice } from '../components/ui';
import { useAsync } from '../lib/hooks';
import { readiness, type Readiness } from '../lib/readiness';
import { findingRepo, trainsetRepo } from '../repository';
import type { Trainset } from '../types';

export function ReadinessPanel({ set, state }: { set: Trainset; state: Readiness }) {
  return (
    <section className={`readiness ${state.ready ? 'ready' : 'blocked'}`}>
      <div className="readinessHead">
        <div>
          <strong>
            <Link to={`/sets/${set.id}`}>{set.name}</Link>
          </strong>
          <span>
            Zákazka {set.orderNumber} • {set.customer}
          </span>
        </div>
        <b>{state.ready ? 'Pripravená na odovzdanie' : `Bráni odovzdaniu: ${state.blockers.length}`}</b>
      </div>
      <small>
        Protokoly uzatvorené {state.protocolsClosed}/{state.protocolsTotal} • otvorené chyby {state.openFindings}
      </small>
      {state.blockers.length > 0 && (
        <ul className="blockers">
          {state.blockers.map((b) => (
            <li key={b.link + b.text}>
              <Link to={b.link}>{b.text}</Link>
            </li>
          ))}
        </ul>
      )}
      {state.warnings.length > 0 && (
        <details>
          <summary>Ďalšie otvorené chyby nižšej závažnosti ({state.warnings.length})</summary>
          <ul className="warnings">
            {state.warnings.map((w) => (
              <li key={w.link}>
                <Link to={w.link}>{w.text}</Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function ReadinessPage() {
  return (
    <RequirePermission permission="readiness.view" title="Pripravenosť na odovzdanie">
      <ReadinessContent />
    </RequirePermission>
  );
}

function ReadinessContent() {
  const data = useAsync(() => Promise.all([trainsetRepo.list(), findingRepo.list()]), []);
  const sets = (data.data?.[0] || []).filter((s) => s.status !== 'closed');
  const findings = data.data?.[1] || [];
  const states = sets.map((s) => ({ set: s, state: readiness(s, findings) }));
  const ready = states.filter((x) => x.state.ready).length;
  return (
    <Shell title="Pripravenosť súprav na odovzdanie">
      <ErrorBox message={data.error} />
      {data.loading && <Notice>Načítavam…</Notice>}
      {!data.loading && (
        <p className="subjectLine">
          Pripravené {ready} z {states.length} rozpracovaných súprav. Odovzdaniu bráni neuzatvorený protokol alebo otvorená chyba s kritickou či
          vysokou závažnosťou.
        </p>
      )}
      {states
        .sort((a, b) => Number(a.state.ready) - Number(b.state.ready))
        .map(({ set, state }) => (
          <ReadinessPanel key={set.id} set={set} state={state} />
        ))}
      {!data.loading && !states.length && <div className="empty">Žiadne rozpracované súpravy.</div>}
    </Shell>
  );
}
