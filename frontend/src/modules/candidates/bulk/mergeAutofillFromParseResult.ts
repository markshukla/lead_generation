import type { ResumeAutofillResult } from '@/modules/candidates/services/candidateService';
import { mergeAutofillResultIntoForm as mergeAutofillResultIntoFormShared } from '@/modules/candidates/resume/resumeAutofillUtils';

/**
 * Apply first-pass resume autofill onto a fresh form.
 */
export function mergeAutofillResultIntoForm(
    result: ResumeAutofillResult | null,
    parseError: string | null,
) {
    return mergeAutofillResultIntoFormShared(result, parseError);
}
