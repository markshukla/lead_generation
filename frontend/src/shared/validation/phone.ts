import { parsePhoneNumberFromString } from 'libphonenumber-js';
import sharedLimits from '@/modules/candidates/validation/candidate_validation_constants.json';

/** Align with backend ``PHONENUMBER_DEFAULT_REGION`` (India). */
export const DEFAULT_PHONE_REGION = 'IN' as const;

/** Same text as backend ``core.phone_validation.INVALID_PHONE_MESSAGE``. */
export const PHONE_VALIDATION_MESSAGE =
  'The phone number must be a valid national or international phone number.';

/** Shown in phone inputs — clearly an example, not a real number. */
export const PHONE_EXAMPLE_PLACEHOLDER = 'e.g. +91 1234 567890';

/** Early reject before parse — matches backend ``core.phone_validation._MIN_PHONE_DIGITS``. */
const MIN_PARSE_DIGITS = 7;
const MIN_POSSIBLE_DIGITS = sharedLimits.phone_digits_min;

function digitCount(value: string): number {
  return (value.match(/\d/g) ?? []).length;
}

/**
 * Optional phone: blank → null; otherwise parse with default region and return E.164.
 * Mirrors backend ``core.phone_validation.validate_phone_optional``.
 */
export function normalizePhoneOptional(value: string | null | undefined): string | null {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/[a-zA-Z]/.test(raw)) {
    throw new Error(PHONE_VALIDATION_MESSAGE);
  }
  const digits = digitCount(raw);
  if (digits < MIN_PARSE_DIGITS) {
    throw new Error(PHONE_VALIDATION_MESSAGE);
  }
  const parsed = parsePhoneNumberFromString(
    raw,
    raw.startsWith('+') ? undefined : DEFAULT_PHONE_REGION,
  );
  if (!parsed) {
    throw new Error(PHONE_VALIDATION_MESSAGE);
  }
  if (parsed.isValid()) {
    return parsed.format('E.164');
  }
  if (parsed.isPossible() && digits >= MIN_POSSIBLE_DIGITS) {
    return parsed.format('E.164');
  }
  throw new Error(PHONE_VALIDATION_MESSAGE);
}

export function isValidPhoneIfPresent(value: string): boolean {
  try {
    normalizePhoneOptional(value);
    return true;
  } catch {
    return false;
  }
}

/** Returns true when save/update should be blocked (and notifies via callback). */
export function blockInvalidPhoneSave(
  value: string | null | undefined,
  notify: (message: string) => void,
): boolean {
  if (isValidPhoneIfPresent(value ?? '')) return false;
  notify(PHONE_VALIDATION_MESSAGE);
  return true;
}
