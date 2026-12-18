import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from '@/components/layout/Sidebar';

const createSsoHandoff = vi.fn();
const toastError = vi.fn();

vi.mock('next/navigation', () => ({
    usePathname: () => '/candidates',
}));

vi.mock('@/hooks/useProfile', () => ({
    useProfile: () => ({
        name: 'Alice Admin',
        role: 'Admin',
        initials: 'AA',
        profile_picture: null,
    }),
}));

vi.mock('@/hooks/useWhatsAppEnabled', () => ({
    useWhatsAppEnabled: () => ({ data: false }),
}));

vi.mock('@/hooks/useWhatsAppUnreadCount', () => ({
    useWhatsAppUnreadCount: () => ({ unreadCount: 0 }),
}));

vi.mock('@/modules/auth/services/authService', () => ({
    authService: {
        createSsoHandoff: () => createSsoHandoff(),
    },
}));

vi.mock('sonner', () => ({
    toast: {
        error: (...args: unknown[]) => toastError(...args),
    },
}));

describe('Sidebar Recruiter Pro SSO launch', () => {
    const assignMock = vi.fn();
    const originalLocation = window.location;

    beforeEach(() => {
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: { ...originalLocation, assign: assignMock },
        });
    });

    afterEach(() => {
        cleanup();
        createSsoHandoff.mockReset();
        toastError.mockReset();
        assignMock.mockReset();
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: originalLocation,
        });
    });

    it('renders Recruiter Pro as a button (not a /benchpool link) and redirects same-tab via SSO', async () => {
        createSsoHandoff.mockResolvedValue({
            code: 'one-time-code-123',
            redirect_url: 'http://localhost:3001/sso?code=one-time-code-123',
            expires_in: 60,
        });

        render(<Sidebar />);
        const btn = screen.getByRole('button', { name: 'Recruiter Pro' });
        expect(btn.getAttribute('href')).toBeNull();

        fireEvent.click(btn);

        await waitFor(() => {
            expect(createSsoHandoff).toHaveBeenCalledTimes(1);
            expect(assignMock).toHaveBeenCalledWith('http://localhost:3001/sso?code=one-time-code-123');
        });
    });

    it('shows error toast and does not navigate on 403 authorization denial', async () => {
        createSsoHandoff.mockRejectedValue({
            response: { data: { detail: 'You do not have permission (benchpool.access) to open Benchpool.' } },
        });

        render(<Sidebar />);
        fireEvent.click(screen.getByRole('button', { name: 'Recruiter Pro' }));

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith(
                'You do not have permission (benchpool.access) to open Benchpool.',
            );
            expect(assignMock).not.toHaveBeenCalled();
        });
    });

    it('keeps Candidates, Jobs, Clients, and Job Benchpool visible but disabled while keeping other links active', () => {
        render(<Sidebar />);

        for (const label of ['Candidates', 'Jobs', 'Clients', 'Job Benchpool']) {
            const disabledItem = screen.getByRole('button', { name: label });
            expect(disabledItem).toHaveProperty('disabled', true);
            expect(disabledItem.getAttribute('aria-disabled')).toBe('true');
            expect(disabledItem.getAttribute('href')).toBeNull();
        }

        expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('href')).toBe('/dashboard');
        expect(screen.getByRole('button', { name: 'Recruiter Pro' })).toHaveProperty('disabled', false);
    });
});
