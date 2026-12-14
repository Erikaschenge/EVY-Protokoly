import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { Checks, ErrorBox, Select } from '../components/ui';
import { dictionaries as d } from '../dictionaries';
import { getCatalog, unitTypeOf, vehicleTypeOf } from '../lib/catalog';
import { useAction, useCatalog } from '../lib/hooks';
import { now, uid } from '../lib/ids';
import { can } from '../lib/permissions';
import { requirePermission, useSession } from '../lib/session';
import { trainsetRepo } from '../repository';
import type { Trainset, VehicleCatalog, VehicleIdentity } from '../types';

export function validateSet(s: Pick<Trainset, 'name' | 'customer' | 'orderNumber' | 'vehicles'>): string {
  const missing: string[] = [];
  if (!s.name.trim()) missing.push('označenie súpravy');
  if (!s.orderNumber.trim()) missing.push('číslo zákazky');
  if (!s.customer.trim()) missing.push('zákazníka');
  const badVehicles = s.vehicles.filter((v) => !v.roleCode.trim() || !v.serialNumber.trim() || !v.uic.trim() || !(v.reportNumber || '').trim());
  if (badVehicles.length)
    missing.push(`označenie, výrobné číslo, UIC a číslo hlásenia vozidiel (${badVehicles.map((v) => v.roleCode || v.label).join(', ')})`);
  const codes = s.vehicles.map((v) => v.roleCode.trim().toUpperCase()).filter(Boolean);
  const dup = codes.filter((c, i) => codes.indexOf(c) !== i);
  const parts = missing.length ? [`Vyplňte ${missing.join(', ')}.`] : [];
  if (dup.length) parts.push(`Označenie vozidla sa opakuje: ${[...new Set(dup)].join(', ')}.`);
  return parts.join(' ');
}

/** Nové vozidlo súpravy podľa typu z číselníka. */
const vehicleOfType = (code: string, catalog: VehicleCatalog): VehicleIdentity => ({
  id: uid(),
  roleCode: code,
  label: code,
  vehicleType: vehicleTypeOf(code, catalog)?.name || '',
  series: code,
  serialNumber: '',
  uic: '',
});

/** Vozidlá jednotky podľa radu z číselníka (napr. 661 = HV5, VV5, HV6). */
const unitVehicles = (series: string, catalog: VehicleCatalog): VehicleIdentity[] =>
  (unitTypeOf(series, catalog)?.vehicles || []).map((code) => vehicleOfType(code, catalog));

export function NewSet() {
  const n = useNavigate();
  const me = useSession();
  const catalog = useCatalog();
  const stamp = now();
  const [s, setS] = useState<Trainset>(() => {
    const first = getCatalog().unitTypes[0]?.series || '';
    return {
      id: uid(),
      name: '',
      customer: '',
      orderNumber: '',
      orderTypes: [],
      orderScopes: [],
      ecmF2: '',
      series: first,
      status: 'active',
      vehicles: unitVehicles(first, getCatalog()),
      protocolIndex: {},
      createdAt: stamp,
      updatedAt: stamp,
    };
  });
  const action = useAction();
  const vehicle = (id: string, p: Partial<VehicleIdentity>) => setS({ ...s, vehicles: s.vehicles.map((v) => (v.id === id ? { ...v, ...p } : v)) });
  const unitLabel = (series: string) => {
    const u = unitTypeOf(series, catalog);
    return u?.name ? `${u.series} – ${u.name}` : series;
  };

  // Protokoly do súpravy pridávajú majstri v jej detaile – PM zakladá len zákazku a vozidlá.
  const save = () =>
    action.run(async () => {
      requirePermission('set.manage');
      const problem = validateSet(s);
      if (problem) throw new Error(problem);
      if (!s.vehicles.length) throw new Error('Súprava musí mať aspoň jedno vozidlo.');
      await trainsetRepo.create({ ...s, updatedAt: now() }, []);
      n(`/sets/${s.id}`, { replace: true });
    });

  return (
    <Shell title="Nová zákazka / súprava">
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      <div className="form grid2">
        <label>
          Označenie súpravy
          <input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} placeholder="napr. 660-008" />
        </label>
        <label>
          Číslo zákazky
          <input value={s.orderNumber} onChange={(e) => setS({ ...s, orderNumber: e.target.value })} />
        </label>
        <Select label="Zákazník" value={s.customer} set={(x) => setS({ ...s, customer: x })} options={d.customers} />
        <label>
          Jednotka (rad)
          <select
            value={s.series}
            onChange={(e) => {
              const x = e.target.value;
              // Vozidlá podľa zloženia jednotky; už zadané údaje vozidiel rovnakého označenia sa zachovajú.
              const next = unitVehicles(x, catalog).map((nv) => s.vehicles.find((v) => v.roleCode === nv.roleCode) || nv);
              setS({ ...s, series: x, vehicles: next });
            }}
          >
            <option value="">Vyberte</option>
            {catalog.unitTypes.map((u) => (
              <option key={u.series} value={u.series}>
                {unitLabel(u.series)} ({u.vehicles.join(', ')})
              </option>
            ))}
          </select>
          {can(me, 'catalog.manage') && (
            <small>
              Iná jednotka alebo vozidlo? Doplňte ich v <Link to="/catalog">Vozidlá a jednotky</Link>.
            </small>
          )}
        </label>
        <Checks label="Druh zákazky" values={d.orderTypes} selected={s.orderTypes} set={(x) => setS({ ...s, orderTypes: x })} />
        <Checks label="Rozsah zákazky" values={d.orderScopes} selected={s.orderScopes} set={(x) => setS({ ...s, orderScopes: x })} />
        <Select label="ECM F2" value={s.ecmF2} set={(x) => setS({ ...s, ecmF2: x })} options={d.ecmF2} />
      </div>
      <h2>Vozidlá súpravy</h2>
      <p className="subjectLine">
        Vozidlá sa predvyplnia podľa jednotky; vozidlo sa dá odobrať alebo pridať. Protokoly do súpravy pridávajú majstri v jej detaile.
      </p>
      <div className="vehicleGrid">
        {s.vehicles.map((v) => (
          <section key={v.id}>
            <h3>
              {v.roleCode}
              {v.vehicleType && <small> • {v.vehicleType}</small>}
            </h3>
            <label>
              Výrobné číslo
              <input value={v.serialNumber} onChange={(e) => vehicle(v.id, { serialNumber: e.target.value })} />
            </label>
            <label>
              UIC
              <input value={v.uic} onChange={(e) => vehicle(v.id, { uic: e.target.value })} />
            </label>
            <label>
              Číslo hlásenia
              <input value={v.reportNumber || ''} onChange={(e) => vehicle(v.id, { reportNumber: e.target.value })} />
            </label>
            <label>
              Číslo protokolu <small>(nepovinné)</small>
              <input value={v.protocolNumber || ''} onChange={(e) => vehicle(v.id, { protocolNumber: e.target.value })} />
            </label>
            <button type="button" className="danger small" onClick={() => setS({ ...s, vehicles: s.vehicles.filter((x) => x.id !== v.id) })}>
              Odobrať vozidlo
            </button>
          </section>
        ))}
      </div>
      <div className="toolbar">
        <select
          value=""
          aria-label="Pridať vozidlo"
          className="addVehicleSelect"
          onChange={(e) => e.target.value && setS({ ...s, vehicles: [...s.vehicles, vehicleOfType(e.target.value, catalog)] })}
        >
          <option value="">+ Pridať vozidlo…</option>
          {catalog.vehicleTypes
            .filter((t) => !s.vehicles.some((v) => v.roleCode === t.code))
            .map((t) => (
              <option key={t.code} value={t.code}>
                {t.code}
                {t.name ? ` – ${t.name}` : ''}
              </option>
            ))}
        </select>
      </div>
      <div className="actions">
        <button type="button" className="secondary" onClick={() => n('/')}>
          Zrušiť
        </button>
        <button type="button" onClick={save} disabled={action.busy}>
          {action.busy ? 'Vytváram…' : 'Vytvoriť súpravu'}
        </button>
      </div>
    </Shell>
  );
}
