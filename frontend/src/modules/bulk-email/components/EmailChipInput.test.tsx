import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailChipInput } from '@/modules/bulk-email/components/EmailChipInput';

afterEach(() => {
    cleanup();
});

describe('EmailChipInput', () => {
    it('expands on click and adds a chip on Enter', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();

        render(
            <EmailChipInput
                label="CC"
                addresses={[]}
                maxRecipients={20}
                onChange={onChange}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Toggle CC recipients' }));
        const input = screen.getByLabelText('CC recipients');
        await user.type(input, 'manager@company.com{enter}');

        expect(onChange).toHaveBeenCalledWith(['manager@company.com']);
    });

    it('removes an existing chip', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();

        render(
            <EmailChipInput
                label="BCC"
                addresses={['audit@company.com']}
                maxRecipients={20}
                onChange={onChange}
            />,
        );

        await user.click(screen.getByRole('button', { name: /Remove audit@company.com/i }));
        expect(onChange).toHaveBeenCalledWith([]);
    });

    it('shows validation error for invalid email', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();

        render(
            <EmailChipInput
                label="CC"
                addresses={[]}
                maxRecipients={20}
                onChange={onChange}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Toggle CC recipients' }));
        const input = screen.getByLabelText('CC recipients');
        await user.type(input, 'invalid-email{enter}');

        expect(screen.getByText(/Invalid CC email/i)).toBeInTheDocument();
        expect(onChange).not.toHaveBeenCalled();
    });

    it('accepts pasted comma-separated emails', async () => {
        const onChange = vi.fn();

        render(
            <EmailChipInput
                label="CC"
                addresses={[]}
                maxRecipients={20}
                onChange={onChange}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Toggle CC recipients' }));
        const input = screen.getByLabelText('CC recipients');
        fireEvent.paste(input, {
            clipboardData: {
                getData: () => 'a@example.com, b@example.com',
            },
        });

        expect(onChange).toHaveBeenCalledWith(['a@example.com', 'b@example.com']);
    });
});
