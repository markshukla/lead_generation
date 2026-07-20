import { isValidEmail } from '@/modules/candidates/validation/candidateValidation';

const EMAIL_SPLIT_RE = /[,;\s]+/;

export function parseEmailTokens(raw: string): string[] {
    return raw
        .split(EMAIL_SPLIT_RE)
        .map((token) => token.trim())
        .filter(Boolean);
}

export function normalizeEmailAddress(raw: string): string | null {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed || !isValidEmail(trimmed)) {
        return null;
    }
    return trimmed;
}

export type EmailAddressListValidation =
    | { ok: true; normalized: string[] }
    | { ok: false; error: string };

export function validateEmailAddressList(
    addresses: string[],
    maxRecipients: number,
    label: string,
): EmailAddressListValidation {
    const normalized: string[] = [];
    const seen = new Set<string>();

    for (const address of addresses) {
        const trimmed = address.trim();
        if (!trimmed) continue;
        const norm = normalizeEmailAddress(trimmed);
        if (!norm) {
            return { ok: false, error: `Invalid ${label} email: ${trimmed}` };
        }
        if (seen.has(norm)) continue;
        seen.add(norm);
        normalized.push(norm);
    }

    if (normalized.length > maxRecipients) {
        return {
            ok: false,
            error: `Maximum ${maxRecipients} ${label} recipients allowed.`,
        };
    }

    return { ok: true, normalized };
}

export function addEmailsToList(
    current: string[],
    rawInput: string,
    maxRecipients: number,
    label: string,
): EmailAddressListValidation & { addresses: string[] } {
    const tokens = parseEmailTokens(rawInput);
    if (tokens.length === 0) {
        return { ok: true, normalized: current, addresses: current };
    }

    const merged = [...current];
    for (const token of tokens) {
        const norm = normalizeEmailAddress(token);
        if (!norm) {
            return { ok: false, error: `Invalid ${label} email: ${token}`, addresses: current };
        }
        if (!merged.includes(norm)) {
            merged.push(norm);
        }
    }

    const validation = validateEmailAddressList(merged, maxRecipients, label);
    if (!validation.ok) {
        return { ...validation, addresses: current };
    }
    return { ok: true, normalized: validation.normalized, addresses: validation.normalized };
}

export function formatAddressList(addresses: string[]): string {
    return addresses.length > 0 ? addresses.join(', ') : '—';
}
