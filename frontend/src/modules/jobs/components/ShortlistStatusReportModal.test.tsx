import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ShortlistStatusReportModal } from '@/modules/jobs/components/ShortlistStatusReportModal';
import {
    SHORTLIST_REPORT_TITLE,
    type ShortlistStatusReportModel,
} from '@/modules/jobs/utils/shortlistReport';

const printMock = vi.fn().mockResolvedValue(undefined);

vi.mock('@/shared/print', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/shared/print')>();
    return {
        ...actual,
        usePrint: () => ({
            print: printMock,
            printing: false,
            error: null,
        }),
    };
});

const model: ShortlistStatusReportModel = {
    reportTitle: SHORTLIST_REPORT_TITLE,
    companyName: 'Acme Corp',
    jobTitle: 'Software Engineer',
    jobOwnerLabel: 'Alex Owner',
    jobOwnerEmail: 'alex@company.com',
    jobId: 42,
    generatedAt: '2026-07-17T06:18:00.000Z',
    generatedAtLabel: 'Jul 17, 2026, 11:48 AM',
    scopeLabel: '1 selected candidate',
    totalCandidates: 1,
    statusSummary: [{ label: 'New', count: 1 }],
    kpis: [{ key: 'total', label: 'Total Candidates', count: 1 }],
    coordinatorBreakdown: [{ label: 'dp pandey', count: 1 }],
    assignedCoordinators: 1,
    unassignedCoordinators: 0,
    candidates: [
        {
            id: 1,
            name: 'Dheeraj',
            email: 'dheeraj@example.com',
            status: 'New',
            coordinator: 'dp pandey',
            atsScore: '52',
            phone: '9999999999',
            location: 'Pune',
            expectedSalary: 1200000,
            coreSkills: ['React', 'TypeScript'],
            shortSummary: '—',
            currentTitle: '',
            currentCompany: '',
            yearsOfExperience: null,
        },
    ],
    showOverflowWarning: false,
    selectionMode: 'selected',
    selectedCount: 1,
};

describe('ShortlistStatusReportModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.defineProperty(window, 'matchMedia', {
            writable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: false,
                media: query,
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })),
        });
    });

    afterEach(() => {
        cleanup();
    });

    it('focuses close button on open and restores focus on close', async () => {
        const trigger = document.createElement('button');
        trigger.textContent = 'Open report';
        document.body.appendChild(trigger);
        trigger.focus();

        const onClose = vi.fn();
        const { unmount } = render(<ShortlistStatusReportModal open model={model} onClose={onClose} />);

        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Close report preview' })).toHaveFocus();
        });

        unmount();

        await waitFor(() => {
            expect(trigger).toHaveFocus();
        });
        trigger.remove();
    });

    it('closes on Escape', () => {
        const onClose = vi.fn();
        render(<ShortlistStatusReportModal open model={model} onClose={onClose} />);

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('disables print when there are zero candidates', () => {
        render(
            <ShortlistStatusReportModal
                open
                model={{ ...model, totalCandidates: 0, candidates: [], statusSummary: [], kpis: [] }}
                onClose={vi.fn()}
            />,
        );
        const printButtons = screen.getAllByRole('button', {
            name: 'Print or save shortlist status report as PDF',
        });
        expect(printButtons.some((button) => button.hasAttribute('disabled'))).toBe(true);
    });

    it('renders document-like preview shell with report title', () => {
        render(<ShortlistStatusReportModal open model={model} onClose={vi.fn()} />);
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveClass('bg-slate-100');
        expect(dialog.querySelector('.shortlist-report-sheet--preview')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: SHORTLIST_REPORT_TITLE })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    });

    it('renders a direct send action that triggers email immediately', () => {
        const onSendEmail = vi.fn();
        render(<ShortlistStatusReportModal open model={model} onClose={vi.fn()} onSendEmail={onSendEmail} />);

        fireEvent.click(screen.getByRole('button', { name: 'Send report candidates' }));
        expect(onSendEmail).toHaveBeenCalledTimes(1);
    });

    it('hides the requested columns by default and allows toggling them from Columns', async () => {
        render(<ShortlistStatusReportModal open model={model} onClose={vi.fn()} />);

        expect(screen.getByRole('columnheader', { name: 'Expected Salary' })).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'Core Skills' })).toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'Email' })).not.toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'Phone Number' })).not.toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'ATS Score' })).not.toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'Status' })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Columns/ }));

        fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Email' }));
        fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Phone Number' }));

        await waitFor(() => {
            expect(screen.getByRole('columnheader', { name: 'Email' })).toBeInTheDocument();
            expect(screen.getByRole('columnheader', { name: 'Phone Number' })).toBeInTheDocument();
        });
    });
});
