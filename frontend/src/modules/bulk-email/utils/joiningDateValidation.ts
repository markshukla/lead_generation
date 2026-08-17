import {
    BULK_EMAIL_LITERAL_JOINING_PAST_MESSAGE,
    BULK_EMAIL_MERGE_JOINING_PREFIX,
    EXPECTED_JOINING_PAST_MESSAGE,
    validateExpectedJoiningDate,
} from '@/shared/validation/expectedJoiningDate';
import type { BulkEmailRecipient } from '@/modules/bulk-email/types';

const JOINING_DATE_MERGE_TAG = /\{\{\s*joining_date\s*\}\}/i;
const HTML_TAG = /<[^>]+>/g;
const CONTEXTUAL_JOINING_LITERAL =
    /(?:expected\s+joining(?:\s+date)?|joining\s+date)\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2}|[A-Za-z]+\s+\d{1,2},\s+\d{4})/i;

export type BulkEmailJoiningValidationResult =
    | { ok: true }
    | { ok: false; message: string };

function plainTextFromHtml(value: string): string {
    return value
        .replace(HTML_TAG, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function emailUsesJoiningDateMergeTag(subject: string, bodyHtml: string): boolean {
    return JOINING_DATE_MERGE_TAG.test(`${subject}\n${bodyHtml}`);
}

function extractContextualJoiningLiteral(subject: string, bodyHtml: string): string | null {
    const text = plainTextFromHtml(`${subject}\n${bodyHtml}`);
    const match = text.match(CONTEXTUAL_JOINING_LITERAL);
    return match?.[1]?.trim() ?? null;
}

function invalidMergeTagRecipientNames(recipients: BulkEmailRecipient[]): string[] {
    return recipients
        .filter((recipient) => {
            const error = validateExpectedJoiningDate(recipient.expected_joining ?? undefined);
            return Boolean(error) || !recipient.expected_joining;
        })
        .map((recipient) => recipient.full_name.trim() || `Candidate ${recipient.id}`);
}

export function validateBulkEmailJoiningDates(input: {
    subject: string;
    bodyHtml: string;
    recipients: BulkEmailRecipient[];
}): BulkEmailJoiningValidationResult {
    const usesMergeTag = emailUsesJoiningDateMergeTag(input.subject, input.bodyHtml);
    const literal = extractContextualJoiningLiteral(input.subject, input.bodyHtml);

    if (!usesMergeTag && !literal) {
        return { ok: true };
    }

    if (literal) {
        const literalError = validateExpectedJoiningDate(literal);
        if (literalError) {
            return {
                ok: false,
                message:
                    literalError === EXPECTED_JOINING_PAST_MESSAGE
                        ? BULK_EMAIL_LITERAL_JOINING_PAST_MESSAGE
                        : literalError,
            };
        }
    }

    if (!usesMergeTag) {
        return { ok: true };
    }

    const uniqueNames = [...new Set(invalidMergeTagRecipientNames(input.recipients))].sort();
    if (uniqueNames.length) {
        return {
            ok: false,
            message: `${BULK_EMAIL_MERGE_JOINING_PREFIX} ${uniqueNames.join(', ')}`,
        };
    }

    return { ok: true };
}
