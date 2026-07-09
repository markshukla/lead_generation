'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
    Group,
    Panel,
    Separator,
    useDefaultLayout,
    type Layout,
} from 'react-resizable-panels';
import { useMediaQuery } from '@/modules/bulk-email/hooks/useMediaQuery';

const PANEL_IDS = ['recipients', 'compose', 'preview'] as const;

const DEFAULT_LAYOUT: Layout = {
    recipients: 28,
    compose: 44,
    preview: 28,
};

const COMPOSE_PREVIEW_DEFAULT: Layout = {
    compose: 58,
    preview: 42,
};

type Props = {
    recipients: ReactNode;
    compose: ReactNode;
    preview: ReactNode;
};

function ResizeSeparator({ disabled }: { disabled?: boolean }) {
    return (
        <Separator
            disabled={disabled}
            className="group relative mx-0.5 w-2 shrink-0 cursor-col-resize bg-transparent outline-none transition-colors hover:bg-purple-100/80 active:bg-purple-200/80"
        >
            <div className="absolute inset-y-3 left-1/2 w-px -translate-x-1/2 bg-gray-200 transition-colors group-hover:bg-purple-300 group-active:bg-purple-400" />
        </Separator>
    );
}

function DesktopWorkspace({ recipients, compose, preview }: Props) {
    const { defaultLayout, onLayoutChanged } = useDefaultLayout({
        id: 'bulk-email-workspace',
        storage: typeof window !== 'undefined' ? window.localStorage : undefined,
        panelIds: [...PANEL_IDS],
    });

    return (
        <Group
            id="bulk-email-workspace"
            orientation="horizontal"
            className="h-full min-h-0"
            defaultLayout={defaultLayout ?? DEFAULT_LAYOUT}
            onLayoutChanged={onLayoutChanged}
        >
            <Panel id="recipients" defaultSize={28} minSize="260px" className="min-h-0">
                <div className="flex h-full min-h-0 flex-col pr-1">{recipients}</div>
            </Panel>
            <ResizeSeparator />
            <Panel id="compose" defaultSize={44} minSize="500px" className="min-h-0">
                <div className="flex h-full min-h-0 flex-col px-0.5">{compose}</div>
            </Panel>
            <ResizeSeparator />
            <Panel id="preview" defaultSize={28} minSize="320px" className="min-h-0">
                <div className="flex h-full min-h-0 flex-col pl-1">{preview}</div>
            </Panel>
        </Group>
    );
}

function TabletWorkspace({ recipients, compose, preview }: Props) {
    const [recipientsOpen, setRecipientsOpen] = useState(true);
    const { defaultLayout, onLayoutChanged } = useDefaultLayout({
        id: 'bulk-email-compose-preview',
        storage: typeof window !== 'undefined' ? window.localStorage : undefined,
        panelIds: ['compose', 'preview'],
    });

    return (
        <div className="flex h-full min-h-0 flex-col gap-3">
            <div className="shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                <button
                    type="button"
                    onClick={() => setRecipientsOpen((open) => !open)}
                    className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold text-gray-900 transition hover:bg-gray-50"
                >
                    Recipients
                    {recipientsOpen ? (
                        <ChevronUp className="h-4 w-4 text-gray-500" />
                    ) : (
                        <ChevronDown className="h-4 w-4 text-gray-500" />
                    )}
                </button>
                {recipientsOpen ? (
                    <div className="h-[min(40vh,360px)] min-h-0 border-t border-gray-100">{recipients}</div>
                ) : null}
            </div>
            <Group
                id="bulk-email-compose-preview"
                orientation="horizontal"
                className="min-h-0 flex-1"
                defaultLayout={defaultLayout ?? COMPOSE_PREVIEW_DEFAULT}
                onLayoutChanged={onLayoutChanged}
            >
                <Panel id="compose" defaultSize={58} minSize="45%" className="min-h-0">
                    <div className="flex h-full min-h-0 flex-col pr-1">{compose}</div>
                </Panel>
                <ResizeSeparator />
                <Panel id="preview" defaultSize={42} minSize="320px" className="min-h-0">
                    <div className="flex h-full min-h-0 flex-col pl-1">{preview}</div>
                </Panel>
            </Group>
        </div>
    );
}

function MobileWorkspace({ recipients, compose, preview }: Props) {
    return (
        <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto pb-2">
            <div className="h-[min(50vh,420px)] min-h-[280px] shrink-0">{recipients}</div>
            <div className="min-h-[480px] shrink-0">{compose}</div>
            <div className="min-h-[400px] shrink-0">{preview}</div>
        </div>
    );
}

export function ResizableLayout(props: Props) {
    const isDesktop = useMediaQuery('(min-width: 1024px)');
    const isTablet = useMediaQuery('(min-width: 768px)');

    if (isDesktop) return <DesktopWorkspace {...props} />;
    if (isTablet) return <TabletWorkspace {...props} />;
    return <MobileWorkspace {...props} />;
}
