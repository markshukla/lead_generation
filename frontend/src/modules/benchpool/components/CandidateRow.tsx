'use client';

import { memo, useRef, type ReactNode } from 'react';
import { FileEdit, FileText, Mail, Trash2 } from 'lucide-react';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { BenchPoolStatusSelect } from '@/modules/benchpool/components/BenchPoolStatusSelect';
import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import {
    formatAdditionalInformation,
    formatCtc,
    formatDateShort,
    formatRecruiterName,
    getAvatarColor,
    getInitials,
    summarizeList,
} from '@/modules/benchpool/utils/formatters';
import {
    BENCHPOOL_INLINE_SOURCE_LABELS,
    BENCHPOOL_INLINE_SOURCE_OPTIONS,
    type BenchPoolInlineEditableField,
    type InlineBenchPoolDraft,
} from '@/modules/benchpool/inlineEdit/benchpoolInlineEdit';
import { TextOverflowTooltip } from '@/components/ui/TextOverflowTooltip';
import { LocationSuggestInput } from '@/components/ui/LocationSuggestInput';
import { InstantHoverTooltip } from '@/components/ui/InstantHoverTooltip';
import { todayDateInputValue } from '@/shared/validation/expectedJoiningDate';
import { TABLE_ACTIONS_CELL_CLASS } from '@/shared/table/tableStyles';
import { EDITABLE_CELL, INLINE_INPUT, INLINE_SELECT } from '@/shared/inlineEdit/inlineEditStyles';
import { cn } from '@/lib/utils';

const ROW_CLICK_DELAY_MS = 250;

export type BenchPoolRowInlineEdit = {
    inlineDraft: InlineBenchPoolDraft | null;
    editingCell: { id: string; field: BenchPoolInlineEditableField } | null;
    startEdit: (candidate: BenchPoolCandidate, field: BenchPoolInlineEditableField) => void;
    updateDraft: (key: keyof InlineBenchPoolDraft & string, value: string) => void;
    isEditing: (candidate: BenchPoolCandidate, field: BenchPoolInlineEditableField) => boolean;
    handleInlineKeyDown: (
        e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
        candidate: BenchPoolCandidate,
    ) => void;
    renderControls: (candidate: BenchPoolCandidate, field: BenchPoolInlineEditableField) => ReactNode;
};

export const CandidateRow = memo(function CandidateRow({
    candidate,
    selected,
    contactActive,
    inlineEdit,
    onSelect,
    onClick,
    onContact,
    onEdit,
    onDelete,
    onResumeUnavailable,
}: {
    candidate: BenchPoolCandidate;
    selected: boolean;
    contactActive?: boolean;
    inlineEdit: BenchPoolRowInlineEdit;
    onSelect: (checked: boolean) => void;
    onClick?: () => void;
    onContact: () => void;
    onEdit: () => void;
    onDelete: () => void;
    onResumeUnavailable?: (message: string) => void;
}) {
    const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const color = getAvatarColor(candidate.full_name);
    const initials = getInitials(candidate.full_name);
    const skills = summarizeList(candidate.skills);
    const tags = summarizeList(candidate.tags);
    const exp =
        candidate.years_of_experience != null && candidate.years_of_experience !== ''
            ? `${candidate.years_of_experience} yrs`
            : '—';

    const cell = 'whitespace-nowrap px-3 py-3 text-sm text-gray-600';
    const rowHighlighted = selected || contactActive;
    const isAnyInlineEditing = inlineEdit.editingCell?.id === String(candidate.id);
    const { inlineDraft, startEdit, updateDraft, isEditing, handleInlineKeyDown, renderControls } = inlineEdit;

    const clearPendingRowClick = () => {
        if (clickTimerRef.current) {
            clearTimeout(clickTimerRef.current);
            clickTimerRef.current = null;
        }
    };

    const handleRowClick = () => {
        if (!onClick || isAnyInlineEditing) return;
        clearPendingRowClick();
        clickTimerRef.current = setTimeout(() => {
            clickTimerRef.current = null;
            onClick();
        }, ROW_CLICK_DELAY_MS);
    };

    const handleRowDoubleClick = () => {
        clearPendingRowClick();
    };

    const isolateCellClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        clearPendingRowClick();
    };

    const handleEditableCellDoubleClick = (
        e: React.MouseEvent,
        field: BenchPoolInlineEditableField,
    ) => {
        e.stopPropagation();
        e.preventDefault();
        clearPendingRowClick();
        startEdit(candidate, field);
    };

    const readOnlyCell = (value: string, className?: string) => (
        <td className={cn(cell, className)} onClick={isolateCellClick}>
            <TextOverflowTooltip text={value} className="text-sm text-gray-600" />
        </td>
    );

    const listSummaryCell = (
        summary: { text: string; title: string },
        maxWidthClass = 'max-w-[160px]',
    ) => (
        <td
            className={cn(cell, 'text-[11px] text-gray-600', maxWidthClass)}
            onClick={isolateCellClick}
        >
            {!summary.title ? (
                <span className="text-gray-300">—</span>
            ) : (
                <InstantHoverTooltip content={summary.title}>
                    <span className="block min-w-0 truncate">{summary.text}</span>
                </InstantHoverTooltip>
            )}
        </td>
    );

    const editableInputCell = (
        field: BenchPoolInlineEditableField,
        display: ReactNode,
        options?: {
            className?: string;
            inputType?: 'text' | 'number' | 'date';
            placeholder?: string;
            draftKey?: keyof InlineBenchPoolDraft & string;
            min?: string;
        },
    ) => {
        const draftKey = options?.draftKey ?? field;
        const inputType = options?.inputType ?? 'text';
        return (
            <td
                className={cn(cell, EDITABLE_CELL, options?.className)}
                onDoubleClick={(e) => handleEditableCellDoubleClick(e, field)}
                title="Double-click to edit this field"
            >
                {isEditing(candidate, field) && inlineDraft ? (
                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <input
                            type={inputType}
                            value={inlineDraft[draftKey]}
                            onChange={(e) => updateDraft(draftKey, e.target.value)}
                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                            onClick={(e) => e.stopPropagation()}
                            className={INLINE_INPUT}
                            placeholder={options?.placeholder}
                            min={options?.min}
                        />
                        {renderControls(candidate, field)}
                    </div>
                ) : (
                    display
                )}
            </td>
        );
    };

    const editableLocationCell = (
        field: 'current_location' | 'preferred_location',
        display: ReactNode,
        placeholder: string,
    ) => (
        <td
            className={cn(cell, EDITABLE_CELL)}
            onDoubleClick={(e) => handleEditableCellDoubleClick(e, field)}
            title="Double-click to edit this field"
        >
            {isEditing(candidate, field) && inlineDraft ? (
                <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                    <LocationSuggestInput
                        value={inlineDraft[field]}
                        onChange={(next) => updateDraft(field, next)}
                        placeholder={placeholder}
                        className={INLINE_INPUT}
                    />
                    {renderControls(candidate, field)}
                </div>
            ) : (
                display
            )}
        </td>
    );

    return (
        <tr
            className={cn(
                'group transition-colors hover:bg-purple-50/40 focus-within:bg-purple-50/40',
                onClick && 'cursor-pointer',
                rowHighlighted && 'bg-purple-50/60',
            )}
            {...(onClick
                ? {
                      onClick: handleRowClick,
                      onDoubleClick: handleRowDoubleClick,
                      tabIndex: 0,
                      onKeyDown: (e: React.KeyboardEvent<HTMLTableRowElement>) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (!isAnyInlineEditing) onClick();
                          }
                      },
                  }
                : {})}
            aria-selected={selected}
        >
            <td className="w-10 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                <input
                    type="checkbox"
                    checked={selected}
                    onChange={(e) => onSelect(e.target.checked)}
                    aria-label={`Select ${candidate.full_name}`}
                    className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                />
            </td>
            <td
                className={cn('min-w-[200px] px-3 py-3', EDITABLE_CELL)}
                onDoubleClick={(e) => handleEditableCellDoubleClick(e, 'full_name')}
                title="Double-click to edit this field"
            >
                {isEditing(candidate, 'full_name') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <input
                            type="text"
                            value={inlineDraft.full_name}
                            onChange={(e) => updateDraft('full_name', e.target.value)}
                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                            onClick={(e) => e.stopPropagation()}
                            className={INLINE_INPUT}
                            placeholder="Full name"
                        />
                        {renderControls(candidate, 'full_name')}
                    </div>
                ) : (
                    <div className="flex items-center gap-3">
                        <div
                            className={cn(
                                'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                                color.bg,
                                color.text,
                            )}
                        >
                            {initials}
                        </div>
                        <TextOverflowTooltip text={candidate.full_name} className="text-sm font-semibold text-gray-900" />
                    </div>
                )}
            </td>
            <td className={cell} onClick={(e) => e.stopPropagation()}>
                <BenchPoolStatusSelect candidateId={candidate.id} status={candidate.status} />
            </td>
            {editableInputCell(
                'primary_email',
                <TextOverflowTooltip text={candidate.primary_email || '—'} className="text-sm text-gray-600" />,
                { placeholder: 'Primary email' },
            )}
            {editableInputCell('phone', candidate.phone || <span className="text-gray-300">—</span>, {
                placeholder: 'Phone',
            })}
            {editableInputCell('current_title', <TextOverflowTooltip text={candidate.current_title || ''} />, {
                placeholder: 'Current title',
            })}
            {editableInputCell('current_company', <TextOverflowTooltip text={candidate.current_company || ''} />, {
                placeholder: 'Current company',
            })}
            {editableInputCell('current_designation', <TextOverflowTooltip text={candidate.current_designation || ''} />, {
                placeholder: 'Current designation',
            })}
            {editableInputCell('industry_designation', <TextOverflowTooltip text={candidate.industry_designation || ''} />, {
                placeholder: 'Industry designation',
            })}
            {editableLocationCell('current_location', <TextOverflowTooltip text={candidate.current_location || ''} />, 'Current location')}
            {editableLocationCell('preferred_location', <TextOverflowTooltip text={candidate.preferred_location || ''} />, 'Preferred location')}
            <td
                className={cn(cell, EDITABLE_CELL)}
                onDoubleClick={(e) => handleEditableCellDoubleClick(e, 'source')}
                title="Double-click to edit this field"
            >
                {isEditing(candidate, 'source') && inlineDraft ? (
                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <select
                            value={inlineDraft.source}
                            onChange={(e) => updateDraft('source', e.target.value)}
                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                            onClick={(e) => e.stopPropagation()}
                            className={INLINE_SELECT}
                        >
                            {BENCHPOOL_INLINE_SOURCE_OPTIONS.map((s) => (
                                <option key={s.value} value={s.value}>
                                    {s.label}
                                </option>
                            ))}
                        </select>
                        {renderControls(candidate, 'source')}
                    </div>
                ) : (
                    <TextOverflowTooltip
                        text={
                            candidate.source
                                ? (BENCHPOOL_INLINE_SOURCE_LABELS[candidate.source.toLowerCase()] ?? candidate.source)
                                : '—'
                        }
                        className="text-sm text-gray-600"
                    />
                )}
            </td>
            {editableInputCell(
                'years_of_experience',
                <span>{exp}</span>,
                { inputType: 'number', placeholder: 'Years', draftKey: 'years_of_experience' },
            )}
            {listSummaryCell(skills, 'max-w-[160px]')}
            {listSummaryCell(tags, 'max-w-[120px]')}
            {editableInputCell('notice_period', candidate.notice_period || '—', { placeholder: 'Notice period' })}
            {editableInputCell('current_ctc', formatCtc(candidate.current_ctc), {
                inputType: 'number',
                placeholder: 'Current CTC',
            })}
            {editableInputCell('expected_ctc', formatCtc(candidate.expected_ctc), {
                inputType: 'number',
                placeholder: 'Expected CTC',
            })}
            {editableInputCell('expected_joining', formatDateShort(candidate.expected_joining), {
                inputType: 'date',
                placeholder: 'Expected joining',
                min: todayDateInputValue(),
            })}
            <td className={cell} onClick={(e) => e.stopPropagation()}>
                {candidate.resume ? (
                    <DocumentOpenButton
                        href={candidate.resume}
                        savedHref={candidate.resume}
                        previewFetchHref={benchpoolService.resumeFileUrl(candidate.id)}
                        resourceName="resume"
                        title="Preview resume"
                        onUnavailable={onResumeUnavailable}
                    >
                        <FileText className="h-4 w-4" aria-hidden />
                    </DocumentOpenButton>
                ) : (
                    <span className="text-xs text-gray-300">—</span>
                )}
            </td>
            <td className={cell} onClick={(e) => e.stopPropagation()}>
                {candidate.offer_letter ? (
                    <DocumentOpenButton
                        href={candidate.offer_letter}
                        savedHref={candidate.offer_letter}
                        resourceName="offer letter"
                        title="Preview offer letter"
                        onUnavailable={onResumeUnavailable}
                    >
                        <FileText className="h-4 w-4" aria-hidden />
                    </DocumentOpenButton>
                ) : (
                    <span className="text-xs text-gray-300">—</span>
                )}
            </td>
            {readOnlyCell(candidate.bulk_import_state || '—')}
            {readOnlyCell(formatAdditionalInformation(candidate.additional_information))}
            {readOnlyCell(formatRecruiterName(candidate.user))}
            {readOnlyCell(formatDateShort(candidate.created_at))}
            {readOnlyCell(formatDateShort(candidate.updated_at))}
            <td
                className={cn(
                    TABLE_ACTIONS_CELL_CLASS,
                    rowHighlighted ? 'bg-purple-50/60' : 'bg-white group-hover:bg-purple-50/50',
                )}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-end gap-0.5">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onContact();
                        }}
                        title="Message"
                        aria-label={`Message ${candidate.full_name}`}
                        className="rounded-md p-1.5 text-purple-500 transition-colors hover:bg-purple-100"
                    >
                        <Mail className="w-3.5 h-3.5" aria-hidden />
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onEdit();
                        }}
                        title="Edit"
                        aria-label={`Edit ${candidate.full_name}`}
                        className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
                    >
                        <FileEdit className="w-3.5 h-3.5" aria-hidden />
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onDelete();
                        }}
                        title="Delete"
                        aria-label={`Delete ${candidate.full_name}`}
                        className="rounded-md p-1.5 text-red-400 transition-colors hover:bg-red-50 hover:text-red-600"
                    >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden />
                    </button>
                </div>
            </td>
        </tr>
    );
});
