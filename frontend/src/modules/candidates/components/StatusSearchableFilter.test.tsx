import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusSearchableFilter } from '@/modules/candidates/components/StatusSearchableFilter';

afterEach(() => {
    cleanup();
});

describe('StatusSearchableFilter', () => {
    it('filters statuses by search and shows empty state', async () => {
        const user = userEvent.setup();
        render(<StatusSearchableFilter value="All Status" onChange={vi.fn()} />);

        const input = screen.getByLabelText('Search status options');
        await user.type(input, 'short');
        expect(screen.getByRole('option', { name: 'Shortlisted' })).toBeInTheDocument();
        expect(screen.queryByRole('option', { name: 'Rejected' })).not.toBeInTheDocument();

        await user.clear(input);
        await user.type(input, 'zzz');
        expect(screen.getByText('No statuses match your search.')).toBeInTheDocument();
    });

    it('supports keyboard navigation and selection', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(<StatusSearchableFilter value="All Status" onChange={onChange} />);

        const input = screen.getByLabelText('Search status options');
        input.focus();

        await user.keyboard('{ArrowDown}');
        expect(screen.getByRole('option', { name: 'New' })).toHaveFocus();

        await user.keyboard('{ArrowDown}');
        expect(screen.getByRole('option', { name: 'Contacted' })).toHaveFocus();

        await user.keyboard('{Enter}');
        expect(onChange).toHaveBeenCalledWith('Contacted');
    });

    it('toggles the selected option off when clicked again', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(<StatusSearchableFilter value="Rejected" onChange={onChange} />);

        await user.click(screen.getByRole('option', { name: 'Rejected' }));
        expect(onChange).toHaveBeenCalledWith('All Status');
    });
});
