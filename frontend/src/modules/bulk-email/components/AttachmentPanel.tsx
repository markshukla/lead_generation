'use client';

import { useRef } from 'react';
import { FilePlus2, Paperclip, X } from 'lucide-react';
import type { AttachmentOption, BulkEmailUploadConfig, CustomBulkEmailAttachment } from '@/modules/bulk-email/types';
import { labelClass } from '@/modules/bulk-email/components/shared';
import {
    buildAcceptAttribute,
    formatAttachmentSize,
} from '@/modules/bulk-email/utils/bulkEmailAttachmentValidation';

type Props = {
    attachments: AttachmentOption[];
    checked: Set<string>;
    onToggle: (id: string) => void;
    uploadConfig: BulkEmailUploadConfig | null;
    customAttachments: CustomBulkEmailAttachment[];
    onAddFiles: (files: FileList) => void;
    onRemoveCustom: (localKey: string) => void;
    isUploading?: boolean;
};

export function AttachmentPanel({
    attachments,
    checked,
    onToggle,
    uploadConfig,
    customAttachments,
    onAddFiles,
    onRemoveCustom,
    isUploading = false,
}: Props) {
    const inputRef = useRef<HTMLInputElement>(null);
    const uploadedCustom = customAttachments.filter((item) => item.id);
    const totalCustomBytes = uploadedCustom.reduce((sum, item) => sum + item.sizeBytes, 0);
    const maxTotalBytes = uploadConfig?.max_total_size_bytes ?? 0;

    const openFilePicker = () => {
        if (!uploadConfig || isUploading) return;
        inputRef.current?.click();
    };

    return (
        <div className="space-y-3">
            <p className={`${labelClass} flex items-center gap-1.5`}>
                <Paperclip className="h-3.5 w-3.5" />
                Attachments
            </p>

            <div className="flex flex-wrap gap-2">
                {attachments.map((attachment) => {
                    const isChecked = checked.has(attachment.id);
                    return (
                        <label
                            key={attachment.id}
                            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:shadow-sm ${
                                isChecked
                                    ? 'border-purple-200 bg-purple-50 text-purple-800'
                                    : 'border-gray-200 bg-white text-gray-600 hover:border-purple-200'
                            }`}
                        >
                            <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => onToggle(attachment.id)}
                                className="h-3.5 w-3.5 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                            />
                            {attachment.label}
                            <span className="text-[10px] text-gray-400">{attachment.sizeMb} MB</span>
                        </label>
                    );
                })}
            </div>

            <div className="border-t border-gray-100 pt-3">
                <input
                    ref={inputRef}
                    type="file"
                    multiple
                    className="hidden"
                    accept={uploadConfig ? buildAcceptAttribute(uploadConfig) : undefined}
                    onChange={(event) => {
                        const files = event.target.files;
                        if (files && files.length > 0) {
                            onAddFiles(files);
                        }
                        event.target.value = '';
                    }}
                />

                <button
                    type="button"
                    onClick={openFilePicker}
                    disabled={!uploadConfig || isUploading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 transition hover:border-purple-300 hover:bg-purple-50 hover:text-purple-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Add Files
                </button>

                {customAttachments.length === 0 ? (
                    <p className="mt-2 text-xs text-gray-400">No files selected</p>
                ) : (
                    <div className="mt-3 space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                            {uploadedCustom.length} Custom Attachment{uploadedCustom.length === 1 ? '' : 's'}
                        </p>
                        <ul className="space-y-2">
                            {customAttachments.map((attachment) => (
                                <li
                                    key={attachment.localKey}
                                    className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2"
                                >
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium text-gray-900">
                                            {attachment.filename}
                                        </p>
                                        <p className="text-xs text-gray-500">
                                            {formatAttachmentSize(attachment.sizeBytes)}
                                            {attachment.uploadProgress != null && attachment.uploadProgress < 100
                                                ? ` · Uploading ${attachment.uploadProgress}%`
                                                : ''}
                                            {attachment.errorMessage ? ` · ${attachment.errorMessage}` : ''}
                                        </p>
                                        {attachment.uploadProgress != null && attachment.uploadProgress < 100 ? (
                                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100">
                                                <div
                                                    className="h-full rounded-full bg-purple-500 transition-all"
                                                    style={{ width: `${attachment.uploadProgress}%` }}
                                                />
                                            </div>
                                        ) : null}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onRemoveCustom(attachment.localKey)}
                                        disabled={
                                            attachment.uploadProgress != null &&
                                            attachment.uploadProgress > 0 &&
                                            attachment.uploadProgress < 100
                                        }
                                        className="rounded-md p-1 text-gray-400 transition hover:bg-gray-100 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
                                        aria-label={`Remove ${attachment.filename}`}
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {uploadConfig ? (
                    <p className="mt-3 text-xs text-gray-500">
                        Total Size{' '}
                        <span className="font-medium text-gray-700">
                            {formatAttachmentSize(totalCustomBytes)} / {uploadConfig.max_total_size_mb} MB
                        </span>
                    </p>
                ) : null}
            </div>
        </div>
    );
}
