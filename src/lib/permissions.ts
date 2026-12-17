import type { AppUser, Role } from '../types';

export const ROLE_LABEL: Record<Role, string> = {
  worker: 'Pracovník',
  foreman: 'Majster',
  head_foreman: 'Hlavný majster',
  inspector: 'Kontrolór TK',
  project_manager: 'Projektový manažér',
  tpv: 'Pracovník TPV',
  admin: 'Administrátor',
};
export const ROLES = Object.keys(ROLE_LABEL) as Role[];

export type Permission =
  | 'protocol.fill'
  | 'protocol.close'
  | 'protocol.reopen'
  | 'protocol.add'
  | 'protocol.delete'
  | 'protocol.deleteUnstarted'
  | 'protocol.approve'
  | 'protocol.spotcheck'
  | 'protocol.assign'
  | 'protocol.confirm'
  | 'set.manage'
  | 'set.delete'
  | 'catalog.manage'
  | 'template.manage'
  | 'finding.create'
  | 'finding.fix'
  | 'finding.assign'
  | 'finding.verify'
  | 'finding.edit'
  | 'finding.assess'
  | 'finding.delete'
  | 'traveler.view'
  | 'reports.export'
  | 'readiness.view'
  | 'groups.all'
  | 'users.manage';

export const PERMISSION_LABEL: Record<Permission, string> = {
  'protocol.fill': 'Vypĺňať protokoly',
  'protocol.close': 'Uzatvárať protokoly',
  'protocol.reopen': 'Znovu otvárať uzatvorené protokoly',
  'protocol.add': 'Pridávať protokoly do súpravy',
  'protocol.delete': 'Odstraňovať protokoly',
  'protocol.deleteUnstarted': 'Odstraňovať nezačaté protokoly svojej skupiny',
  'protocol.approve': 'Schvaľovať protokoly a kontrolné body TK (doklad kontroloval)',
  'protocol.spotcheck': 'Výberová kontrola počas skúšky (skúšku kontroloval)',
  'protocol.assign': 'Prideľovať protokoly pracovníkom svojej skupiny',
  'protocol.confirm': 'Potvrdzovať protokoly bez TK (napr. vstupné kontroly)',
  'set.manage': 'Zakladať a upravovať zákazky a súpravy',
  'set.delete': 'Odstraňovať zákazky',
  'catalog.manage': 'Spravovať číselník typov vozidiel a jednotiek',
  'template.manage': 'Spravovať šablóny, sprievodky a balíky',
  'finding.create': 'Nahlasovať chyby',
  'finding.fix': 'Opravovať chyby (popis opravy, fotky)',
  'finding.assign': 'Prideľovať opravy chýb',
  'finding.verify': 'Potvrdiť odstránenie chyby / vrátiť na opravu',
  'finding.edit': 'Upravovať údaje chýb',
  'finding.assess': 'Technické posúdenie a návrh riešenia',
  'finding.delete': 'Odstraňovať chyby',
  'traveler.view': 'Otvárať sprievodky opravy (čo smie potvrdzovať, sa nastavuje pri používateľovi)',
  'reports.export': 'Sťahovať reporty',
  'readiness.view': 'Vidieť pripravenosť súprav na odovzdanie',
  'groups.all': 'Vidieť všetky pracovné skupiny',
  'users.manage': 'Spravovať používateľov a roly',
};

const WORKER: Permission[] = ['protocol.fill', 'protocol.close', 'finding.create', 'finding.fix'];
const FOREMAN: Permission[] = [...WORKER, 'traveler.view', 'protocol.reopen', 'protocol.add', 'protocol.assign', 'protocol.confirm', 'protocol.deleteUnstarted', 'finding.assign', 'finding.edit'];
const HEAD_FOREMAN: Permission[] = [...FOREMAN, 'protocol.delete', 'finding.delete', 'reports.export', 'readiness.view', 'groups.all'];

/** Matica oprávnení. Zmena oprávnení je len úprava tohto zoznamu. */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  worker: WORKER,
  foreman: FOREMAN,
  head_foreman: HEAD_FOREMAN,
  inspector: ['finding.create', 'finding.verify', 'protocol.approve', 'protocol.spotcheck', 'traveler.view', 'groups.all'],
  project_manager: ['set.manage', 'set.delete', 'catalog.manage', 'finding.create', 'reports.export', 'readiness.view', 'traveler.view', 'groups.all'],
  tpv: [
    'traveler.view',
    'protocol.add',
    'protocol.delete',
    'template.manage',
    'finding.create',
    'finding.edit',
    'finding.assess',
    'reports.export',
    'groups.all',
  ],
  admin: Object.keys(PERMISSION_LABEL) as Permission[],
};

export function can(user: AppUser | null | undefined, permission: Permission): boolean {
  return !!user && user.active && !!ROLE_PERMISSIONS[user.role]?.includes(permission);
}

/** Vidí používateľ všetky pracovné skupiny? Používateľ bez priradenej skupiny vidí všetko. */
export function seesAllGroups(user: AppUser | null | undefined): boolean {
  return can(user, 'groups.all') || !user?.groupIds?.length;
}

/** Patrí záznam s danou skupinou do pohľadu používateľa? Záznam bez skupiny vidí každý. */
export function inMyGroups(user: AppUser | null | undefined, groupId: string | string[] | undefined): boolean {
  const ids = (Array.isArray(groupId) ? groupId : [groupId]).filter(Boolean) as string[];
  return !ids.length || seesAllGroups(user) || ids.some((g) => !!user?.groupIds?.includes(g));
}

/** Roly, ktorým možno prideliť opravu chyby. */
export const ASSIGNABLE_ROLES: Role[] = ['worker', 'foreman', 'head_foreman'];
