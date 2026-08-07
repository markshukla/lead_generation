'use client';

import React from 'react';
import { TemplatesManager } from '@/components/whatsapp/TemplatesManager';
import { useWhatsAppEnabled } from '@/hooks/useWhatsAppEnabled';
import Link from 'next/link';

export default function WhatsAppTemplatesPage() {
    const { data: enabled, isLoading } = useWhatsAppEnabled();

    if (isLoading || !enabled) {
        return (
            <div className="flex flex-col gap-2 max-w-2xl">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#31115F]">WhatsApp Templates</h1>
                <p className="text-sm text-gray-500">
                    Template management is unavailable. Enable WhatsApp in server configuration or return to{' '}
                    <Link href="/whatsapp" className="text-purple-600 underline">
                        WhatsApp
                    </Link>
                    .
                </p>
            </div>
        );
    }

    return (
        <div className="h-[calc(100vh-4rem)] -mx-4 -mt-4 flex flex-col overflow-hidden bg-[var(--surface)] text-[var(--text-strong)]">
            <TemplatesManager />
        </div>
    );
}
