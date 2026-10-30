import React from 'react';
import { fieldClass, labelClass, panelClass, panelHeaderClass } from '@/modules/bulk-email/components/shared';
import type { WhatsAppTemplateButton, WhatsAppTemplateRecord } from '@/modules/whatsapp/types';

type Props = {
    templates: WhatsAppTemplateRecord[];
    selectedTemplateName: string;
    onTemplateChange: (templateName: string) => void;
    isLoadingTemplates: boolean;
    headerFile: File | null;
    onHeaderFileChange: (file: File | null) => void;
    variables: Record<string, string>;
    onVariableChange: (key: string, value: string) => void;
};

export function WhatsAppComposePanel({
    templates,
    selectedTemplateName,
    onTemplateChange,
    isLoadingTemplates,
    headerFile,
    onHeaderFileChange,
    variables,
    onVariableChange,
}: Props) {
    const selectedTemplateObj = templates.find((t) => t.name === selectedTemplateName);

    const needsMedia = selectedTemplateObj
        ? ['IMAGE', 'DOCUMENT', 'VIDEO'].includes(String(selectedTemplateObj.header_type ?? ''))
        : false;
    
    // Extract variables {{1}}, {{2}} from body
    const bodyVarsMatch = selectedTemplateObj?.body ? Array.from(new Set(selectedTemplateObj.body.match(/\{\{(\d+)\}\}/g) || [])) : [];
    const bodyVars = bodyVarsMatch.map((v) => String(v).replace(/[{}]/g, ''));

    return (
        <section className={panelClass}>
            <div className={panelHeaderClass}>Compose WhatsApp</div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="shrink-0 space-y-4 border-b border-gray-100 p-4">
                    <div>
                        <label className={labelClass} htmlFor="whatsapp-template">
                            WhatsApp Template
                        </label>
                        <select
                            id="whatsapp-template"
                            value={selectedTemplateName}
                            onChange={(e) => onTemplateChange(e.target.value)}
                            className={fieldClass}
                            disabled={isLoadingTemplates}
                        >
                            <option value="">-- Choose a template --</option>
                            {templates.map((t) => (
                                <option key={t.id} value={t.name}>
                                    {t.name} ({t.language})
                                </option>
                            ))}
                        </select>
                        {isLoadingTemplates && <div className="mt-1 text-xs text-gray-500">Loading templates...</div>}
                    </div>
                </div>

                {selectedTemplateObj && (
                    <div className="p-4 space-y-4">
                        {selectedTemplateObj.header_content && selectedTemplateObj.header_type === 'TEXT' && (
                            <div>
                                <h4 className="text-sm font-semibold text-gray-700">Header</h4>
                                <div className="mt-1 text-sm text-gray-600 bg-gray-50 p-2 rounded border border-gray-100">
                                    {selectedTemplateObj.header_content}
                                </div>
                            </div>
                        )}
                        {needsMedia && (
                            <div>
                                <h4 className="text-sm font-semibold text-gray-700">Header Media ({selectedTemplateObj.header_type}) <span className="text-red-500">*</span></h4>
                                <input 
                                    type="file" 
                                    className="mt-1 block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                                    accept={selectedTemplateObj.header_type === 'IMAGE' ? 'image/*' : selectedTemplateObj.header_type === 'VIDEO' ? 'video/*' : '*/*'}
                                    onChange={(e) => onHeaderFileChange(e.target.files?.[0] || null)}
                                />
                                {headerFile && <p className="mt-1 text-xs text-green-600">Selected: {headerFile.name}</p>}
                            </div>
                        )}
                        <div>
                            <h4 className="text-sm font-semibold text-gray-700">Body</h4>
                            <div className="mt-1 text-sm text-gray-600 bg-gray-50 p-3 rounded border border-gray-100 whitespace-pre-wrap">
                                {selectedTemplateObj.body}
                            </div>
                        </div>
                        {bodyVars.length > 0 && (
                            <div className="bg-blue-50 p-3 rounded border border-blue-100">
                                <h4 className="text-sm font-semibold text-blue-800 mb-2">Template Variables</h4>
                                <p className="text-xs text-blue-600 mb-3">
                                    Use static text or candidate placeholders: <code>{'{first_name}'}</code>, <code>{'{full_name}'}</code>, <code>{'{company}'}</code>, <code>{'{email}'}</code>.
                                </p>
                                <div className="space-y-3">
                                    {bodyVars.map((v: string) => (
                                        <div key={v} className="flex flex-col gap-1">
                                            <label className="text-xs font-medium text-gray-700">Variable {'{{' + v + '}}'} <span className="text-red-500">*</span></label>
                                            <input 
                                                type="text"
                                                className={fieldClass}
                                                placeholder={`e.g. {first_name}`}
                                                value={variables[v] || ''}
                                                onChange={(e) => onVariableChange(v, e.target.value)}
                                            />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        {selectedTemplateObj.footer && (
                            <div>
                                <h4 className="text-sm font-semibold text-gray-700">Footer</h4>
                                <div className="mt-1 text-xs text-gray-500 bg-gray-50 p-2 rounded border border-gray-100">
                                    {selectedTemplateObj.footer}
                                </div>
                            </div>
                        )}
                        {selectedTemplateObj.buttons && selectedTemplateObj.buttons.length > 0 && (
                            <div>
                                <h4 className="text-sm font-semibold text-gray-700">Buttons</h4>
                                <div className="mt-1 flex flex-wrap gap-2">
                                    {selectedTemplateObj.buttons.map((btn: WhatsAppTemplateButton, idx: number) => (
                                        <div key={idx} className="text-xs font-medium bg-green-50 text-green-700 px-3 py-1.5 rounded-full border border-green-200">
                                            {btn.text}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {!selectedTemplateObj && !isLoadingTemplates && (
                    <div className="flex h-40 flex-col items-center justify-center text-gray-400 p-4 text-center">
                        <p>Select a WhatsApp template to view its full details here.</p>
                    </div>
                )}
            </div>
        </section>
    );
}
