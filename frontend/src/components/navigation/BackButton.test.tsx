import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackButton } from '@/components/navigation/BackButton';

const navigateBack = vi.fn();

vi.mock('@/hooks/useNavigateBack', () => ({
    useNavigateBack: () => ({ navigateBack, fallbackHref: '/jobs', returnToFromQuery: null }),
}));

describe('BackButton', () => {
    afterEach(() => {
        cleanup();
        navigateBack.mockClear();
    });

    it('renders Back and triggers navigateBack', () => {
        render(<BackButton />);
        const button = screen.getByRole('button', { name: 'Back' });
        fireEvent.click(button);
        expect(navigateBack).toHaveBeenCalledTimes(1);
    });
});
