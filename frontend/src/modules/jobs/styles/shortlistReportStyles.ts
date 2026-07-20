import type { PrintPageConfig } from '@/shared/print/types';

export const SHORTLIST_REPORT_PAGE_CONFIG: PrintPageConfig = {
    size: 'A4',
    orientation: 'landscape',
    marginMm: {
        top: 10,
        right: 12,
        bottom: 14,
        left: 12,
    },
};

/** Domain-specific styles for the shortlist status report sheet. */
export const SHORTLIST_REPORT_STYLES = `
.shortlist-report-sheet,
.shortlist-report-sheet * {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
}

.shortlist-report-sheet {
    background: #fff;
    color: #0f172a;
    font-size: 0.8125rem;
    line-height: 1.35;
    padding: 0;
}

.shortlist-report-text-wrap {
    overflow-wrap: anywhere;
    word-break: break-word;
    min-width: 0;
    hyphens: auto;
}

/* ── Header ── */
.shortlist-report-header {
    margin-bottom: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid #e2e8f0;
}

.shortlist-report-title-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 10px;
}

.shortlist-report-title-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: #f3e8ff;
    border: 1px solid #e9d5ff;
    color: #6d28d9;
    flex-shrink: 0;
}

.shortlist-report-title-icon-svg {
    width: 16px;
    height: 16px;
}

.shortlist-report-title {
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    margin: 0;
    color: #0f172a;
    line-height: 1.2;
}

.shortlist-report-meta {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 20px;
    padding: 8px 12px;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    background: #f8fafc;
}

.shortlist-report-meta-item {
    min-width: 0;
}

.shortlist-report-meta dt {
    margin: 0;
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #64748b;
    line-height: 1.2;
}

.shortlist-report-meta dd {
    margin: 1px 0 0;
    font-size: 0.8125rem;
    font-weight: 500;
    color: #1e293b;
    line-height: 1.3;
}

.shortlist-report-meta-highlight {
    font-weight: 700 !important;
    color: #6d28d9 !important;
}

.shortlist-report-meta-generated {
    display: flex;
    align-items: center;
    gap: 4px;
}

.shortlist-report-meta-icon {
    width: 12px;
    height: 12px;
    color: #6d28d9;
    flex-shrink: 0;
}

.shortlist-report-meta-secondary {
    color: #64748b;
    font-weight: 400;
}

/* ── KPI + Coordinator row ── */
.shortlist-report-insights {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 240px;
    gap: 10px;
    align-items: stretch;
    margin-bottom: 12px;
}

.shortlist-report-kpi-section {
    margin-bottom: 0;
    min-width: 0;
}

.shortlist-report-kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(108px, 1fr));
    gap: 8px;
    height: 100%;
    align-content: start;
}

.shortlist-report-kpi-card {
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 7px 9px;
    background: #f8fafc;
    min-width: 0;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
    transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.shortlist-report-sheet--preview .shortlist-report-kpi-card:hover {
    transform: translateY(-1px);
    box-shadow: 0 3px 8px rgba(15, 23, 42, 0.07);
}

.shortlist-report-kpi-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    flex-shrink: 0;
}

.shortlist-report-kpi-icon-svg {
    width: 13px;
    height: 13px;
}

.shortlist-report-kpi-content {
    min-width: 0;
}

.shortlist-report-kpi-count {
    display: block;
    font-size: 1.0625rem;
    font-weight: 700;
    line-height: 1.1;
    color: #0f172a;
}

.shortlist-report-kpi-label {
    display: block;
    margin-top: 1px;
    font-size: 0.5625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #64748b;
    overflow-wrap: anywhere;
    line-height: 1.15;
}

.shortlist-report-kpi-card--total { background: #f3e8ff; border-color: #e9d5ff; }
.shortlist-report-kpi-card--total .shortlist-report-kpi-icon { background: #fff; color: #6d28d9; border: 1px solid #ddd6fe; }
.shortlist-report-kpi-card--shortlisted { background: #dcfce7; border-color: #bbf7d0; }
.shortlist-report-kpi-card--shortlisted .shortlist-report-kpi-icon { background: #fff; color: #16a34a; border: 1px solid #86efac; }
.shortlist-report-kpi-card--interview { background: #dbeafe; border-color: #bfdbfe; }
.shortlist-report-kpi-card--interview .shortlist-report-kpi-icon { background: #fff; color: #2563eb; border: 1px solid #93c5fd; }
.shortlist-report-kpi-card--rejected { background: #fee2e2; border-color: #fecaca; }
.shortlist-report-kpi-card--rejected .shortlist-report-kpi-icon { background: #fff; color: #dc2626; border: 1px solid #fca5a5; }
.shortlist-report-kpi-card--new { background: #ffedd5; border-color: #fed7aa; }
.shortlist-report-kpi-card--new .shortlist-report-kpi-icon { background: #fff; color: #ea580c; border: 1px solid #fdba74; }
.shortlist-report-kpi-card--selected { background: #f3e8ff; border-color: #e9d5ff; }
.shortlist-report-kpi-card--selected .shortlist-report-kpi-icon { background: #fff; color: #6d28d9; border: 1px solid #ddd6fe; }
.shortlist-report-kpi-card--assigned { background: #eef2ff; border-color: #c7d2fe; }
.shortlist-report-kpi-card--assigned .shortlist-report-kpi-icon { background: #fff; color: #4f46e5; border: 1px solid #a5b4fc; }
.shortlist-report-kpi-card--unassigned { background: #f8fafc; border-color: #e2e8f0; }
.shortlist-report-kpi-card--unassigned .shortlist-report-kpi-icon { background: #fff; color: #64748b; border: 1px solid #cbd5e1; }

/* ── Coordinator ── */
.shortlist-report-coordinator-section {
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 8px 10px;
    background: #f8fafc;
    min-width: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
}

.shortlist-report-section-title {
    margin: 0 0 6px;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #334155;
    line-height: 1.2;
}

.shortlist-report-section-title--table {
    margin-bottom: 6px;
}

.shortlist-report-coordinator-list {
    list-style: none;
    margin: 0;
    padding: 0;
    flex: 1;
}

.shortlist-report-coordinator-item {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 0;
    font-size: 0.75rem;
    line-height: 1.25;
}

.shortlist-report-coordinator-avatar {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: 999px;
    background: #eef2ff;
    border: 1px solid #c7d2fe;
    color: #4f46e5;
    flex-shrink: 0;
}

.shortlist-report-coordinator-avatar-icon {
    width: 10px;
    height: 10px;
}

.shortlist-report-coordinator-name {
    flex: 0 1 auto;
    min-width: 0;
    color: #1e293b;
    font-weight: 500;
}

.shortlist-report-coordinator-leader {
    flex: 1 1 auto;
    min-width: 8px;
    border-bottom: 1px dotted #cbd5e1;
    margin: 0 2px;
    align-self: flex-end;
    margin-bottom: 3px;
}

.shortlist-report-coordinator-count {
    flex: 0 0 auto;
    min-width: 22px;
    padding: 1px 6px;
    border-radius: 999px;
    background: #f3e8ff;
    border: 1px solid #e9d5ff;
    font-weight: 700;
    font-size: 0.6875rem;
    color: #6d28d9;
    text-align: center;
    font-variant-numeric: tabular-nums;
}

/* ── Status chips (table) ── */
.shortlist-report-status-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    padding: 2px 7px 2px 6px;
    border-radius: 999px;
    border: 1px solid #e2e8f0;
    background: #f8fafc;
    font-size: 0.625rem;
    font-weight: 600;
    color: #334155;
    overflow-wrap: anywhere;
    word-break: break-word;
    line-height: 1.2;
}

.shortlist-report-status-chip-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    flex-shrink: 0;
    background: #94a3b8;
}

.shortlist-report-status-chip--new { background: #ffedd5; border-color: #fed7aa; color: #ea580c; }
.shortlist-report-status-chip--new .shortlist-report-status-chip-dot { background: #ea580c; }
.shortlist-report-status-chip--contacted { background: #dbeafe; border-color: #bfdbfe; color: #2563eb; }
.shortlist-report-status-chip--contacted .shortlist-report-status-chip-dot { background: #2563eb; }
.shortlist-report-status-chip--screening { background: #f3e8ff; border-color: #e9d5ff; color: #6d28d9; }
.shortlist-report-status-chip--screening .shortlist-report-status-chip-dot { background: #6d28d9; }
.shortlist-report-status-chip--shortlisted { background: #dcfce7; border-color: #bbf7d0; color: #16a34a; }
.shortlist-report-status-chip--shortlisted .shortlist-report-status-chip-dot { background: #16a34a; }
.shortlist-report-status-chip--coding { background: #dbeafe; border-color: #bfdbfe; color: #2563eb; }
.shortlist-report-status-chip--coding .shortlist-report-status-chip-dot { background: #2563eb; }
.shortlist-report-status-chip--interview { background: #dcfce7; border-color: #bbf7d0; color: #16a34a; }
.shortlist-report-status-chip--interview .shortlist-report-status-chip-dot { background: #16a34a; }
.shortlist-report-status-chip--offer { background: #dcfce7; border-color: #bbf7d0; color: #16a34a; }
.shortlist-report-status-chip--offer .shortlist-report-status-chip-dot { background: #16a34a; }
.shortlist-report-status-chip--hired { background: #dcfce7; border-color: #86efac; color: #15803d; }
.shortlist-report-status-chip--hired .shortlist-report-status-chip-dot { background: #16a34a; }
.shortlist-report-status-chip--rejected { background: #fee2e2; border-color: #fecaca; color: #dc2626; }
.shortlist-report-status-chip--rejected .shortlist-report-status-chip-dot { background: #dc2626; }
.shortlist-report-status-chip--default { background: #f8fafc; border-color: #e2e8f0; color: #475569; }
.shortlist-report-status-chip--default .shortlist-report-status-chip-dot { background: #94a3b8; }

/* ── Candidates table ── */
.shortlist-report-candidates {
    margin-bottom: 0;
}

.shortlist-report-warning {
    margin-bottom: 10px;
    border: 1px solid #fcd34d;
    background: #fffbeb;
    color: #92400e;
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 0.75rem;
    line-height: 1.3;
}

.shortlist-report-table-wrap {
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    overflow: hidden;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.shortlist-report-table {
    font-size: 0.6875rem;
    table-layout: fixed;
    width: 100%;
    border-collapse: collapse;
}

.shortlist-report-table thead {
    display: table-header-group;
}

.shortlist-report-table thead th {
    background: #f1f5f9;
    border-bottom: 1px solid #e2e8f0;
    padding: 5px 8px;
    text-align: left;
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #1e293b;
    line-height: 1.2;
}

.shortlist-report-table tbody td {
    border-bottom: 1px solid #e2e8f0;
    padding: 4px 8px;
    color: #1e293b;
    vertical-align: top;
    line-height: 1.25;
}

.shortlist-report-table tbody tr {
    break-inside: avoid;
    page-break-inside: avoid;
}

.shortlist-report-table tbody tr:nth-child(even) td {
    background: #f8fafc;
}

.shortlist-report-table tbody tr:last-child td {
    border-bottom: none;
}

.shortlist-report-table .shortlist-report-col-name { width: 22%; }
.shortlist-report-table .shortlist-report-col-status { width: 14%; }
.shortlist-report-table .shortlist-report-col-coordinator { width: 22%; }
.shortlist-report-table .shortlist-report-col-ats { width: 8%; white-space: nowrap; }
.shortlist-report-table .shortlist-report-col-phone { width: 14%; }
.shortlist-report-table .shortlist-report-col-location { width: 20%; }

.shortlist-report-sheet--preview .shortlist-report-table-wrap {
    max-height: 420px;
    overflow: auto;
}

.shortlist-report-sheet--preview .shortlist-report-table thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    box-shadow: 0 1px 0 #e2e8f0;
}

/* ── Empty state ── */
.shortlist-report-empty-state {
    border: 1px dashed #cbd5e1;
    border-radius: 8px;
    background: #f8fafc;
    padding: 24px 20px;
    text-align: center;
    margin-bottom: 12px;
}

.shortlist-report-empty-title {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 600;
    color: #334155;
}

.shortlist-report-empty-message {
    margin: 6px 0 0;
    font-size: 0.8125rem;
    color: #64748b;
}

.shortlist-report-inline-empty {
    margin: 0;
    font-size: 0.75rem;
    color: #64748b;
}

/* ── Footer (screen: in-flow; print: fixed at page bottom) ── */
.shortlist-report-footer {
    margin-top: 14px;
    padding-top: 8px;
    border-top: 1px solid #e2e8f0;
}

.shortlist-report-footer-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    font-size: 0.6875rem;
    color: #64748b;
    line-height: 1.3;
}

@media (max-width: 900px) {
    .shortlist-report-meta {
        grid-template-columns: 1fr;
    }

    .shortlist-report-insights {
        grid-template-columns: 1fr;
    }
}

@media print {
    html, body {
        height: auto !important;
        overflow: visible !important;
    }

    .shortlist-report-sheet,
    .shortlist-report-sheet * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }

    .shortlist-report-sheet {
        font-size: 8pt;
        line-height: 1.25;
        padding-bottom: 8mm;
        overflow: visible;
        height: auto;
    }

    .shortlist-report-header {
        margin-bottom: 6px;
        padding-bottom: 5px;
    }

    .shortlist-report-title-row {
        margin-bottom: 5px;
        gap: 6px;
    }

    .shortlist-report-title-icon {
        width: 22px;
        height: 22px;
        border-radius: 4px;
    }

    .shortlist-report-title-icon-svg {
        width: 12px;
        height: 12px;
    }

    .shortlist-report-title {
        font-size: 12pt;
    }

    .shortlist-report-meta {
        gap: 3px 14px;
        padding: 5px 8px;
        border-radius: 4px;
    }

    .shortlist-report-meta dt {
        font-size: 6pt;
    }

    .shortlist-report-meta dd {
        font-size: 7.5pt;
    }

    .shortlist-report-meta-icon {
        width: 9px;
        height: 9px;
    }

    .shortlist-report-insights {
        grid-template-columns: minmax(0, 1fr) 185px;
        gap: 6px;
        margin-bottom: 6px;
        break-inside: avoid;
        page-break-inside: avoid;
    }

    .shortlist-report-kpi-grid {
        grid-template-columns: repeat(auto-fit, minmax(58px, 1fr));
        gap: 3px;
    }

    .shortlist-report-kpi-card {
        padding: 3px 4px;
        gap: 3px;
        border-radius: 4px;
        box-shadow: none;
        flex-direction: column;
        align-items: flex-start;
    }

    .shortlist-report-kpi-icon {
        width: 14px;
        height: 14px;
        border-radius: 3px;
    }

    .shortlist-report-kpi-icon-svg {
        width: 8px;
        height: 8px;
    }

    .shortlist-report-kpi-count {
        font-size: 9pt;
    }

    .shortlist-report-kpi-label {
        font-size: 5pt;
        margin-top: 0;
    }

    .shortlist-report-coordinator-section {
        padding: 5px 7px;
        border-radius: 4px;
    }

    .shortlist-report-section-title,
    .shortlist-report-section-title--table {
        margin-bottom: 3px;
        font-size: 6pt;
    }

    .shortlist-report-coordinator-item {
        padding: 1px 0;
        font-size: 7pt;
    }

    .shortlist-report-coordinator-avatar {
        width: 14px;
        height: 14px;
    }

    .shortlist-report-coordinator-avatar-icon {
        width: 8px;
        height: 8px;
    }

    .shortlist-report-coordinator-count {
        font-size: 6pt;
        padding: 0 4px;
        min-width: 16px;
    }

    .shortlist-report-candidates {
        break-inside: auto;
        page-break-inside: auto;
    }

    .shortlist-report-table-wrap {
        overflow: visible;
        max-height: none;
        box-shadow: none;
        border-radius: 4px;
    }

    .shortlist-report-table {
        font-size: 7pt;
    }

    .shortlist-report-table thead th {
        padding: 3px 6px;
        font-size: 6pt;
    }

    .shortlist-report-table tbody td {
        padding: 2px 6px;
        font-size: 7pt;
    }

    .shortlist-report-status-chip {
        font-size: 6pt;
        padding: 1px 5px 1px 4px;
    }

    .shortlist-report-status-chip-dot {
        width: 4px;
        height: 4px;
    }

    .shortlist-report-sheet--preview .shortlist-report-table thead th {
        position: static;
        box-shadow: none;
    }

    .shortlist-report-sheet--preview .shortlist-report-kpi-card:hover {
        transform: none;
    }

    .shortlist-report-footer {
        margin-top: 0 !important;
        padding-top: 0 !important;
        border-top: none !important;
    }

    .shortlist-report-footer.print-footer-fixed {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        margin: 0;
        padding: 1.5mm 12mm 0;
        background: #fff;
        border-top: 1px solid #e2e8f0 !important;
        z-index: 100;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 6.5pt;
        color: #64748b;
        break-inside: avoid;
        page-break-inside: avoid;
    }

    .shortlist-report-footer-meta {
        font-size: 6.5pt;
        gap: 2px 10px;
    }
}
`;
