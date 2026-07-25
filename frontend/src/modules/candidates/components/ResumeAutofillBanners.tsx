'use client';

type ResumeAutofillBannersProps = {
    parsingResume: boolean;
    resumeAutofillInfo: string | null;
    resumeAutofillError: string | null;
    onCancelParse: () => void;
};

export function ResumeAutofillBanners({
    parsingResume,
    resumeAutofillInfo,
    resumeAutofillError,
    onCancelParse,
}: ResumeAutofillBannersProps) {
    return (
        <>
            {parsingResume ? (
                <div
                    role="status"
                    aria-live="polite"
                    className="flex flex-col gap-2 rounded-lg border border-purple-100 bg-purple-50 p-3 text-sm text-purple-700 sm:flex-row sm:items-center sm:justify-between"
                >
                    <span>Parsing resume and suggesting candidate details…</span>
                    <button
                        type="button"
                        onClick={onCancelParse}
                        className="shrink-0 self-start rounded-md border border-purple-200 bg-white px-3 py-1.5 text-xs font-semibold text-purple-700 transition hover:bg-purple-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                    >
                        Stop parsing
                    </button>
                </div>
            ) : null}
            {!parsingResume && resumeAutofillInfo ? (
                <div role="status" className="rounded-lg border border-purple-100 bg-purple-50 p-3 text-sm text-purple-700">
                    {resumeAutofillInfo}
                </div>
            ) : null}
            {resumeAutofillError ? (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
                    {resumeAutofillError}
                </div>
            ) : null}
        </>
    );
}
