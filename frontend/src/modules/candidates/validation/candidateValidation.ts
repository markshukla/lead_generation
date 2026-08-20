import { parsePhoneNumberFromString } from 'libphonenumber-js';
import type { CreateCandidatePayload } from '@/modules/candidates/services/candidateService';
import { validateExpectedJoiningDate } from '@/shared/validation/expectedJoiningDate';
import sharedLimits from './candidate_validation_constants.json';

/** Align with backend ``PHONENUMBER_DEFAULT_REGION`` (India). */
export const DEFAULT_PHONE_REGION = 'IN' as const;

export const PHONE_VALIDATION_MESSAGE =
  'Enter a valid phone number (default country: India), ';

/** Shown in phone inputs — clearly an example, not a real number. */
export const PHONE_EXAMPLE_PLACEHOLDER = 'e.g. +91 1234 567890';

/** Same keys as `backend/apps/candidates/data/candidate_validation_constants.json` — keep files in sync. */
export const C = {
  phoneDigitsMin: sharedLimits.phone_digits_min,
  phoneDigitsMax: sharedLimits.phone_digits_max,
  fullNameMinLength: sharedLimits.full_name_min_length,
  fullNameMaxLength: sharedLimits.full_name_max_length,
  notesMaxLength: sharedLimits.notes_max_length,
  yearsExperienceMax: sharedLimits.years_experience_max,
  primaryEmailMaxLength: sharedLimits.primary_email_max_length,
} as const;

/** Keep regex aligned with `backend/apps/candidates/candidate_validation.py` EMAIL_PATTERN. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

export const INVALID_EMAIL_MESSAGE =
  'Enter a valid email address (e.g. name@example.com).';

const TLD_RE = /^[a-zA-Z]{2,}$/;

/** Final domain segment after the last dot must be letters only, at least 2 chars. */
export function isValidEmailTld(email: string): boolean {
  const atIndex = email.lastIndexOf('@');
  if (atIndex === -1) return false;
  const domain = email.slice(atIndex + 1);
  const lastDot = domain.lastIndexOf('.');
  if (lastDot === -1) return false;
  const tld = domain.slice(lastDot + 1);
  return TLD_RE.test(tld);
}

export function isValidEmail(email: string): boolean {
  const t = email.trim();
  if (!t || t.length > C.primaryEmailMaxLength) return false;
  if (!EMAIL_RE.test(t)) return false;
  return isValidEmailTld(t);
}

/** Returns format error for primary email, or undefined when valid/empty. */
export function validatePrimaryEmailFormat(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!isValidEmail(trimmed)) return INVALID_EMAIL_MESSAGE;
  return undefined;
}

/** True when the input looks complete enough for live format validation. */
export function emailLooksCompleteForLiveValidation(value: string): boolean {
  const trimmed = value.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex === -1) return false;
  const domain = trimmed.slice(atIndex + 1);
  const lastDot = domain.lastIndexOf('.');
  if (lastDot === -1) return false;
  return domain.slice(lastDot + 1).length > 0;
}

export function normalizePrimaryEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE =
  'This email is already the primary email.';

export const PRIMARY_EMAIL_MATCHES_SECONDARY_MESSAGE =
  'This email is already listed as a secondary email.';

export const SECONDARY_EMAIL_ALREADY_LISTED_MESSAGE = 'This email is already listed.';

export const EMAIL_CROSS_FIELD_ERROR_MESSAGES = new Set([
  SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE,
  PRIMARY_EMAIL_MATCHES_SECONDARY_MESSAGE,
  SECONDARY_EMAIL_ALREADY_LISTED_MESSAGE,
]);

export const EMAIL_FIELD_ERROR_MESSAGES = new Set([
  INVALID_EMAIL_MESSAGE,
  ...EMAIL_CROSS_FIELD_ERROR_MESSAGES,
]);

export function secondaryEmailMatchesPrimary(email: string, primaryEmail: string): boolean {
  const normalized = normalizePrimaryEmail(email);
  if (!normalized) return false;
  return normalized === normalizePrimaryEmail(primaryEmail);
}

export function isDuplicateSecondaryEmail(
  email: string,
  existingSecondaries: string[] | undefined,
): boolean {
  const normalized = normalizePrimaryEmail(email);
  if (!normalized) return false;
  return (existingSecondaries ?? []).some(
    (existing) => normalizePrimaryEmail(existing) === normalized,
  );
}

export function primaryEmailMatchesSecondary(
  primaryEmail: string,
  secondaryEmails: string[] | undefined,
): boolean {
  const trimmed = primaryEmail.trim();
  if (!trimmed) return false;
  return (secondaryEmails ?? []).some((secondary) =>
    secondaryEmailMatchesPrimary(trimmed, secondary),
  );
}

/** Returns an error when primary email duplicates a listed secondary email. */
export function validatePrimaryEmailCrossField(
  primaryEmail: string,
  secondaryEmails: string[] | undefined,
): string | undefined {
  if (!primaryEmailMatchesSecondary(primaryEmail, secondaryEmails)) return undefined;
  return PRIMARY_EMAIL_MATCHES_SECONDARY_MESSAGE;
}

/** Live format + cross-field checks while typing. */
export function validateLiveEmailFields(
  form: CreateCandidatePayload,
  pendingSecondaryEmail: string,
): Partial<Record<'primary_email' | 'secondary_email_input' | 'secondary_emails', string>> {
  const errs: Partial<
    Record<'primary_email' | 'secondary_email_input' | 'secondary_emails', string>
  > = {};

  const primaryCross = validatePrimaryEmailCrossField(
    form.primary_email,
    form.secondary_emails,
  );
  if (primaryCross) {
    errs.primary_email = primaryCross;
  } else if (emailLooksCompleteForLiveValidation(form.primary_email)) {
    const formatError = validatePrimaryEmailFormat(form.primary_email);
    if (formatError) {
      errs.primary_email = formatError;
    }
  }

  const pending = pendingSecondaryEmail.trim();
  if (pending) {
    const pendingError = validateSecondaryEmailCandidate(
      pending,
      form.primary_email,
      form.secondary_emails,
    );
    if (pendingError) {
      const isFormatError = pendingError === INVALID_EMAIL_MESSAGE;
      const isCrossFieldError = EMAIL_CROSS_FIELD_ERROR_MESSAGES.has(pendingError);
      if (
        isCrossFieldError ||
        (isFormatError && emailLooksCompleteForLiveValidation(pending))
      ) {
        errs.secondary_email_input = pendingError;
      }
    }
  }

  if (
    !errs.primary_email &&
    form.primary_email.trim() &&
    (form.secondary_emails ?? []).some((em) =>
      secondaryEmailMatchesPrimary(em, form.primary_email),
    )
  ) {
    errs.secondary_emails = SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE;
  }

  return errs;
}

export function applyLiveEmailFieldErrors(
  previous: Partial<Record<CandidateFormFieldKey, string>>,
  live: Partial<Record<'primary_email' | 'secondary_email_input' | 'secondary_emails', string>>,
): Partial<Record<CandidateFormFieldKey, string>> {
  const next = { ...previous };
  for (const field of ['primary_email', 'secondary_email_input', 'secondary_emails'] as const) {
    if (live[field]) {
      next[field] = live[field];
      continue;
    }
    if (EMAIL_FIELD_ERROR_MESSAGES.has(next[field] ?? '')) {
      delete next[field];
    }
  }
  return next;
}

/** Returns an error message when a secondary email candidate is invalid or conflicts. */
export function validateSecondaryEmailCandidate(
  email: string,
  primaryEmail: string,
  existingSecondaries: string[] | undefined,
): string | undefined {
  const trimmed = email.trim();
  if (!trimmed) return undefined;
  if (!isValidEmail(trimmed)) {
    return INVALID_EMAIL_MESSAGE;
  }
  if (secondaryEmailMatchesPrimary(trimmed, primaryEmail)) {
    return SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE;
  }
  if (isDuplicateSecondaryEmail(trimmed, existingSecondaries)) {
    return SECONDARY_EMAIL_ALREADY_LISTED_MESSAGE;
  }
  return undefined;
}

export function isValidPhoneIfPresent(value: string): boolean {
  const t = value.trim();
  if (!t) return true;
  const parsed = parsePhoneNumberFromString(t, DEFAULT_PHONE_REGION);
  return parsed?.isValid() ?? false;
}

export function isValidOptionalHttpUrl(value: string): boolean {
  const t = value.trim();
  if (!t) return true;
  try {
    const href = /^https?:\/\//i.test(t) ? t : `https://${t}`;
    const u = new URL(href);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export type CandidateFormFieldKey =
  | keyof CreateCandidatePayload
  | 'secondary_email_input'
  | 'general';

/**
 * Full-form validation for the Add/Edit Candidate modal.
 * Messages are aligned with backend `candidate_validation.py` / serializer errors.
 */
export function validateCandidateForm(
  form: CreateCandidatePayload,
  pendingSecondaryEmail: string,
): Partial<Record<CandidateFormFieldKey, string>> {
  const errs: Partial<Record<CandidateFormFieldKey, string>> = {};

  const name = form.full_name.trim();
  if (!name) {
    errs.full_name = 'Full name is required.';
  } else if (name.length < C.fullNameMinLength) {
    errs.full_name = 'Please enter at least 2 characters.';
  } else if (name.length > C.fullNameMaxLength) {
    errs.full_name = `Full name must be ${C.fullNameMaxLength} characters or fewer.`;
  }

  const primary = form.primary_email.trim();
  if (!primary) {
    errs.primary_email = 'Email address is required.';
  } else if (primary.length > C.primaryEmailMaxLength) {
    errs.primary_email = 'Email address is too long.';
  } else {
    const formatError = validatePrimaryEmailFormat(primary);
    if (formatError) {
      errs.primary_email = formatError;
    } else {
      const primaryCross = validatePrimaryEmailCrossField(primary, form.secondary_emails);
      if (primaryCross) {
        errs.primary_email = primaryCross;
      }
    }
  }

  if (!isValidPhoneIfPresent(form.phone || '')) {
    errs.phone = PHONE_VALIDATION_MESSAGE;
  }

  const pending = pendingSecondaryEmail.trim();
  if (pending) {
    const pendingError = validateSecondaryEmailCandidate(
      pending,
      form.primary_email,
      form.secondary_emails,
    );
    if (pendingError) {
      errs.secondary_email_input = !isValidEmail(pending)
        ? 'Enter a valid email, add it, or clear the field.'
        : pendingError;
    } else {
      errs.secondary_email_input =
        'Add this email with the Add button, or clear the field before saving.';
    }
  }

  for (const em of form.secondary_emails || []) {
    if (!isValidEmail(em)) {
      errs.secondary_emails = 'One or more secondary emails are invalid. Remove or fix them.';
      break;
    }
  }

  if (
    !errs.secondary_emails &&
    primary &&
    isValidEmail(primary) &&
    (form.secondary_emails ?? []).some((em) => secondaryEmailMatchesPrimary(em, form.primary_email))
  ) {
    errs.secondary_emails = SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE;
  }

  const urlFields: { key: keyof CreateCandidatePayload; label: string }[] = [
    { key: 'linkedin_url', label: 'LinkedIn' },
    { key: 'github_url', label: 'GitHub' },
    { key: 'portfolio_url', label: 'Portfolio' },
  ];
  for (const { key, label } of urlFields) {
    const v = String(form[key] ?? '');
    if (v.trim() && !isValidOptionalHttpUrl(v)) {
      errs[key] = `Enter a valid ${label} URL (e.g. https://…), or leave blank.`;
    }
  }

  if (form.years_of_experience !== undefined && form.years_of_experience !== null) {
    const y = Number(form.years_of_experience);
    if (!Number.isFinite(y) || y < 0 || y > C.yearsExperienceMax) {
      errs.years_of_experience = `Enter a valid number between 0 and ${C.yearsExperienceMax}, or leave blank.`;
    }
  }

  for (const key of ['current_ctc', 'expected_ctc'] as const) {
    const raw = form[key];
    if (raw !== undefined && raw !== null) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        errs[key] = 'Enter a valid amount (0 or greater), or leave blank.';
      }
    }
  }

  if (form.expected_joining) {
    const joiningError = validateExpectedJoiningDate(String(form.expected_joining));
    if (joiningError) {
      errs.expected_joining = joiningError;
    }
  }

  return errs;
}

/** Single-field check for onBlur instant feedback (modal UX). */
export function validateCandidateFormField(
  field: CandidateFormFieldKey,
  form: CreateCandidatePayload,
  pendingSecondaryEmail: string,
): string | undefined {
  const all = validateCandidateForm(form, pendingSecondaryEmail);
  return all[field];
}
