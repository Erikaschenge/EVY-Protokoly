import type { ProtocolCategory } from '../types';

/** Kto schvaľuje protokoly kategórie: nastavenie admina, inak vstupné (názov „Vstup…“) majster, ostatné kontrolór TK. */
export const categoryApprover = (c: Pick<ProtocolCategory, 'name' | 'approver'>): 'tk' | 'foreman' =>
  c.approver ?? (/^vstup/i.test(c.name.trim()) ? 'foreman' : 'tk');
