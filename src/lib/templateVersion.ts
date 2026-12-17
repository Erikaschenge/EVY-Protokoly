import type { Template } from '../types';

/** Ďalšia verzia šablóny: celé čísla 1, 2, 3… (z „1.0“ alebo „01“ sa vezme celá časť). */
export function nextVersion(v: string | undefined): string {
  const n = parseInt(String(v ?? '').trim(), 10);
  return String(Number.isFinite(n) && n > 0 ? n + 1 : 2);
}

/** JSON s usporiadanými kľúčmi a bez prázdnych hodnôt – na porovnanie obsahu nezávisle od poradia polí. */
function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x === undefined || x === null || x === '') continue;
      out[k] = stable(x);
    }
    return out;
  }
  return v;
}

/** Obsah šablóny bez údajov, ktoré mení samotné uloženie (verzia, poznámka, dátum účinnosti, stav, kto/kedy). */
export function templateContent(t: Template): string {
  const { updatedAt: _u, updatedBy: _b, version: _v, changeNote: _c, status: _s, ...rest } = t as Template & { updatedBy?: string };
  const header = { ...rest.header, templateEffectiveDate: undefined };
  return JSON.stringify(stable({ ...rest, header }));
}

/** Zmenil sa obsah šablóny oproti uloženej? */
export const contentChanged = (stored: Template, edited: Template) => templateContent(stored) !== templateContent(edited);

/** Vyžaduje uloženie novú verziu? Len zmena obsahu šablóny, ktorá je už aktívna (návrh sa ukladá bez zvýšenia). */
export const needsNewVersion = (stored: Template | undefined, edited: Template) =>
  !!stored && stored.status === 'active' && contentChanged(stored, edited);
