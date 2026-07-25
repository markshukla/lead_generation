export {
    RESUME_AUTOFILL_ARRAY_KEYS,
    RESUME_AUTOFILL_SCALAR_KEYS,
    applyResumeAutofillToForm,
    buildResumeAutofillInfo,
    clearResumeAutofillFromForm,
    isBlankAutofillValue,
    mergeAutofillArray,
    mergeAutofillResultIntoForm,
    normalizeAutofillArray,
    resolveResumeAutofillBanners,
    subtractAutofillArray,
} from '@/modules/candidates/resume/resumeAutofillUtils';
export type { ResumeAutofillContext, ResumeAutofillFieldKey } from '@/modules/candidates/resume/resumeAutofillUtils';
