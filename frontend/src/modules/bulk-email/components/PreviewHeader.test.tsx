import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PreviewHeader } from '@/modules/bulk-email/components/PreviewHeader';

describe('PreviewHeader', () => {
    it('renders CC and BCC addresses when provided', () => {
        render(
            <PreviewHeader
                fromLabel="info@tech-beam.com"
                toLabel="candidate@example.com"
                subject="Hello"
                ccAddresses={['manager@company.com']}
                bccAddresses={['audit@company.com']}
            />,
        );

        expect(screen.getByText('manager@company.com')).toBeInTheDocument();
        expect(screen.getByText('audit@company.com')).toBeInTheDocument();
    });

    it('shows placeholders when CC and BCC are empty', () => {
        render(
            <PreviewHeader
                fromLabel="info@tech-beam.com"
                toLabel="candidate@example.com"
                subject="Hello"
            />,
        );

        expect(screen.getAllByText('—')).toHaveLength(2);
    });
});
