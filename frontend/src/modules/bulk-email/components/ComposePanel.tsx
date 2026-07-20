'use client';

import { useCallback, useRef, useState } from 'react';
import type { AttachmentOption, BulkEmailUploadConfig, CustomBulkEmailAttachment, EmailTemplate } from '@/modules/bulk-email/types';
import { AttachmentPanel } from '@/modules/bulk-email/components/AttachmentPanel';
import { EmailChipInput } from '@/modules/bulk-email/components/EmailChipInput';
import { RichTextEditor, type RichTextEditorHandle } from '@/modules/bulk-email/components/RichTextEditor';
import { TemplateSelector } from '@/modules/bulk-email/components/TemplateSelector';
import { VariablePanel } from '@/modules/bulk-email/components/VariablePanel';
import { fieldClass, labelClass, panelClass, panelHeaderClass } from '@/modules/bulk-email/components/shared';

const SUBJECT_MAX = 255;

type Props = {
    templates: EmailTemplate[];
    templateId: string;
    selectedTemplate: EmailTemplate;
    subject: string;
    bodyHtml: string;
    fromAccounts: { id: string; label: string }[];
    fromAccountId: string;
    attachments: AttachmentOption[];
    checkedAttachments: Set<string>;
    uploadConfig: BulkEmailUploadConfig | null;
    customAttachments: CustomBulkEmailAttachment[];
    isUploadingAttachments?: boolean;
    onTemplateChange: (templateId: string) => void;
    onSubjectChange: (value: string) => void;
    onBodyChange: (html: string) => void;
    onFromAccountChange: (id: string) => void;
    onToggleAttachment: (id: string) => void;
    onAddCustomFiles: (files: FileList) => void;
    onRemoveCustomAttachment: (localKey: string) => void;
    senderEmail?: string;
    ccAddresses: string[];
    bccAddresses: string[];
    maxCcRecipients: number;
    maxBccRecipients: number;
    onCcAddressesChange: (addresses: string[]) => void;
    onBccAddressesChange: (addresses: string[]) => void;
    disabled?: boolean;
};

export function ComposePanel({
    templates,
    templateId,
    selectedTemplate,
    subject,
    bodyHtml,
    fromAccounts,
    fromAccountId,
    attachments,
    checkedAttachments,
    uploadConfig,
    customAttachments,
    isUploadingAttachments = false,
    onTemplateChange,
    onSubjectChange,
    onBodyChange,
    onFromAccountChange,
    onToggleAttachment,
    onAddCustomFiles,
    onRemoveCustomAttachment,
    senderEmail,
    ccAddresses,
    bccAddresses,
    maxCcRecipients,
    maxBccRecipients,
    onCcAddressesChange,
    onBccAddressesChange,
    disabled = false,
}: Props) {
    const editorRef = useRef<RichTextEditorHandle>(null);
    const [highlightToken, setHighlightToken] = useState<string | null>(null);

    const handleInsertVariable = useCallback((variable: string) => {
        editorRef.current?.insertText(variable);
        setHighlightToken(variable);
        window.setTimeout(() => setHighlightToken(null), 600);
    }, []);

    return (
        <section className={panelClass}>
            <div className={panelHeaderClass}>Compose Email</div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="shrink-0 space-y-4 border-b border-gray-100 p-4">
                    <TemplateSelector
                        templates={templates}
                        value={templateId}
                        selectedTemplate={selectedTemplate}
                        onChange={onTemplateChange}
                    />
                    <div>
                        <label className={labelClass} htmlFor="bulk-email-from">
                            From
                        </label>
                        <select
                            id="bulk-email-from"
                            value={fromAccountId}
                            onChange={(e) => onFromAccountChange(e.target.value)}
                            className={fieldClass}
                        >
                            {fromAccounts.map((account) => (
                                <option key={account.id} value={account.id}>
                                    {account.label}
                                </option>
                            ))}
                        </select>
                        {senderEmail ? (
                            <p className="mt-1 text-[11px] text-gray-500">
                                Sent from {senderEmail} (shared mailbox)
                            </p>
                        ) : null}
                    </div>
                    <div className="space-y-3">
                        <EmailChipInput
                            label="CC"
                            addresses={ccAddresses}
                            maxRecipients={maxCcRecipients}
                            onChange={onCcAddressesChange}
                            disabled={disabled}
                        />
                        <EmailChipInput
                            label="BCC"
                            addresses={bccAddresses}
                            maxRecipients={maxBccRecipients}
                            onChange={onBccAddressesChange}
                            disabled={disabled}
                        />
                    </div>
                    <div>
                        <div className="mb-1.5 flex items-center justify-between">
                            <label className={labelClass} htmlFor="bulk-email-subject">
                                Subject
                            </label>
                            <span
                                className={`text-[10px] font-medium ${
                                    subject.length > SUBJECT_MAX ? 'text-rose-600' : 'text-gray-400'
                                }`}
                            >
                                {subject.length}/{SUBJECT_MAX}
                            </span>
                        </div>
                        <input
                            id="bulk-email-subject"
                            value={subject}
                            onChange={(e) => onSubjectChange(e.target.value.slice(0, SUBJECT_MAX))}
                            placeholder="Enter email subject…"
                            className={fieldClass}
                        />
                    </div>
                </div>

                <div className="flex min-h-[340px] flex-col overflow-hidden border-b border-gray-100 p-4">
                    <p className={`${labelClass} shrink-0`}>Message</p>
                    <div className="mt-1.5 h-[300px] min-h-[300px]">
                        <RichTextEditor ref={editorRef} fill value={bodyHtml} onChange={onBodyChange} />
                    </div>
                </div>

                <div className="space-y-4 p-4">
                    <VariablePanel onInsert={handleInsertVariable} highlightToken={highlightToken} />
                    <AttachmentPanel
                        attachments={attachments}
                        checked={checkedAttachments}
                        onToggle={onToggleAttachment}
                        uploadConfig={uploadConfig}
                        customAttachments={customAttachments}
                        onAddFiles={onAddCustomFiles}
                        onRemoveCustom={onRemoveCustomAttachment}
                        isUploading={isUploadingAttachments}
                    />
                </div>
            </div>
        </section>
    );
}
