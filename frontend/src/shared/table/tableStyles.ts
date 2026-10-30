/** Violet table header background (#FAF5FF). */
export const TABLE_HEADER_BG_CLASS = 'bg-violet-50';

/** Bottom border under header row (1px solid #E9D5FF). */
export const TABLE_HEADER_BORDER_CLASS = 'border-b border-violet-200';

/** Sticky positioning for scrollable data tables. */
export const TABLE_HEADER_STICKY_CLASS = 'sticky top-0 z-10';

/** Full `<thead>` class for standard sticky list tables. */
export const TABLE_HEADER_CLASS = `${TABLE_HEADER_STICKY_CLASS} ${TABLE_HEADER_BG_CLASS}`;

/** Shared list/table header cell styling (Candidates, Jobs, Clients, Bench Pool). */
export const TABLE_HEAD_CELL_CLASS =
    'px-4 py-3 text-sm font-semibold text-blue-700 uppercase tracking-wide whitespace-nowrap bg-violet-50';

/** Compact header cell for dense tables (e.g. Short Listed modal). */
export const TABLE_HEAD_CELL_COMPACT_CLASS =
    'bg-violet-50 px-0.5 py-2 text-center text-[10px] font-semibold uppercase tracking-wider text-blue-700 align-middle whitespace-nowrap';

export const TABLE_ACTIONS_HEAD_CLASS =
    'text-right min-w-[140px] pr-3 sticky right-0 top-0 z-30 border-l border-gray-200 bg-violet-50 shadow-[-8px_0_18px_-8px_rgba(0,0,0,0.12)]';

export const TABLE_ACTIONS_CELL_CLASS =
    'pr-3 pl-2 py-3.5 whitespace-nowrap sticky right-0 z-20 border-l border-gray-100 shadow-[-8px_0_18px_-8px_rgba(0,0,0,0.1)] bg-white group-hover:bg-purple-50/50';
