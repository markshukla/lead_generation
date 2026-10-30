import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TablePagination } from '@/components/ui/TablePagination';

describe('TablePagination', () => {
    afterEach(() => {
        cleanup();
    });

    it('disables First and Last on boundary pages', () => {
        const onPageChange = vi.fn();
        const { rerender } = render(
            <TablePagination
                currentPage={1}
                totalCount={40}
                pageSize={10}
                onPageChange={onPageChange}
                showEdgePageButtons
            />,
        );

        expect(screen.getByRole('button', { name: 'First' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Last' })).not.toBeDisabled();

        fireEvent.click(screen.getByRole('button', { name: 'Last' }));
        expect(onPageChange).toHaveBeenCalledWith(4);

        rerender(
            <TablePagination
                currentPage={4}
                totalCount={40}
                pageSize={10}
                onPageChange={onPageChange}
                showEdgePageButtons
            />,
        );

        expect(screen.getByRole('button', { name: 'Last' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'First' })).not.toBeDisabled();
    });

    it('does not render First/Last when showEdgePageButtons is false', () => {
        render(
            <TablePagination
                currentPage={1}
                totalCount={40}
                pageSize={10}
                onPageChange={() => {}}
            />,
        );
        expect(screen.queryByRole('button', { name: 'First' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Last' })).toBeNull();
    });
});
