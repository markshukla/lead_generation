'use client';

import { Braces } from 'lucide-react';
import { VARIABLE_CATEGORIES } from '@/modules/bulk-email/data/variableCategories';
import { labelClass } from '@/modules/bulk-email/components/shared';

type Props = {
    onInsert: (variable: string) => void;
    highlightToken?: string | null;
};

export function VariablePanel({ onInsert, highlightToken }: Props) {
    return (
        <div>
            <p className={`${labelClass} flex items-center gap-1.5`}>
                <Braces className="h-3.5 w-3.5" />
                Variables
            </p>
            <div className="space-y-2.5 rounded-xl border border-gray-100 bg-gray-50/60 p-3">
                {VARIABLE_CATEGORIES.map((category) => (
                    <div key={category.id}>
                        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                            {category.label}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {category.variables.map((variable) => {
                                const active = highlightToken === variable;
                                return (
                                    <button
                                        key={variable}
                                        type="button"
                                        onClick={() => onInsert(variable)}
                                        className={`rounded-lg border px-2 py-1 font-mono text-[11px] transition hover:-translate-y-px hover:shadow-sm ${
                                            active
                                                ? 'border-purple-300 bg-purple-100 text-purple-800'
                                                : 'border-gray-200 bg-white text-gray-700 hover:border-purple-200 hover:bg-purple-50 hover:text-purple-700'
                                        }`}
                                    >
                                        {variable}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
