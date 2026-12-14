import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ClipboardList } from 'lucide-react';
import { JobHeaderEditableNotesCard } from '@/modules/jobs/components/JobBestMatchesModal';

afterEach(() => {
    cleanup();
});

describe('JobHeaderEditableNotesCard', () => {
    it('keeps wrapper non-scrollable while editing so only the textarea scrolls', () => {
        render(
            <JobHeaderEditableNotesCard
                title="Next Actions"
                icon={ClipboardList}
                lines={['Line 1', 'Line 2', 'Line 3', 'Line 4']}
                emptyTitle="No actions yet."
                emptyHint="Click Edit to add notes."
                saving={false}
                onSave={vi.fn()}
            />,
        );

        const region = screen.getByRole('region', { name: 'Next Actions' });
        expect(region.className).toContain('overflow-y-auto');

        fireEvent.click(screen.getByRole('button', { name: 'Edit Next Actions' }));

        expect(region.className).toContain('overflow-hidden');
        expect(region.className).not.toContain('overflow-y-auto');

        const textarea = screen.getByRole('textbox', { name: 'Next Actions' });
        expect(textarea.className).toContain('block');
        expect(textarea.className).toContain('overflow-y-auto');
    });

    it('keeps wrapper non-scrollable in expanded edit view as well', () => {
        render(
            <JobHeaderEditableNotesCard
                title="Next Actions"
                icon={ClipboardList}
                lines={['Line 1']}
                emptyTitle="No actions yet."
                emptyHint="Click Edit to add notes."
                saving={false}
                onSave={vi.fn()}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Expand Next Actions' }));
        const dialog = screen.getByRole('dialog', { name: 'Next Actions' });
        fireEvent.click(dialog.querySelector('button[aria-label="Edit Next Actions"]')!);

        const regions = screen.getAllByRole('region', { name: 'Next Actions' });
        const expandedRegion = regions.find((r) => dialog.contains(r))!;
        expect(expandedRegion.className).toContain('overflow-hidden');
        expect(expandedRegion.className).not.toContain('overflow-y-auto');

        const textarea = screen.getByRole('textbox', { name: 'Next Actions' });
        expect(textarea.className).toContain('block');
        expect(textarea.className).toContain('overflow-y-auto');
    });
});
