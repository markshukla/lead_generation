'use client';

import { BackButton, type BackButtonProps } from '@/components/navigation/BackButton';
import { cn } from '@/lib/utils';

export function DetailPageBackRow({ className, ...props }: BackButtonProps) {
    return (
        <div className={cn('shrink-0', className)}>
            <BackButton {...props} />
        </div>
    );
}
