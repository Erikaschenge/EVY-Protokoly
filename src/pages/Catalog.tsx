import { useEffect, useState } from 'react';
import { RequirePermission } from '../components/Guard';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice } from '../components/ui';
import { validateCatalog } from '../lib/catalog';
import { useAction, useAsync } from '../lib/hooks';
import { requirePermission } from '../lib/session';
import { catalogRepo } from '../repository';
import type { UnitTypeDef, VehicleCatalog, VehicleTypeDef } from '../types';

export function CatalogPage() {
  return (
    <RequirePermission permission="catalog.manage" title="Vozidlá a jednotky">
      <CatalogEditor />
    </RequirePermission>
  );
}

/**
 * Číselník typov vozidiel (typové označenia od výrobcu) a typov jednotiek (rad + zloženie).
 * Spravuje PM a admin; podľa neho sa predvypĺňajú vozidlá novej súpravy a zaraďujú protokoly podľa kódu.
 */
function CatalogEditor() {
  const data = useAsync(() => catalogRepo.get(), []);
  const [draft, setDraft] = useState<VehicleCatalog>();
  const [saved, setSaved] = useState('');
  const action = useAction();
  useEffect(() => {
    if (data.data && !draft) setDraft(data.data);
  }, [data.data, draft]);

  if (!draft)
    return (
      <Shell title="Vozidlá a jednotky">
        <ErrorBox message={data.error} />
        <Notice>Načítavam číselník…</Notice>
      </Shell>
    );

  const codes = draft.vehicleTypes.map((v) => v.code.trim()).filter(Boolean);
  const problems = validateCatalog(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.data);

  const setVehicle = (i: number, p: Partial<VehicleTypeDef>) => {
    const old = draft.vehicleTypes[i].code;
    const vehicleTypes = draft.vehicleTypes.map((v, j) => (j === i ? { ...v, ...p } : v));
    // Premenovanie označenia sa prenesie aj do zloženia jednotiek.
    const unitTypes =
      p.code !== undefined && old && p.code !== old
        ? draft.unitTypes.map((u) => ({ ...u, vehicles: u.vehicles.map((x) => (x === old ? p.code! : x)) }))
        : draft.unitTypes;
    setDraft({ vehicleTypes, unitTypes });
    setSaved('');
  };
  const removeVehicle = (i: number) => {
    const code = draft.vehicleTypes[i].code;
    const used = draft.unitTypes.filter((u) => u.vehicles.includes(code));
    if (used.length && !window.confirm(`Vozidlo ${code} je v jednotkách ${used.map((u) => u.series).join(', ')}. Odstrániť ho aj z nich?`)) return;
    setDraft({
      vehicleTypes: draft.vehicleTypes.filter((_, j) => j !== i),
      unitTypes: draft.unitTypes.map((u) => ({ ...u, vehicles: u.vehicles.filter((x) => x !== code) })),
    });
    setSaved('');
  };
  const setUnit = (i: number, p: Partial<UnitTypeDef>) => {
    setDraft({ ...draft, unitTypes: draft.unitTypes.map((u, j) => (j === i ? { ...u, ...p } : u)) });
    setSaved('');
  };
  const moveInUnit = (u: UnitTypeDef, k: number, d: -1 | 1) => {
    const list = [...u.vehicles];
    const [x] = list.splice(k, 1);
    list.splice(k + d, 0, x);
    return list;
  };

  const save = () =>
    action.run(async () => {
      const user = requirePermission('catalog.manage');
      const next = await catalogRepo.save(draft, user.name);
      setDraft(next);
      data.reload();
      setSaved('Číselník je uložený.');
    });

  return (
    <Shell title="Vozidlá a jednotky">
      <p className="subjectLine">
        Typové označenia vozidiel od výrobcu a zloženie jednotiek. Pri novej súprave sa podľa radu jednotky predvyplnia jej vozidlá.
        Podľa predpony kódu sa protokol zaradí k vozidlu (napr. 660.8-300.E.01 → HV5). Vozidlo bez predpony (napr. iné číslovanie
        protokolov) sa protokolu nastaví ručne v editore.
      </p>
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      {saved && <Notice>{saved}</Notice>}

      <section className="form catalogSection">
        <h2>Typy vozidiel</h2>
        <table className="catalogTable">
          <thead>
            <tr>
              <th>Označenie</th>
              <th>Druh vozidla</th>
              <th>Predpona kódu protokolov</th>
              <th>V jednotkách</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {draft.vehicleTypes.map((v, i) => (
              <tr key={i}>
                <td>
                  <input aria-label="Označenie" value={v.code} placeholder="napr. EPV671" onChange={(e) => setVehicle(i, { code: e.target.value.toUpperCase() })} />
                </td>
                <td>
                  <input aria-label="Druh vozidla" value={v.name} placeholder="napr. Hnací vozeň" onChange={(e) => setVehicle(i, { name: e.target.value })} />
                </td>
                <td>
                  <input
                    aria-label="Predpona kódu protokolov"
                    value={v.codePrefix || ''}
                    placeholder="napr. 660.8 (nepovinné)"
                    onChange={(e) => setVehicle(i, { codePrefix: e.target.value })}
                  />
                </td>
                <td>
                  <small>{draft.unitTypes.filter((u) => u.vehicles.includes(v.code)).map((u) => u.series).join(', ') || '—'}</small>
                </td>
                <td>
                  <button type="button" className="danger small" onClick={() => removeVehicle(i)}>
                    Odstrániť
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setDraft({ ...draft, vehicleTypes: [...draft.vehicleTypes, { code: '', name: '' }] });
            setSaved('');
          }}
        >
          + Typ vozidla
        </button>
      </section>

      <section className="form catalogSection">
        <h2>Jednotky (rady) a ich zloženie</h2>
        <p className="subjectLine">Vozidlá v poradí, ako idú v jednotke. Samostatné vozidlo = jednotka s jedným vozidlom.</p>
        <div className="unitCards">
          {draft.unitTypes.map((u, i) => (
            <div className="unitCard" key={i}>
              <div className="unitHead">
                <label>
                  Rad
                  <input value={u.series} placeholder="napr. 671" onChange={(e) => setUnit(i, { series: e.target.value })} />
                </label>
                <label className="wide">
                  Názov
                  <input value={u.name || ''} placeholder="napr. Elektrická jednotka 671" onChange={(e) => setUnit(i, { name: e.target.value })} />
                </label>
              </div>
              <div className="unitVehicles">
                {u.vehicles.map((code, k) => (
                  <span className="unitVehicle" key={`${code}-${k}`}>
                    <button type="button" className="linkButton" disabled={k === 0} aria-label="Vľavo" onClick={() => setUnit(i, { vehicles: moveInUnit(u, k, -1) })}>
                      ‹
                    </button>
                    <b>{code}</b>
                    <button
                      type="button"
                      className="linkButton"
                      disabled={k === u.vehicles.length - 1}
                      aria-label="Vpravo"
                      onClick={() => setUnit(i, { vehicles: moveInUnit(u, k, 1) })}
                    >
                      ›
                    </button>
                    <button type="button" className="linkButton" aria-label={`Odobrať ${code}`} onClick={() => setUnit(i, { vehicles: u.vehicles.filter((_, j) => j !== k) })}>
                      ×
                    </button>
                  </span>
                ))}
                <select
                  value=""
                  aria-label="Pridať vozidlo do jednotky"
                  onChange={(e) => e.target.value && setUnit(i, { vehicles: [...u.vehicles, e.target.value] })}
                >
                  <option value="">+ pridať vozidlo</option>
                  {codes
                    .filter((c) => !u.vehicles.includes(c))
                    .map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                </select>
              </div>
              <button
                type="button"
                className="danger small"
                onClick={() => {
                  if (!window.confirm(`Odstrániť jednotku ${u.series || ''} z číselníka? Existujúce súpravy sa nezmenia.`)) return;
                  setDraft({ ...draft, unitTypes: draft.unitTypes.filter((_, j) => j !== i) });
                  setSaved('');
                }}
              >
                Odstrániť jednotku
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setDraft({ ...draft, unitTypes: [...draft.unitTypes, { series: '', vehicles: [] }] });
            setSaved('');
          }}
        >
          + Jednotka / samostatné vozidlo
        </button>
      </section>

      {dirty && problems.length > 0 && (
        <div className="error">
          {problems.map((p) => (
            <div key={p}>{p}</div>
          ))}
        </div>
      )}
      <div className="actions">
        <button type="button" className="secondary" disabled={!dirty || action.busy} onClick={() => data.data && setDraft(data.data)}>
          Zrušiť zmeny
        </button>
        <button type="button" disabled={!dirty || action.busy || problems.length > 0} onClick={save}>
          {action.busy ? 'Ukladám…' : 'Uložiť číselník'}
        </button>
      </div>
    </Shell>
  );
}
