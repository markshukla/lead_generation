'use client';

import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { useNavigateBack, type UseNavigateBackOptions } from '@/hooks/useNavigateBack';

export type BackButtonProps = UseNavigateBackOptions & {
    label?: string;
    className?: string;
};

export function BackButton({
    label = 'Back',
    className,
    ...navOptions
}: BackButtonProps) {
    const { navigateBack } = useNavigateBack(navOptions);

    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={label}
            onClick={navigateBack}
            className={cn(
                'gap-1.5 px-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900',
                className,
            )}
        >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
            {label}
        </Button>
    );
}
