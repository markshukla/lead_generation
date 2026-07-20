import type { BulkEmailCoordinatorOption } from '@/modules/bulk-email/types';
import type {
    AttachmentOption,
    BulkEmailRecipient,
    BulkEmailUploadConfig,
    CampaignStats,
    CustomBulkEmailAttachment,
} from '@/modules/bulk-email/types';

export const BULK_EMAIL_FROM_AUTO = 'auto';
export const BULK_EMAIL_FROM_AUTO_LABEL = 'Auto (Each Candidate Coordinator)';

export type BulkEmailMergeMode = 'per_candidate' | 'selected_coordinator';

export type FromAccountOption = {
    id: string;
    label: string;
    coordinator?: BulkEmailCoordinatorOption;
};

export function stripHtml(html: string): string {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function computeCampaignStats(
    recipients: BulkEmailRecipient[],
    attachmentOptions: AttachmentOption[],
    checkedAttachmentIds: Set<string>,
    customAttachments: CustomBulkEmailAttachment[] = [],
    uploadConfig?: BulkEmailUploadConfig | null,
): CampaignStats {
    const selected = recipients.filter((r) => r.selected).length;
    const ready = recipients.filter((r) => r.selected && r.status === 'ready').length;
    const skipped = recipients.filter((r) => r.selected && r.status === 'skipped').length;
    const missingEmail = recipients.filter((r) => r.status === 'missing_email').length;
    const duplicate = recipients.filter((r) => r.status === 'duplicate').length;
    const invalidEmail = recipients.filter((r) => r.status === 'invalid_email').length;
    const attachmentCount = checkedAttachmentIds.size;
    const presetSizeMb = attachmentOptions
        .filter((a) => checkedAttachmentIds.has(a.id))
        .reduce((sum, item) => sum + item.sizeMb, 0);
    const customBytes = customAttachments
        .filter((item) => item.id && !item.errorMessage)
        .reduce((sum, item) => sum + item.sizeBytes, 0);
    const customSizeMb = Math.round((customBytes / (1024 * 1024)) * 10) / 10;
    const totalAttachmentSizeMb = Math.round((presetSizeMb + customSizeMb) * 10) / 10;
    const willSend = recipients.filter((r) => r.selected && r.status === 'ready').length;

    return {
        selected,
        ready,
        skipped,
        missingEmail,
        duplicate,
        invalidEmail,
        attachments: attachmentCount + customAttachments.filter((item) => item.id).length,
        estimatedSizeMb: Math.round(presetSizeMb * 10) / 10,
        customAttachmentCount: customAttachments.filter((item) => item.id).length,
        customSizeMb,
        totalAttachmentSizeMb,
        maxTotalAttachmentSizeMb: uploadConfig?.max_total_size_mb ?? 0,
        willSend,
    };
}

export function matchesRecipientFilter(
    recipient: BulkEmailRecipient,
    filter: string,
): boolean {
    if (filter === 'all') return true;
    if (filter === 'selected') return recipient.selected;
    return recipient.status === filter;
}

export function buildCoordinatorFromOptions(coordinators: BulkEmailCoordinatorOption[]): FromAccountOption[] {
    const seen = new Set<number>();
    const options: FromAccountOption[] = [];

    for (const coordinator of coordinators) {
        if (!coordinator?.id || seen.has(coordinator.id)) continue;
        seen.add(coordinator.id);
        options.push({
            id: String(coordinator.id),
            label: coordinator.label,
            coordinator,
        });
    }

    return options;
}

export function buildFromAccountOptions(coordinators: BulkEmailCoordinatorOption[]): FromAccountOption[] {
    return [
        { id: BULK_EMAIL_FROM_AUTO, label: BULK_EMAIL_FROM_AUTO_LABEL },
        ...buildCoordinatorFromOptions(coordinators),
    ];
}

export function isAutoFromSelection(fromAccountId: string): boolean {
    return fromAccountId === BULK_EMAIL_FROM_AUTO;
}

export function resolveMergePayload(fromAccountId: string): {
    merge_mode: BulkEmailMergeMode;
    merge_coordinator_id: number | null;
} {
    if (isAutoFromSelection(fromAccountId)) {
        return { merge_mode: 'per_candidate', merge_coordinator_id: null };
    }
    const coordinatorId = Number(fromAccountId);
    return {
        merge_mode: 'selected_coordinator',
        merge_coordinator_id: Number.isFinite(coordinatorId) ? coordinatorId : null,
    };
}

export function isValidFromSelection(
    fromAccountId: string,
    fromOptions: FromAccountOption[],
): boolean {
    if (!fromAccountId) return false;
    if (isAutoFromSelection(fromAccountId)) return true;
    return fromOptions.some((option) => option.id === fromAccountId);
}

export function resolveRecipientCoordinatorId(
    recipient: Pick<BulkEmailRecipient, 'candidate_coordinator_id' | 'candidate_coordinator'>,
): number | null {
    return recipient.candidate_coordinator_id ?? recipient.candidate_coordinator?.id ?? null;
}

export function resolveDefaultFromAccountId(): string {
    return BULK_EMAIL_FROM_AUTO;
}
