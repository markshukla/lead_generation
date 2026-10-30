import React from 'react';
import type { BulkEmailRecipient } from '@/modules/bulk-email/types';
import { panelClass, panelHeaderClass } from '@/modules/bulk-email/components/shared';
import type { WhatsAppTemplateButton, WhatsAppTemplateRecord } from '@/modules/whatsapp/types';

type Props = {
    selectedTemplateObj: WhatsAppTemplateRecord | null;
    recipient: BulkEmailRecipient | null;
    variables?: Record<string, string>;
    headerFile?: File | null;
    loading?: boolean;
    errorMessage?: string | null;
};

const FALLBACK_RECIPIENT: BulkEmailRecipient = {
    id: 0,
    full_name: 'Candidate Name',
    job_title: 'Job Title',
    company_name: 'Company',
    email: 'candidate@example.com',
    phone: '+1234567890',
    candidate_status: 'New',
    status: 'ready',
    resume_attached: true,
    email_valid: true,
    shortlisted: true,
    selected: true,
};

export function WhatsAppPreview({
    selectedTemplateObj,
    recipient,
    variables = {},
    headerFile = null,
    loading = false,
    errorMessage = null,
}: Props) {
    const activeRecipient = recipient ?? FALLBACK_RECIPIENT;
    
    // Resolve placeholders in custom variable text
    const resolvePlaceholders = (text: string) => {
        if (!text) return '';
        let res = text;
        const firstName = activeRecipient.full_name.split(' ')[0] || 'Candidate';
        res = res.replace(/\{first_name\}/g, firstName);
        res = res.replace(/\{full_name\}/g, activeRecipient.full_name);
        res = res.replace(/\{company\}/g, activeRecipient.company_name || 'your company');
        res = res.replace(/\{email\}/g, activeRecipient.email || '');
        return res;
    };

    const renderPreviewText = (text: string) => {
        if (!text) return '';
        let replaced = text;
        
        // Find all {{x}} patterns
        const matches = text.match(/\{\{(\d+)\}\}/g);
        if (matches) {
            matches.forEach(match => {
                const varIndex = match.replace(/[{}]/g, '');
                // If user typed something in the variable input, use it (and resolve placeholders)
                if (variables[varIndex] !== undefined) {
                    replaced = replaced.replace(match, resolvePlaceholders(variables[varIndex]));
                }
            });
        }
        return replaced;
    };

    const previewImageUrl = React.useMemo(() => {
        if (headerFile && headerFile.type.startsWith('image/')) {
            return URL.createObjectURL(headerFile);
        }
        if (selectedTemplateObj?.header_type === 'IMAGE' && selectedTemplateObj?.header_content?.startsWith('http')) {
            return selectedTemplateObj.header_content;
        }
        return null;
    }, [headerFile, selectedTemplateObj]);

    return (
        <section className={panelClass}>
            <div className={panelHeaderClass}>Preview</div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 bg-[#efeae2]"> {/* WhatsApp background color */}
                <div className="mx-auto flex h-full min-h-0 w-full max-w-sm flex-col overflow-hidden">
                    <div className="min-h-0 flex-1 overflow-y-auto py-4">
                        {loading ? (
                            <p className="text-sm text-gray-500 text-center mt-10">Rendering preview…</p>
                        ) : errorMessage ? (
                            <p className="text-sm text-red-600 text-center mt-10">{errorMessage}</p>
                        ) : !selectedTemplateObj ? (
                            <p className="text-sm text-gray-500 text-center mt-10">Select a template to preview.</p>
                        ) : (
                            <div className="bg-white rounded-lg p-3 shadow-sm relative max-w-[85%] border border-gray-100">
                                {/* Simulated WhatsApp Message Bubble */}
                                {previewImageUrl ? (
                                    <div className="mb-2 rounded-t-lg overflow-hidden border border-gray-100">
                                        <img src={previewImageUrl} alt="Header Preview" className="w-full h-auto object-cover max-h-48" />
                                    </div>
                                ) : selectedTemplateObj.header_content && selectedTemplateObj.header_type === 'TEXT' ? (
                                    <div className="font-semibold text-gray-800 mb-1 text-sm">
                                        {renderPreviewText(selectedTemplateObj.header_content)}
                                    </div>
                                ) : null}
                                <div className="text-gray-800 text-sm whitespace-pre-wrap leading-relaxed">
                                    {renderPreviewText(selectedTemplateObj.body ?? '')}
                                </div>
                                {selectedTemplateObj.footer && (
                                    <div className="text-xs text-gray-500 mt-2">
                                        {renderPreviewText(selectedTemplateObj.footer)}
                                    </div>
                                )}
                                <div className="text-[10px] text-gray-400 text-right mt-1">
                                    Preview
                                </div>

                                {selectedTemplateObj.buttons && selectedTemplateObj.buttons.length > 0 && (
                                    <div className="mt-2 flex flex-col gap-1 border-t pt-2">
                                        {selectedTemplateObj.buttons.map((btn: WhatsAppTemplateButton, idx: number) => (
                                            <div key={idx} className="text-center text-[#00a884] text-sm font-medium py-1 hover:bg-gray-50 rounded cursor-pointer">
                                                {btn.text}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
}
