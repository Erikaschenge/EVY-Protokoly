import type { AppUser, Finding, Trainset } from '../types';
import { PRIORITY_LABEL } from './labels';
import { can, inMyGroups } from './permissions';

export type TaskKind = 'fix' | 'assign' | 'verify' | 'approve' | 'returned' | 'spot';
export type Task = { kind: TaskKind; title: string; detail: string; link: string };

export const TASK_SECTION: Record<TaskKind, string> = {
  fix: 'Opraviť pridelené chyby',
  returned: 'Doplniť protokoly vrátené kontrolórom',
  assign: 'Prideliť nové chyby',
  verify: 'Potvrdiť odstránenie chýb',
  approve: 'Schváliť protokoly',
  spot: 'Výberová kontrola počas skúšky',
};

/** Úlohy používateľa podľa jeho roly a pracovných skupín. */
export function tasksFor(user: AppUser | null | undefined, sets: Trainset[], findings: Finding[]): Task[] {
  if (!user) return [];
  const tasks: Task[] = [];
  const setName = (id: string) => sets.find((s) => s.id === id)?.name || 'Neznáma súprava';
  const findingTask = (kind: TaskKind, f: Finding): Task => ({
    kind,
    title: `${f.number} – ${f.location}`,
    detail: `${setName(f.trainsetId)} • ${PRIORITY_LABEL[f.priority]}${f.status === 'rejected' ? ' • vrátené na opravu' : ''}`,
    link: `/findings/${f.id}`,
  });
  if (can(user, 'finding.fix'))
    for (const f of findings) if (f.assignedTo === user.id && (f.status === 'assigned' || f.status === 'rejected')) tasks.push(findingTask('fix', f));
  if (can(user, 'finding.assign'))
    for (const f of findings) if (f.status === 'new' && inMyGroups(user, f.groupId)) tasks.push(findingTask('assign', f));
  if (can(user, 'finding.verify'))
    for (const f of findings) if (f.status === 'fixed' && inMyGroups(user, f.groupId)) tasks.push(findingTask('verify', f));
  for (const s of sets) {
    for (const p of Object.values(s.protocolIndex)) {
      const vehicle = s.vehicles.find((v) => v.id === p.vehicleId);
      const base = {
        title: `${p.templateName}${p.protocolNumber ? ` č. ${p.protocolNumber}` : ''}`,
        detail: `${s.name} • ${vehicle ? vehicle.roleCode || vehicle.label : 'celá jednotka'}`,
        link: `/sets/${s.id}/protocol/${p.id}`,
      };
      if (can(user, 'protocol.approve') && p.status === 'review' && inMyGroups(user, p.groupId)) tasks.push({ kind: 'approve', ...base });
      if (can(user, 'protocol.fill') && p.returned && inMyGroups(user, p.groupId)) tasks.push({ kind: 'returned', ...base });
      if (can(user, 'protocol.spotcheck') && p.spotCheckPending && inMyGroups(user, p.groupId)) tasks.push({ kind: 'spot', ...base });
    }
  }
  return tasks;
}
