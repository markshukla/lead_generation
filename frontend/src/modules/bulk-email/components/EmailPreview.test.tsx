import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EmailPreview } from '@/modules/bulk-email/components/EmailPreview';

describe('EmailPreview', () => {
    it('sanitizes preview HTML before rendering it', () => {
        const { container } = render(
            <EmailPreview
                subject="Hello"
                bodyHtml={`<p>Safe</p><img src="x" onerror="alert('xss')" /><script>alert('boom')</script>`}
                fromLabel="Recruiting"
                recipient={null}
                attachmentLabels={[]}
                ready
            />,
        );

        expect(screen.getByText('Safe')).toBeInTheDocument();
        expect(container.querySelector('script')).toBeNull();
        const img = container.querySelector('img');
        expect(img?.getAttribute('onerror')).toBeNull();
        expect(container.innerHTML).not.toContain('alert(');
    });

    it('shows loading state instead of raw template fallback', () => {
        render(
            <EmailPreview
                subject="Offer for {{company_name}}"
                bodyHtml="<p>Expected joining: {{joining_date}}</p>"
                fromLabel="Recruiting"
                recipient={null}
                attachmentLabels={[]}
                loading
                ready={false}
            />,
        );

        expect(screen.getByText('Rendering preview…')).toBeInTheDocument();
        expect(screen.queryByText(/{{joining_date}}/)).toBeNull();
    });

    it('shows preview error instead of raw template fallback', () => {
        render(
            <EmailPreview
                subject=""
                bodyHtml=""
                fromLabel="Recruiting"
                recipient={null}
                attachmentLabels={[]}
                errorMessage="Preview failed"
                ready={false}
            />,
        );

        expect(screen.getByText('Preview failed')).toBeInTheDocument();
    });

    it('shows placeholder until merged preview is ready', () => {
        render(
            <EmailPreview
                subject=""
                bodyHtml=""
                fromLabel="Recruiting"
                recipient={null}
                attachmentLabels={[]}
                ready={false}
            />,
        );

        expect(
            screen.getByText('Select a recipient and compose a message to preview merged content.'),
        ).toBeInTheDocument();
    });
});
