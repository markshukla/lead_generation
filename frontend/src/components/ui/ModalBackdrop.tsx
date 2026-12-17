'use client';

import { useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type ModalBackdropProps = {
    onClose: () => void;
    className?: string;
    children: ReactNode;
};

/**
 * Modal overlay that only dismisses when the user clicks the backdrop itself —
 * not when a text selection drag starts inside the panel and ends outside it.
 */
export function ModalBackdrop({ onClose, className, children }: ModalBackdropProps) {
    const backdropPointerDownRef = useRef(false);

    return (
        <div
            className={cn(
                'fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4',
                className,
            )}
            onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
                backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e: MouseEvent<HTMLDivElement>) => {
                if (e.target !== e.currentTarget || !backdropPointerDownRef.current) return;
                onClose();
            }}
        >
            {children}
        </div>
    );
}
