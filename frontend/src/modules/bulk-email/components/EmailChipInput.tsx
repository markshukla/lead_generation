'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { addEmailsToList } from '@/modules/bulk-email/utils/bulkEmailAddressValidation';

type Props = {
    label: 'CC' | 'BCC';
    addresses: string[];
    maxRecipients: number;
    onChange: (addresses: string[]) => void;
    disabled?: boolean;
};

export function EmailChipInput({
    label,
    addresses,
    maxRecipients,
    onChange,
    disabled = false,
}: Props) {
    const [expanded, setExpanded] = useState(addresses.length > 0);
    const [inputValue, setInputValue] = useState('');
    const [error, setError] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (addresses.length > 0) {
            setExpanded(true);
        }
    }, [addresses.length]);

    const commitInput = useCallback(
        (raw: string) => {
            const trimmed = raw.trim();
            if (!trimmed) {
                setInputValue('');
                return;
            }
            const result = addEmailsToList(addresses, trimmed, maxRecipients, label);
            if (!result.ok) {
                setError(result.error);
                return;
            }
            setError(null);
            onChange(result.addresses);
            setInputValue('');
        },
        [addresses, label, maxRecipients, onChange],
    );

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
            event.preventDefault();
            commitInput(inputValue);
        } else if (event.key === 'Backspace' && !inputValue && addresses.length > 0) {
            onChange(addresses.slice(0, -1));
            setError(null);
        }
    };

    const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData('text');
        if (!pasted.includes(',') && !pasted.includes(';') && !/\s/.test(pasted)) {
            return;
        }
        event.preventDefault();
        commitInput(pasted);
    };

    const handleBlur = () => {
        if (inputValue.trim()) {
            commitInput(inputValue);
        }
    };

    const removeAddress = (target: string) => {
        onChange(addresses.filter((address) => address !== target));
        setError(null);
    };

    const toggleExpanded = () => {
        setExpanded((prev) => {
            const next = !prev;
            if (next) {
                window.setTimeout(() => inputRef.current?.focus(), 0);
            }
            return next;
        });
    };

    return (
        <div>
            <button
                type="button"
                onClick={toggleExpanded}
                disabled={disabled}
                aria-label={`Toggle ${label} recipients`}
                className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 transition hover:text-purple-700 disabled:cursor-not-allowed disabled:opacity-60"
                aria-expanded={expanded}
            >
                {label}
                {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {expanded ? (
                <div className="mt-1.5">
                    <div
                        className={cn(
                            'flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-lg border bg-white px-2 py-1.5',
                            error ? 'border-rose-300 ring-1 ring-rose-100' : 'border-gray-200',
                        )}
                        onClick={() => inputRef.current?.focus()}
                    >
                        {addresses.map((address) => (
                            <span
                                key={address}
                                className="inline-flex max-w-full items-center gap-1 rounded-md bg-purple-50 px-2 py-0.5 text-[11px] text-purple-800"
                            >
                                <span className="truncate">{address}</span>
                                <button
                                    type="button"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        removeAddress(address);
                                    }}
                                    className="rounded p-0.5 text-purple-500 transition hover:bg-purple-100 hover:text-purple-700"
                                    aria-label={`Remove ${address}`}
                                    disabled={disabled}
                                >
                                    <X className="h-3 w-3" />
                                </button>
                            </span>
                        ))}
                        <input
                            ref={inputRef}
                            type="text"
                            value={inputValue}
                            onChange={(event) => {
                                setInputValue(event.target.value);
                                if (error) setError(null);
                            }}
                            onKeyDown={handleKeyDown}
                            onPaste={handlePaste}
                            onBlur={handleBlur}
                            disabled={disabled}
                            placeholder={addresses.length === 0 ? `Add ${label} recipients…` : ''}
                            className="min-w-[140px] flex-1 border-0 bg-transparent px-1 py-0.5 text-sm text-gray-800 outline-none placeholder:text-gray-400"
                            aria-label={`${label} recipients`}
                        />
                    </div>
                    {error ? <p className="mt-1 text-[11px] text-rose-600">{error}</p> : null}
                    <p className="mt-1 text-[10px] text-gray-400">
                        {addresses.length}/{maxRecipients} · Separate with Enter, comma, or semicolon
                    </p>
                </div>
            ) : null}
        </div>
    );
}
