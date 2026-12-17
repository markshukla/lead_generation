/** Table header background matching corely slate-50 surface. */
export const TABLE_HEADER_BG_CLASS = 'bg-[var(--surface-muted)]';

/** Bottom border under header row. */
export const TABLE_HEADER_BORDER_CLASS = 'border-b border-[var(--border)]';

/** Sticky positioning for scrollable data tables. */
export const TABLE_HEADER_STICKY_CLASS = 'sticky top-0 z-10';

/** Full `<thead>` class for standard sticky list tables. */
export const TABLE_HEADER_CLASS = `${TABLE_HEADER_STICKY_CLASS} ${TABLE_HEADER_BG_CLASS}`;

/** Shared list/table header cell styling (Candidates, Jobs, Clients, Bench Pool). */
export const TABLE_HEAD_CELL_CLASS =
    'px-3 py-2.5 text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide whitespace-nowrap bg-[var(--surface-muted)]';

/** Compact header cell for dense tables (e.g. Short Listed modal). */
export const TABLE_HEAD_CELL_COMPACT_CLASS =
    'bg-[var(--surface-muted)] px-1 py-2 text-center text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] align-middle whitespace-nowrap';

export const TABLE_ACTIONS_HEAD_CLASS =
    'text-right min-w-[140px] pr-3 sticky right-0 top-0 z-30 border-l border-[var(--border)] bg-[var(--surface-muted)] shadow-[-8px_0_18px_-8px_rgba(15,23,42,0.08)]';

export const TABLE_ACTIONS_CELL_CLASS =
    'pr-3 pl-2 py-3 whitespace-nowrap sticky right-0 z-20 border-l border-[var(--border-subtle)] shadow-[-8px_0_18px_-8px_rgba(15,23,42,0.06)] bg-[var(--surface)] group-hover:bg-[var(--surface-muted)]';
