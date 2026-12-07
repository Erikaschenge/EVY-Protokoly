import type { FieldDef, TableDef } from '../types';

export type Block =
  | { kind: 'info'; field: FieldDef }
  | { kind: 'table'; table: TableDef | undefined; tableId: string; rows: FieldDef[] }
  | { kind: 'field'; field: FieldDef };

/** Zoskupí po sebe idúce riadky tej istej tabuľky do jedného bloku (pre obrazovku aj tlač). */
export function toBlocks(fields: FieldDef[]): Block[] {
  const blocks: Block[] = [];
  for (const f of fields) {
    const last = blocks[blocks.length - 1];
    if (f.type === 'table_row') {
      if (last?.kind === 'table' && last.tableId === f.tableId && last.rows[0].section === f.section) last.rows.push(f);
      else blocks.push({ kind: 'table', table: f.table, tableId: f.tableId || '', rows: [f] });
    } else if (f.type === 'info') blocks.push({ kind: 'info', field: f });
    else blocks.push({ kind: 'field', field: f });
  }
  return blocks;
}
