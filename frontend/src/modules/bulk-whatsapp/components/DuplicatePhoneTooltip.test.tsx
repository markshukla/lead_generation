import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DuplicatePhoneTooltipContent } from '@/modules/bulk-whatsapp/components/DuplicatePhoneTooltip';

describe('DuplicatePhoneTooltipContent', () => {
    it('shows duplicate candidate details', () => {
        render(
            <DuplicatePhoneTooltipContent
                match={{
                    id: 1,
                    full_name: 'Rahul Sharma',
                    phone: '+919876543210',
                    email: 'rahul@example.com',
                    linkedin_url: 'https://linkedin.com/in/rahul',
                }}
                phone="+919876543210"
            />,
        );

        expect(screen.getByText(/Duplicate with Rahul Sharma/i)).toBeInTheDocument();
        expect(screen.getAllByText('+919876543210').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText(/rahul@example.com/i)).toBeInTheDocument();
        expect(screen.getByText(/linkedin.com\/in\/rahul/i)).toBeInTheDocument();
    });
});
