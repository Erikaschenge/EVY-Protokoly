import { Link } from 'react-router-dom';
import { RequirePermission } from '../components/Guard';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice } from '../components/ui';
import { useAsync } from '../lib/hooks';
import { readiness, type Readiness, type VehicleProgress } from '../lib/readiness';
import { findingRepo, trainsetRepo } from '../repository';
import type { Trainset } from '../types';

/** Súhrn protokolov podľa vozidla: nezačaté / rozpracované / na kontrole / uzatvorené. */
export function VehicleProgressRow({ items }: { items: VehicleProgress[] }) {
  return (
    <div className="vehicleProgress">
      {items.map((v) => (
        <div key={v.name} className={`vp${v.total && v.closed === v.total && !v.repeat ? ' done' : ''}`}>
          <strong>{v.name}</strong>
          <ProgressCounts p={v} />
        </div>
      ))}
    </div>
  );
}

export function ProgressCounts({ p }: { p: VehicleProgress }) {
  if (!p.total) return <small className="vpEmpty">bez protokolov</small>;
  return (
    <span className="vpCounts">
      {p.notStarted > 0 && <span className="vpc ns" title="Nezačaté">{p.notStarted} nezačatých</span>}
      {p.inProgress > 0 && <span className="vpc ip" title="Rozpracované">{p.inProgress} rozprac.</span>}
      {p.review > 0 && <span className="vpc rv" title="Odovzdané na kontrolu (TK alebo majster)">{p.review} na kontrole</span>}
      {p.repeat > 0 && <span className="vpc rp" title="Uzatvorené s NOK – treba zopakovať">{p.repeat} zopakovať</span>}
      <span className="vpc cl" title="Uzatvorené">
        {p.closed}/{p.total} uzatv.
      </span>
    </span>
  );
}

export function ReadinessPanel({ set, state, compact }: { set: Trainset; state: Readiness; compact?: boolean }) {
  // Prekážky zoskupené podľa vozidla; zoznam je zbalený (pri veľa protokoloch by vytlačil vozidlá dole).
  const groups = [...new Set(state.blockers.map((b) => b.group || ''))];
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
      <VehicleProgressRow items={state.byVehicle} />
      {state.blockers.length > 0 && (
        <details className="blockerDetails" open={!compact && state.blockers.length <= 5}>
          <summary>Čo bráni odovzdaniu ({state.blockers.length})</summary>
          {groups.map((g) => (
            <div key={g} className="blockerGroup">
              {groups.length > 1 && g && <h4>{g}</h4>}
              <ul className="blockers">
                {state.blockers
                  .filter((b) => (b.group || '') === g)
                  .map((b) => (
                    <li key={b.link + b.text}>
                      <Link to={b.link}>{b.text}</Link>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </details>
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
          <ReadinessPanel key={set.id} set={set} state={state} compact />
        ))}
      {!data.loading && !states.length && <div className="empty">Žiadne rozpracované súpravy.</div>}
    </Shell>
  );
}
