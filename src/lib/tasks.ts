import type { AppUser, Finding, Trainset } from '../types';
import { PRIORITY_LABEL } from './labels';
import { can, inMyGroups } from './permissions';
import { isAssignedTo, nokBlocks, unassignedGroups } from './protocolLogic';

export type TaskKind = 'mine' | 'fix' | 'assign' | 'verify' | 'approve' | 'confirm' | 'returned' | 'spot' | 'unassigned' | 'repeat';
/** `search` = ďalšie hľadateľné údaje (č. nálepky, kategória chyby, kód protokolu…), nezobrazujú sa. */
export type Task = { kind: TaskKind; title: string; detail: string; link: string; search?: string };

export const TASK_SECTION: Record<TaskKind, string> = {
  mine: 'Moje pridelené protokoly',
  fix: 'Opraviť pridelené chyby',
  returned: 'Doplniť protokoly vrátené kontrolórom',
  assign: 'Prideliť nové chyby',
  verify: 'Potvrdiť odstránenie chýb',
  approve: 'Schváliť protokoly',
  confirm: 'Potvrdiť vyplnené protokoly (majster)',
  spot: 'Výberová kontrola počas skúšky',
  unassigned: 'Prideliť protokoly pracovníkom',
  repeat: 'Zopakovať skúšku (NOK v protokole, kde nie je prípustný)',
};

/** Úlohy používateľa podľa jeho roly a pracovných skupín. */
export function tasksFor(user: AppUser | null | undefined, sets: Trainset[], findings: Finding[]): Task[] {
  // Administrátor úlohy z procesu nemá (má všetky oprávnenia, úlohy by sa mu zbierali zo všetkých rolí).
  if (!user || user.role === 'admin') return [];
  const tasks: Task[] = [];
  const setName = (id: string) => sets.find((s) => s.id === id)?.name || 'Neznáma súprava';
  const findingTask = (kind: TaskKind, f: Finding): Task => ({
    kind,
    title: `${f.number} – ${f.location}`,
    detail: `${setName(f.trainsetId)} • ${PRIORITY_LABEL[f.priority]}${f.status === 'rejected' ? ' • vrátené na opravu' : ''}`,
    link: `/findings/${f.id}`,
    search: `${f.labelNumber || ''} ${f.category || ''} ${f.description || ''} ${f.assignedToName || ''}`,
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
        search: `${p.templateCode} ${p.reportNumber || ''} ${p.protocolType || ''} ${s.orderNumber} ${vehicle?.serialNumber || ''} ${vehicle?.uic || ''}`,
      };
      const mineGroup = inMyGroups(user, p.groupIds || p.groupId);
      const open = p.status !== 'closed' && p.status !== 'review';
      if (open && isAssignedTo(p, user.id)) tasks.push({ kind: 'mine', ...base });
      // Majster: protokol, kde jeho skupina ešte nemá prideleného pracovníka (každý majster za svoje skupiny).
      const missing = p.pointGroups?.length ? unassignedGroups(p) : p.assignees?.length ? [] : [p.groupId || ''];
      const mineMissing = missing.filter((g) => (g ? !!user.groupIds?.includes(g) : mineGroup));
      if (can(user, 'protocol.assign') && open && !p.templateMissing && mineMissing.length && user.groupIds?.length)
        tasks.push({ kind: 'unassigned', ...base });
      if (can(user, 'protocol.add') && nokBlocks(p) && p.status === 'closed' && mineGroup) tasks.push({ kind: 'repeat', ...base });
      if (can(user, 'protocol.approve') && p.status === 'review' && p.approval !== 'foreman' && inMyGroups(user, p.groupIds || p.groupId))
        tasks.push({ kind: 'approve', ...base });
      if (can(user, 'protocol.confirm') && p.status === 'review' && p.approval === 'foreman' && mineGroup) tasks.push({ kind: 'confirm', ...base });
      // Vrátený protokol: pridelenému pracovníkovi (nepridelený – skupine).
      if (can(user, 'protocol.fill') && p.returned && (p.assignees?.length ? isAssignedTo(p, user.id) : inMyGroups(user, p.groupIds || p.groupId)))
        tasks.push({ kind: 'returned', ...base });
      if (can(user, 'protocol.spotcheck') && p.spotCheckPending && inMyGroups(user, p.groupIds || p.groupId)) tasks.push({ kind: 'spot', ...base });
    }
  }
  return tasks;
}
