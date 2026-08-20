'use client';

import { cn } from '@/lib/utils';
import type { CandidateRangeFilterSpec } from '@/modules/candidates/constants/candidateRangeFilterSpecs';
import type { CandidateRangeFilters } from '@/modules/candidates/components/CandidatesFilterFacets';

type Props = {
    spec: CandidateRangeFilterSpec;
    values: CandidateRangeFilters;
    onChange: (patch: Partial<CandidateRangeFilters>) => void;
    error?: string;
    inputClassName: string;
    minPlaceholder?: string;
    maxPlaceholder?: string;
    labelClassName?: string;
    inputsContainerClassName?: string;
    stackDateInputs?: boolean;
};

export function RangeFilterPair({
    spec,
    values,
    onChange,
    error,
    inputClassName,
    minPlaceholder = 'Min',
    maxPlaceholder = 'Max',
    labelClassName,
    inputsContainerClassName,
    stackDateInputs = false,
}: Props) {
    const minValue = values[spec.minKey];
    const maxValue = values[spec.maxKey];
    const isDate = spec.kind === 'date';

    const minInputProps = isDate
        ? { type: 'date' as const, max: maxValue.trim() ? maxValue.trim().slice(0, 10) : undefined }
        : { type: 'text' as const, inputMode: 'decimal' as const, placeholder: minPlaceholder };

    const maxInputProps = isDate
        ? { type: 'date' as const, min: minValue.trim() ? minValue.trim().slice(0, 10) : undefined }
        : { type: 'text' as const, inputMode: 'decimal' as const, placeholder: maxPlaceholder };

    return (
        <div>
            <span className={labelClassName}>{spec.label}</span>
            <div
                className={cn(
                    isDate && stackDateInputs
                        ? 'flex flex-col gap-2.5'
                        : isDate
                          ? 'flex flex-col gap-2 sm:flex-row'
                          : 'flex gap-2.5',
                    inputsContainerClassName,
                )}
            >
                <input
                    {...minInputProps}
                    className={inputClassName}
                    value={minValue}
                    onChange={(event) => onChange({ [spec.minKey]: event.target.value })}
                    aria-invalid={Boolean(error)}
                />
                <input
                    {...maxInputProps}
                    className={inputClassName}
                    value={maxValue}
                    onChange={(event) => onChange({ [spec.maxKey]: event.target.value })}
                    aria-invalid={Boolean(error)}
                />
            </div>
            {error ? (
                <p className="mt-1.5 text-[11px] font-medium text-red-600" role="alert">
                    {error}
                </p>
            ) : null}
        </div>
    );
}
