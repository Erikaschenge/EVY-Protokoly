import { useState } from 'react';
import { RequirePermission } from '../components/Guard';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { FINDING_STATUS_LABEL, isFindingDone } from '../lib/labels';
import { daysOpen, findingRows, findingSummaryRows, nokRows, protocolRows, type ReportRow } from '../lib/reports';
import { findingRepo, protocolRepo, trainsetRepo } from '../repository';
import { downloadWorkbook, todayStamp } from '../services/reportExport';
import type { Finding, Trainset } from '../types';

export function ReportsPage() {
  return (
    <RequirePermission permission="reports.export" title="Reporty">
      <ReportsContent />
    </RequirePermission>
  );
}

function inPeriod(iso: string, from: string, to: string) {
  const day = iso.slice(0, 10);
  return (!from || day >= from) && (!to || day <= to);
}

function ReportsContent() {
  const data = useAsync(() => Promise.all([trainsetRepo.list(), findingRepo.list()]), []);
  const action = useAction();
  const [setId, setSetId] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('all');
  const [vehicleId, setVehicleId] = useState('all');
  // Kategória protokolov (napr. vstupné kontroly ako podklad pre zákazníka) – len pre report protokolov.
  const [category, setCategory] = useState('all');
  const sets: Trainset[] = data.data?.[0] || [];
  const allFindings: Finding[] = data.data?.[1] || [];

  const chosenSets = setId === 'all' ? sets : sets.filter((s) => s.id === setId);
  const singleSet = setId === 'all' ? undefined : chosenSets[0];
  const vehicleFilter = singleSet ? vehicleId : 'all';
  const includeProtocol = (p: { vehicleId?: string; protocolType?: string }) =>
    (vehicleFilter === 'all' || (vehicleFilter === 'unit' ? !p.vehicleId : p.vehicleId === vehicleFilter)) &&
    (category === 'all' || (p.protocolType || '') === category);
  const vehicleLabel =
    vehicleFilter === 'all' ? '' : vehicleFilter === 'unit' ? '-jednotka' : `-${singleSet?.vehicles.find((v) => v.id === vehicleFilter)?.roleCode || 'vozidlo'}`;
  const findings = allFindings.filter(
    (f) =>
      (setId === 'all' || f.trainsetId === setId) &&
      (vehicleFilter === 'all' || (vehicleFilter === 'unit' ? !f.vehicleId : f.vehicleId === vehicleFilter)) &&
      inPeriod(f.createdAt, from, to) &&
      (status === 'all' || (status === 'open' ? !isFindingDone(f.status) : status === 'done' ? isFindingDone(f.status) : f.status === status)),
  );
  const open = findings.filter((f) => !isFindingDone(f.status));
  const done = findings.filter((f) => isFindingDone(f.status));
  const avgDays = done.length ? Math.round((done.reduce((n, f) => n + daysOpen(f), 0) / done.length) * 10) / 10 : 0;
  const protocols = chosenSets.flatMap((s) => Object.values(s.protocolIndex)).filter(includeProtocol);
  const categoryNames = [...new Set(chosenSets.flatMap((s) => Object.values(s.protocolIndex).map((p) => p.protocolType || '')).filter(Boolean))].sort();
  const categoryLabel = category === 'all' ? '' : `-${category.replace(/[^\p{L}\d.-]+/gu, '_')}`;
  const setLabel = setId === 'all' ? 'vsetky' : (sets.find((s) => s.id === setId)?.name || 'suprava').replace(/[^\w.-]+/g, '_');

  const exportFindings = () =>
    action.run(() =>
      downloadWorkbook(`EVY-chybovost-${setLabel}${vehicleLabel}-${todayStamp()}.xlsx`, [
        { name: 'Súhrn', rows: findingSummaryRows(findings, sets) },
        { name: 'Chyby', rows: findingRows(findings, sets) },
      ]),
    );

  const exportProtocols = () =>
    action.run(async () => {
      const all: ReportRow[] = [];
      const noks: ReportRow[] = [];
      for (const s of chosenSets) {
        const list = await protocolRepo.list(s.id);
        all.push(...protocolRows(s, list.filter(includeProtocol)));
        noks.push(...nokRows(s, list, includeProtocol));
      }
      downloadWorkbook(`EVY-protokoly-${setLabel}${vehicleLabel}${categoryLabel}-${todayStamp()}.xlsx`, [
        { name: 'Protokoly', rows: all },
        { name: 'Nezhody NOK', rows: noks },
      ]);
    });

  return (
    <Shell title="Reporty">
      <ErrorBox message={action.error || data.error} onClose={() => action.setError('')} />
      {data.loading && <Notice>Načítavam údaje…</Notice>}
      <div className="form grid2 reportFilters">
        <label>
          Súprava / zákazka
          <select
            value={setId}
            onChange={(e) => {
              setSetId(e.target.value);
              setVehicleId('all');
            }}
          >
            <option value="all">Všetky súpravy</option>
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} • {s.orderNumber}
              </option>
            ))}
          </select>
        </label>
        <label>
          Vozidlo
          <select value={vehicleFilter} onChange={(e) => setVehicleId(e.target.value)} disabled={!singleSet}>
            <option value="all">{singleSet ? 'Celá súprava (všetko)' : 'Najprv vyberte súpravu'}</option>
            {singleSet && <option value="unit">Len protokoly a chyby celej jednotky</option>}
            {singleSet?.vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.roleCode} • {v.serialNumber}
              </option>
            ))}
          </select>
        </label>
        <label>
          Stav chýb
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">Všetky</option>
            <option value="open">Otvorené</option>
            <option value="done">Overené a uzatvorené</option>
            {Object.entries(FINDING_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Chyby nahlásené od
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          do
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>

      <section className="reportBlock">
        <h2>Chybovosť</h2>
        <div className="findingSummary">
          <div>
            <b>{findings.length}</b>
            <span>chýb vo výbere</span>
          </div>
          <div>
            <b>{open.length}</b>
            <span>otvorených</span>
          </div>
          <div>
            <b>{open.filter((f) => f.priority === 'critical').length}</b>
            <span>kritických otvorených</span>
          </div>
          <div>
            <b>{avgDays.toString().replace('.', ',')}</b>
            <span>priem. dní do overenia</span>
          </div>
        </div>
        <p>Excel obsahuje hárok Súhrn (podľa stavu, závažnosti, kategórie a súpravy) a hárok Chyby so všetkými údajmi vrátane dátumov a pridelenia.</p>
        <button type="button" onClick={exportFindings} disabled={action.busy || data.loading}>
          Stiahnuť report chybovosti (Excel)
        </button>
      </section>

      <section className="reportBlock">
        <h2>Protokoly</h2>
        <div className="findingSummary">
          <div>
            <b>{protocols.length}</b>
            <span>protokolov</span>
          </div>
          <div>
            <b>{protocols.filter((p) => p.status === 'closed').length}</b>
            <span>uzatvorených</span>
          </div>
          <div>
            <b>{protocols.filter((p) => p.nok > 0).length}</b>
            <span>s nezhodou (NOK)</span>
          </div>
          <div>
            <b>{protocols.reduce((n, p) => n + p.nok, 0)}</b>
            <span>nezhôd spolu</span>
          </div>
        </div>
        <label className="inlineLabel">
          Kategória protokolov
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">Všetky kategórie</option>
            {categoryNames.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <p>
          Napr. pre podklad pre zákazníka vyberte kategóriu vstupných kontrol – v Exceli budú len jej protokoly a ich nezhody (NOK).
        </p>
        <p>
          Excel obsahuje prehľad protokolov a zoznam všetkých nezhôd (NOK) s predpisom, hodnotou, popisom a odkazmi na fotky. Pri nezhodách zo
          vstupného protokolu je uvedené, či sa podľa výstupného protokolu vyriešili. Filter dátumu a stavu sa na protokoly nevzťahuje.
        </p>
        <button type="button" onClick={exportProtocols} disabled={action.busy || data.loading || !chosenSets.length}>
          {action.busy ? 'Pripravujem…' : 'Stiahnuť report protokolov (Excel)'}
        </button>
      </section>
    </Shell>
  );
}
