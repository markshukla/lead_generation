import { useEffect, useRef, useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandidatesListFilterToolbar } from '@/modules/candidates/components/CandidatesListFilterToolbar';
import { useCandidateListFilters } from '@/modules/candidates/hooks/useCandidateListFilters';

function ToolbarHarness() {
    const [page, setPage] = useState(1);
    const boundaryRef = useRef<HTMLDivElement>(null);
    const filters = useCandidateListFilters(page, setPage);

    useEffect(() => {
        if (!boundaryRef.current) return;
        boundaryRef.current.getBoundingClientRect = () =>
            ({
                top: 40,
                left: 40,
                right: 1040,
                bottom: 740,
                width: 1000,
                height: 700,
                x: 40,
                y: 40,
                toJSON: () => ({}),
            }) as DOMRect;
    }, []);

    return (
        <div>
            <div ref={boundaryRef} data-testid="boundary" />
            <CandidatesListFilterToolbar
                compact
                filterPanelLayout="popover"
                boundaryRef={boundaryRef}
                repositionKey="toolbar-test"
                textDraft={filters.textDraft}
                setTextDraft={filters.setTextDraft}
                rangeFilters={filters.rangeFilters}
                updateRange={filters.updateRange}
                statusFilter={filters.statusFilter}
                onStatusChange={filters.setStatusFilter}
                filtersPanelOpen={filters.filtersPanelOpen}
                setFiltersPanelOpen={filters.setFiltersPanelOpen}
                filterChips={filters.filterChips}
                activeFilterCount={filters.activeFilterCount}
                removeFilterChip={filters.removeFilterChip}
                clearAllFilters={filters.clearAllFilters}
                applyPanelFilters={filters.applyPanelFilters}
                snapshotPanelFilters={filters.snapshotPanelFilters}
                emptyPanelDraft={filters.emptyPanelDraft}
                rangeStart={1}
                rangeEnd={10}
                totalCount={24}
            >
                <div>Results</div>
            </CandidatesListFilterToolbar>
        </div>
    );
}

describe('CandidatesListFilterToolbar', () => {
    beforeEach(() => {
        Object.defineProperty(window, 'matchMedia', {
            writable: true,
            value: vi.fn().mockImplementation(() => ({
                matches: false,
                media: '',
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
        document.body.innerHTML = '';
    });

    it('supports short-listed staged apply, applied chips, and clear all', async () => {
        const user = userEvent.setup();
        render(<ToolbarHarness />);

        await user.click(screen.getByRole('button', { name: /filters/i }));
        await user.click(screen.getByRole('option', { name: 'Shortlisted' }));
        await user.click(screen.getByRole('button', { name: /apply filters/i }));

        expect(screen.getByText(/status : shortlisted/i)).toBeInTheDocument();
        expect(screen.getByText(/\(1 Applied\)/i)).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /clear all/i }));
        expect(screen.queryByText(/status : shortlisted/i)).not.toBeInTheDocument();
    });

    it('supports short-listed cancel without applying draft filters', async () => {
        const user = userEvent.setup();
        render(<ToolbarHarness />);

        await user.click(screen.getByRole('button', { name: /filters/i }));
        await user.click(screen.getByRole('option', { name: 'Rejected' }));
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.queryByText(/status : rejected/i)).not.toBeInTheDocument();
        expect(screen.queryByRole('dialog', { name: /candidate filters/i })).not.toBeInTheDocument();
    });

    it('closes the short-listed popover on escape and outside click', async () => {
        const user = userEvent.setup();
        render(<ToolbarHarness />);

        await user.click(screen.getByRole('button', { name: /filters/i }));
        expect(screen.getByRole('dialog', { name: /candidate filters/i })).toBeInTheDocument();

        fireEvent.keyDown(window, { key: 'Escape' });
        await waitFor(() => {
            expect(screen.queryByRole('dialog', { name: /candidate filters/i })).not.toBeInTheDocument();
        });

        await user.click(screen.getByRole('button', { name: /filters/i }));
        const dialog = screen.getByRole('dialog', { name: /candidate filters/i });
        fireEvent.click(dialog.previousElementSibling as HTMLElement);

        await waitFor(() => {
            expect(screen.queryByRole('dialog', { name: /candidate filters/i })).not.toBeInTheDocument();
        });
    });
});
