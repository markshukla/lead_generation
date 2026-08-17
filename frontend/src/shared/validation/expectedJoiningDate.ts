export const EXPECTED_JOINING_PAST_MESSAGE =
    'Expected joining date cannot be earlier than today.';

export const BULK_EMAIL_LITERAL_JOINING_PAST_MESSAGE =
    'Expected joining date in the email cannot be earlier than today.';

export const BULK_EMAIL_MERGE_JOINING_PREFIX = 'Expected joining must be today or later for:';

export function todayDateInputValue(referenceDate: Date = new Date()): string {
    const year = referenceDate.getFullYear();
    const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
    const day = String(referenceDate.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function parseExpectedJoiningInput(value: string): Date | null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const iso = trimmed.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        const [year, month, day] = iso.split('-').map(Number);
        const parsed = new Date(year, month - 1, day);
        if (
            parsed.getFullYear() === year &&
            parsed.getMonth() === month - 1 &&
            parsed.getDate() === day
        ) {
            return parsed;
        }
    }
    const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (slashMatch) {
        const day = Number(slashMatch[1]);
        const month = Number(slashMatch[2]);
        const year = Number(slashMatch[3]);
        const parsed = new Date(year, month - 1, day);
        if (
            parsed.getFullYear() === year &&
            parsed.getMonth() === month - 1 &&
            parsed.getDate() === day
        ) {
            return parsed;
        }
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function validateExpectedJoiningDate(value?: string | null): string | undefined {
    if (!value || !String(value).trim()) return undefined;
    const parsed = parseExpectedJoiningInput(String(value));
    if (!parsed) return 'Enter a valid date.';
    const today = todayDateInputValue();
    const candidate = todayDateInputValue(parsed);
    if (candidate < today) return EXPECTED_JOINING_PAST_MESSAGE;
    return undefined;
}

/** Returns true when save/update should be blocked (and notifies via callback). */
export function blockInvalidExpectedJoiningSave(
    value: string | null | undefined,
    notify: (message: string) => void,
): boolean {
    const error = validateExpectedJoiningDate(value);
    if (!error) return false;
    notify(error);
    return true;
}
