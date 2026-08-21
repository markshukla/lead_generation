import React from 'react';

export function WhatsAppConversationWarning() {
    return (
        <div className="mb-3 flex gap-3 rounded-lg border border-[#f3c200] bg-[#fff8e1] p-3">
            <svg className="h-5 w-5 shrink-0 text-[#d97706]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
            </svg>
            <div>
                <p className="text-sm font-bold text-[#8c4a00]">
                    This candidate does not have an active WhatsApp conversation.
                </p>
                <p className="mt-0.5 text-sm text-[#8c4a00]">
                    Select an approved template to initiate the conversation.
                </p>
            </div>
        </div>
    );
}

export function WhatsAppEmptyStateCopy() {
    return (
        <div className="pb-3 text-center">
            <p className="text-sm font-semibold text-[#647c90]">No WhatsApp conversation exists yet.</p>
            <p className="mt-0.5 text-xs text-[#8e9ca8]">
                Select an approved template to start messaging this candidate.
            </p>
        </div>
    );
}

type TemplateRecord = {
    id: number | string;
    name: string;
    category: string;
    language: string;
    header_type?: string;
    header_content?: string;
    body: string;
};

type WhatsAppTemplatePickerProps = {
    approvedTemplates: TemplateRecord[];
    isLoadingTemplates: boolean;
    selectedTemplate: TemplateRecord | null;
    onSelectTemplate: (template: TemplateRecord | null) => void;
    variables: Record<string, string>;
    onVariablesChange: (variables: Record<string, string>) => void;
    templateHeaderFile: File | null;
    onTemplateHeaderFileChange: (file: File | null) => void;
    isSendingTemplate: boolean;
    onSendTemplate: () => void;
    resolvePlaceholders: (text: string) => string;
};

function TemplateSearchRow() {
    return (
        <div className="mb-3 flex gap-2">
            <div className="relative min-w-0 flex-1">
                <input
                    type="text"
                    placeholder="Search templates..."
                    className="w-full rounded border border-gray-300 bg-white px-9 py-2 text-sm text-gray-900 focus:border-[#3498db] focus:outline-none focus:ring-1 focus:ring-[#3498db]"
                />
                <svg
                    className="absolute left-3 top-2 h-5 w-5 text-gray-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                    />
                </svg>
            </div>
            <select className="min-w-[88px] rounded border border-gray-300 bg-white px-2 py-2 text-sm font-bold text-gray-900 focus:border-[#3498db] focus:outline-none focus:ring-1 focus:ring-[#3498db]">
                <option className="font-semibold text-gray-900">ALL</option>
                <option className="font-semibold text-gray-900">MARKETING</option>
                <option className="font-semibold text-gray-900">UTILITY</option>
            </select>
        </div>
    );
}

function TemplateList({
    approvedTemplates,
    isLoadingTemplates,
    onSelectTemplate,
}: Pick<WhatsAppTemplatePickerProps, 'approvedTemplates' | 'isLoadingTemplates' | 'onSelectTemplate'>) {
    return (
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            {isLoadingTemplates && (
                <div className="p-4 text-center text-xs text-gray-500">Loading templates...</div>
            )}
            {!isLoadingTemplates && approvedTemplates.length === 0 && (
                <div className="p-4 text-center text-xs text-gray-500">No approved templates found.</div>
            )}
            {approvedTemplates.map((tpl) => (
                <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onSelectTemplate(tpl)}
                    className="flex w-full cursor-pointer items-start justify-between border-b border-gray-100 p-3 text-left transition-colors last:border-b-0 hover:bg-gray-50"
                >
                    <div className="min-w-0 pr-2">
                        <h4 className="text-sm font-bold text-gray-800">{tpl.name}</h4>
                        <p className="mt-0.5 text-[11px] text-gray-400">Category: {tpl.category}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#e8f5e9] px-2 py-0.5 text-[10px] font-bold text-[#2e7d32]">
                        {tpl.language}
                    </span>
                </button>
            ))}
        </div>
    );
}

function SelectedTemplateForm({
    selectedTemplate,
    onSelectTemplate,
    variables,
    onVariablesChange,
    templateHeaderFile,
    onTemplateHeaderFileChange,
    isSendingTemplate,
    onSendTemplate,
    resolvePlaceholders,
}: WhatsAppTemplatePickerProps & { selectedTemplate: TemplateRecord }) {
    return (
        <div className="flex flex-col space-y-3">
            <div className="flex shrink-0 items-center justify-between border-b border-gray-200/80 pb-2">
                <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                        Selected Template
                    </span>
                    <h3 className="text-sm font-bold text-gray-800">{selectedTemplate.name}</h3>
                </div>
                <button
                    type="button"
                    onClick={() => onSelectTemplate(null)}
                    className="text-xs font-semibold text-red-500 hover:text-red-600"
                >
                    Change
                </button>
            </div>

            <div className="space-y-3">
                {['IMAGE', 'DOCUMENT', 'VIDEO'].includes(selectedTemplate.header_type || '') && (
                    <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-3 shadow-inner">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-blue-500">
                            Header Media ({selectedTemplate.header_type})
                        </p>
                        <input
                            type="file"
                            accept={
                                selectedTemplate.header_type === 'IMAGE'
                                    ? 'image/*'
                                    : selectedTemplate.header_type === 'VIDEO'
                                      ? 'video/*'
                                      : '*/*'
                            }
                            onChange={(e) => onTemplateHeaderFileChange(e.target.files?.[0] || null)}
                            className="w-full cursor-pointer rounded border border-gray-300 bg-white text-xs text-gray-700 focus:outline-none"
                        />
                        {templateHeaderFile && (
                            <p className="truncate text-[10px] font-semibold text-green-600">
                                Selected: {templateHeaderFile.name}
                            </p>
                        )}
                    </div>
                )}

                {Object.keys(variables).length > 0 && (
                    <div className="space-y-2 rounded-lg border border-gray-100 bg-gray-50 p-3 shadow-inner">
                        <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-gray-500">
                            Fill Variables
                        </p>
                        <p className="mb-2 text-[10px] text-blue-600">
                            💡 <strong>Tip:</strong> Type <code>{'{first_name}'}</code>, <code>{'{company}'}</code>, or <code>{'{email}'}</code> to auto-fill the candidate's details.
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                            {Object.keys(variables).map((key) => (
                                <div key={key} className="space-y-1">
                                    <label className="block truncate text-[10px] font-bold text-gray-500">
                                        {key.startsWith('header_') ? 'Header Variable ' : 'Body Variable '}
                                        {key.replace('header_', '').replace('body_', '')}
                                    </label>
                                    <input
                                        type="text"
                                        value={variables[key]}
                                        onChange={(e) =>
                                            onVariablesChange({ ...variables, [key]: e.target.value })
                                        }
                                        className="w-full rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 focus:border-sky-500 focus:outline-none"
                                        placeholder={`Value for {{${key.replace('header_', '').replace('body_', '')}}}`}
                                    />
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Live Preview</p>
                    <div className="rounded-lg border border-[#e1dbd2] bg-[#efeae2] p-3 text-xs text-gray-700 shadow-inner">
                        <div className="ml-auto max-w-[90%] rounded-lg rounded-tr-none bg-[#d9fdd3] px-3 py-2 text-gray-800 shadow-sm">
                            {selectedTemplate.header_type === 'IMAGE' && (
                                <div className="mb-2 border-b border-gray-100 pb-2">
                                    {templateHeaderFile ? (
                                        <img
                                            src={URL.createObjectURL(templateHeaderFile)}
                                            alt="Header Preview"
                                            className="max-h-[150px] w-full rounded object-cover"
                                        />
                                    ) : selectedTemplate.header_content?.startsWith('http') ? (
                                        <img
                                            src={selectedTemplate.header_content}
                                            alt="Header Preview"
                                            className="max-h-[150px] w-full rounded object-cover"
                                        />
                                    ) : (
                                        <div className="flex h-[100px] w-full items-center justify-center rounded bg-gray-200 text-xs italic text-gray-500">
                                            [Image Attachment placeholder]
                                        </div>
                                    )}
                                </div>
                            )}
                            {selectedTemplate.header_type === 'TEXT' && selectedTemplate.header_content && (
                                <p className="mb-1 border-b border-gray-100 pb-1 font-bold">
                                    {selectedTemplate.header_content.replace(/\{\{([^}]+)\}\}/g, (match: string, p1: string) => {
                                        const val = variables['header_' + p1.trim()];
                                        return val ? resolvePlaceholders(val) : match;
                                    })}
                                </p>
                            )}
                            <p className="whitespace-pre-wrap">
                                {selectedTemplate.body.replace(/\{\{([^}]+)\}\}/g, (match: string, p1: string) => {
                                    const val = variables['body_' + p1.trim()];
                                    return val ? resolvePlaceholders(val) : match;
                                })}
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            <div className="flex shrink-0 gap-2 border-t border-gray-200/80 pt-2">
                <button
                    type="button"
                    onClick={() => onSelectTemplate(null)}
                    className="flex-1 rounded border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50"
                >
                    Back
                </button>
                <button
                    type="button"
                    onClick={onSendTemplate}
                    disabled={isSendingTemplate}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded bg-[#25d366] px-3 py-2 text-sm font-semibold text-white hover:bg-[#20ba59] disabled:cursor-not-allowed disabled:bg-gray-300"
                >
                    {isSendingTemplate ? 'Sending...' : 'Send WhatsApp'}
                </button>
            </div>
        </div>
    );
}

export function WhatsAppTemplatePicker(props: WhatsAppTemplatePickerProps) {
    if (props.selectedTemplate) {
        return <SelectedTemplateForm {...props} selectedTemplate={props.selectedTemplate} />;
    }

    return (
        <>
            <TemplateSearchRow />
            <TemplateList
                approvedTemplates={props.approvedTemplates}
                isLoadingTemplates={props.isLoadingTemplates}
                onSelectTemplate={props.onSelectTemplate}
            />
        </>
    );
}

export function WhatsAppEmptyWorkspace(props: WhatsAppTemplatePickerProps) {
    return (
        <div className="flex h-0 min-h-0 flex-1 flex-col overflow-hidden bg-[#efeae2]">
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 pb-4 sm:px-4 [scrollbar-gutter:stable]">
                <WhatsAppEmptyStateCopy />
                <WhatsAppConversationWarning />
                <WhatsAppTemplatePicker {...props} />
            </div>
        </div>
    );
}
