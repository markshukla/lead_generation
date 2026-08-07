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
            />,
        );

        expect(screen.getByText('Safe')).toBeInTheDocument();
        expect(container.querySelector('script')).toBeNull();
        const img = container.querySelector('img');
        expect(img?.getAttribute('onerror')).toBeNull();
        expect(container.innerHTML).not.toContain('alert(');
    });
});
