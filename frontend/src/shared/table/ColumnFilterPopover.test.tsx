import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColumnFilterPopover } from '@/shared/table/ColumnFilterPopover';

const OPTIONS = [
    { value: 'new', label: 'New', dot: 'bg-slate-400', bg: 'bg-slate-100', text: 'text-slate-600' },
    { value: 'coding_test', label: 'Coding Test', dot: 'bg-cyan-500', bg: 'bg-cyan-100', text: 'text-cyan-700' },
    { value: 'shortlisted', label: 'Shortlisted', dot: 'bg-violet-500', bg: 'bg-violet-100', text: 'text-violet-700' },
];

function setup(onChange = vi.fn()) {
    const user = userEvent.setup();
    render(
        <ColumnFilterPopover
            title="Status"
            options={OPTIONS}
            selectedValues={[]}
            onChange={onChange}
            multiSelect
            searchable
            panelId="status-filter-test"
        />,
    );
    return { user, onChange };
}

describe('ColumnFilterPopover', () => {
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
        cleanup();
    });

    it('opens the menu from the column header trigger without an All option', async () => {
        const { user } = setup();
        await user.click(screen.getByRole('button', { name: 'Status' }));
        expect(screen.getByRole('menu', { name: 'Status filter options' })).toBeInTheDocument();
        expect(screen.queryByRole('menuitemcheckbox', { name: 'All' })).not.toBeInTheDocument();
        expect(screen.getByRole('menuitemcheckbox', { name: 'New' })).toBeInTheDocument();
    });

    it('applies selection instantly without an apply button', async () => {
        const onChange = vi.fn();
        const { user } = setup(onChange);
        await user.click(screen.getByRole('button', { name: 'Status' }));
        await user.click(screen.getByRole('menuitemcheckbox', { name: 'New' }));
        expect(onChange).toHaveBeenCalledWith(['new']);
        expect(screen.queryByRole('button', { name: /apply filters/i })).not.toBeInTheDocument();
    });

    it('clears selected values from the footer action and keeps the popover open', async () => {
        const onChange = vi.fn();
        render(
            <ColumnFilterPopover
                title="Status"
                options={OPTIONS}
                selectedValues={['new', 'coding_test']}
                onChange={onChange}
                multiSelect
                panelId="status-filter-clear"
            />,
        );
        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'Status (2)' }));
        await user.click(screen.getByRole('button', { name: 'Clear Filter' }));
        expect(onChange).toHaveBeenCalledWith([]);
        expect(screen.getByRole('menu', { name: 'Status filter options' })).toBeInTheDocument();
    });

    it('closes on escape but not on outside click', async () => {
        const { user } = setup();
        await user.click(screen.getByRole('button', { name: 'Status' }));
        expect(screen.getByRole('menu', { name: 'Status filter options' })).toBeInTheDocument();

        fireEvent.mouseDown(document.body);
        expect(screen.getByRole('menu', { name: 'Status filter options' })).toBeInTheDocument();

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('menu', { name: 'Status filter options' })).not.toBeInTheDocument();
    });

    it('shows active filter count in the column header', () => {
        render(
            <ColumnFilterPopover
                title="Status"
                options={OPTIONS}
                selectedValues={['new', 'coding_test']}
                onChange={vi.fn()}
                multiSelect
                panelId="status-filter-active"
            />,
        );
        expect(screen.getByRole('button', { name: 'Status (2)' })).toBeInTheDocument();
    });

    it('hides Clear Filter when no filters are active', async () => {
        const { user } = setup();
        await user.click(screen.getByRole('button', { name: 'Status' }));
        expect(screen.queryByRole('button', { name: 'Clear Filter' })).not.toBeInTheDocument();
    });
});
