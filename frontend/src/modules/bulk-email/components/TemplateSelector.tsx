'use client';

import type { EmailTemplate } from '@/modules/bulk-email/types';
import { fieldClass, labelClass } from '@/modules/bulk-email/components/shared';

type Props = {
    templates: EmailTemplate[];
    value: string;
    selectedTemplate: EmailTemplate;
    onChange: (templateId: string) => void;
};

export function TemplateSelector({ templates, value, selectedTemplate, onChange }: Props) {
    return (
        <div>
            <label className={labelClass} htmlFor="bulk-email-template">
                Template
            </label>
            <select
                id="bulk-email-template"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className={fieldClass}
            >
                {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                        {template.label}
                    </option>
                ))}
            </select>
            {selectedTemplate.description ? (
                <p className="mt-1.5 text-xs text-gray-500">{selectedTemplate.description}</p>
            ) : null}
        </div>
    );
}
