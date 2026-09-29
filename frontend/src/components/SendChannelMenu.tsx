'use client';

import { useEffect, useRef, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { WhatsAppBrandIcon } from '@/brand';

type SendChannelMenuProps = {
    disabled?: boolean;
    emailDisabled?: boolean;
    onEmail: () => void;
    onWhatsApp: () => void;
    showWhatsApp?: boolean;
    menuPlacement?: 'bottom-end' | 'top-end';
};

export function SendChannelMenu({
    disabled = false,
    emailDisabled = false,
    onEmail,
    onWhatsApp,
    showWhatsApp = true,
    menuPlacement = 'bottom-end',
}: SendChannelMenuProps) {
    const [open, setOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;

        const onPointerDown = (event: MouseEvent) => {
            if (!menuRef.current?.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false);
            }
        };

        document.addEventListener('mousedown', onPointerDown);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    const handleEmail = () => {
        setOpen(false);
        onEmail();
    };

    const handleWhatsApp = () => {
        setOpen(false);
        onWhatsApp();
    };

    return (
        <div className="relative" ref={menuRef}>
            <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => setOpen((openState) => !openState)}
                className="h-7 gap-1 text-xs text-blue-600 border-blue-200 hover:bg-blue-50"
                aria-label="Send selected candidates"
                aria-expanded={open}
                aria-haspopup="menu"
            >
                <Send className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                Send
            </Button>
            {open ? (
                <div
                    role="menu"
                    aria-label="Send options"
                    className={`absolute right-0 z-50 min-w-[11rem] rounded-lg border border-gray-200 bg-white p-1.5 shadow-lg ${
                        menuPlacement === 'top-end' ? 'bottom-full mb-1' : 'top-full mt-1'
                    }`}
                >
                    <button
                        type="button"
                        role="menuitem"
                        onClick={handleEmail}
                        disabled={emailDisabled}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-gray-700 transition hover:bg-gray-50"
                    >
                        <Mail className="h-4 w-4 text-slate-500" />
                        Email
                    </button>
                    {showWhatsApp ? (
                        <button
                            type="button"
                            role="menuitem"
                            onClick={handleWhatsApp}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-gray-700 transition hover:bg-gray-50"
                        >
                            <WhatsAppBrandIcon className="h-4 w-4" />
                            WhatsApp
                        </button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
