import type { AppUser, Finding, Trainset } from '../types';
import { PRIORITY_LABEL } from './labels';
import { can, inMyGroups } from './permissions';
import { nokBlocks } from './protocolLogic';

export type TaskKind = 'mine' | 'fix' | 'assign' | 'verify' | 'approve' | 'returned' | 'spot' | 'unassigned' | 'repeat';
export type Task = { kind: TaskKind; title: string; detail: string; link: string };

export const TASK_SECTION: Record<TaskKind, string> = {
  mine: 'Moje pridelené protokoly',
  fix: 'Opraviť pridelené chyby',
  returned: 'Doplniť protokoly vrátené kontrolórom',
  assign: 'Prideliť nové chyby',
  verify: 'Potvrdiť odstránenie chýb',
  approve: 'Schváliť protokoly',
  spot: 'Výberová kontrola počas skúšky',
  unassigned: 'Prideliť protokoly pracovníkom',
  repeat: 'Zopakovať skúšku (NOK v protokole, kde nie je prípustný)',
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
      const mineGroup = inMyGroups(user, p.groupIds || p.groupId);
      const open = p.status !== 'closed' && p.status !== 'review';
      if (open && p.assignees?.some((a) => a.id === user.id)) tasks.push({ kind: 'mine', ...base });
      if (can(user, 'protocol.assign') && open && !p.assignees?.length && !p.templateMissing && mineGroup && user.groupIds?.length)
        tasks.push({ kind: 'unassigned', ...base });
      if (can(user, 'protocol.add') && nokBlocks(p) && p.status === 'closed' && mineGroup) tasks.push({ kind: 'repeat', ...base });
      if (can(user, 'protocol.approve') && p.status === 'review' && inMyGroups(user, p.groupIds || p.groupId)) tasks.push({ kind: 'approve', ...base });
      if (can(user, 'protocol.fill') && p.returned && inMyGroups(user, p.groupIds || p.groupId)) tasks.push({ kind: 'returned', ...base });
      if (can(user, 'protocol.spotcheck') && p.spotCheckPending && inMyGroups(user, p.groupIds || p.groupId)) tasks.push({ kind: 'spot', ...base });
    }
  }
  return tasks;
}
