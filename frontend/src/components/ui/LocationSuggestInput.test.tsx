import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

const { searchLocations } = vi.hoisted(() => ({
    searchLocations: vi.fn(),
}));

vi.mock('@/modules/master/services/locationService', () => ({
    locationService: {
        searchLocations,
    },
}));

import { LocationSuggestInput } from '@/components/ui/LocationSuggestInput';

function ControlledLocationInput({ initial = '' }: { initial?: string }) {
    const [value, setValue] = useState(initial);
    return <LocationSuggestInput value={value} onChange={setValue} />;
}

describe('LocationSuggestInput', () => {
    beforeEach(() => {
        searchLocations.mockReset();
        vi.useFakeTimers();
    });

    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('does not search for single character input', async () => {
        render(<ControlledLocationInput />);
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'B' } });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });
        expect(searchLocations).not.toHaveBeenCalled();
    });

    it('debounces search for two or more characters', async () => {
        searchLocations.mockResolvedValue([
            { id: 1, label: 'Bengaluru, Karnataka', city: 'Bengaluru', state: 'Karnataka' },
        ]);

        render(<ControlledLocationInput />);
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Ba' } });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(280);
        });

        expect(searchLocations).toHaveBeenCalledWith('Ba', expect.objectContaining({ limit: 10 }));
    });

    it('selects suggestion on click', async () => {
        searchLocations.mockResolvedValue([
            { id: 1, label: 'Bengaluru, Karnataka', city: 'Bengaluru', state: 'Karnataka' },
        ]);

        render(<ControlledLocationInput initial="Bang" />);
        fireEvent.focus(screen.getByRole('textbox'));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(280);
            await Promise.resolve();
        });

        fireEvent.click(screen.getByRole('button', { name: 'Bengaluru, Karnataka' }));
        expect(screen.getByRole('textbox')).toHaveValue('Bengaluru, Karnataka');
    });

    it('keeps free text when no suggestions match', async () => {
        searchLocations.mockResolvedValue([]);
        render(<ControlledLocationInput initial="Whitefield, Bangalore" />);
        fireEvent.focus(screen.getByRole('textbox'));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(280);
        });

        expect(screen.getByRole('textbox')).toHaveValue('Whitefield, Bangalore');
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('continues working when API fails', async () => {
        searchLocations.mockRejectedValue(new Error('network'));
        render(<ControlledLocationInput initial="Ban" />);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(280);
        });

        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Bangalore Rural' } });
        expect(screen.getByRole('textbox')).toHaveValue('Bangalore Rural');
    });

    it('supports keyboard selection with Enter', async () => {
        searchLocations.mockResolvedValue([
            { id: 1, label: 'Bengaluru, Karnataka', city: 'Bengaluru', state: 'Karnataka' },
            { id: 2, label: 'Bangalore Rural, Karnataka', city: 'Bangalore Rural', state: 'Karnataka' },
        ]);

        render(<ControlledLocationInput initial="Bang" />);
        fireEvent.focus(screen.getByRole('textbox'));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(280);
            await Promise.resolve();
        });

        const input = screen.getByRole('textbox');
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        fireEvent.keyDown(input, { key: 'Enter' });

        expect(input).toHaveValue('Bengaluru, Karnataka');
    });

    it('closes suggestions on Escape', async () => {
        searchLocations.mockResolvedValue([
            { id: 1, label: 'Bengaluru, Karnataka', city: 'Bengaluru', state: 'Karnataka' },
        ]);

        render(<ControlledLocationInput initial="Bang" />);
        fireEvent.focus(screen.getByRole('textbox'));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(280);
            await Promise.resolve();
        });

        expect(screen.getByRole('listbox')).toBeInTheDocument();
        fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
});
