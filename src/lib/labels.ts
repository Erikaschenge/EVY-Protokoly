import type { FindingPriority, FindingStatus, ProtocolStatus } from '../types';

export const FINDING_STATUS_LABEL: Record<FindingStatus, string> = {
  new: 'Nové',
  assigned: 'Pridelené',
  fixed: 'Odstránené pracovníkom',
  rejected: 'Vrátené na opravu',
  closed: 'Uzatvorené',
};
export const PRIORITY_LABEL: Record<FindingPriority, string> = { critical: 'Kritická', high: 'Vysoká', medium: 'Stredná', low: 'Nízka' };
export const PROTOCOL_STATUS_LABEL: Record<ProtocolStatus, string> = {
  not_started: 'Nezačatý',
  in_progress: 'Rozpracovaný',
  review: 'Odovzdaný na kontrolu',
  closed: 'Uzatvorený',
};
export const FINDING_CATEGORIES = [
  'Interiér',
  'Exteriér',
  'Podvozok',
  'Brzdy',
  'Elektrická výzbroj',
  'Klimatizácia',
  'Dvere',
  'WC',
  'Stanovište',
  'Dokumentácia',
  'Iné',
];
export const isFindingDone = (s: FindingStatus | 'verified') => s === 'closed' || s === 'verified';
export const APPROVAL_LABEL = { none: 'Bez schválenia TK', protocol: 'Schvaľuje kontrolór TK', points: 'Kontrolné body TK' } as const;
