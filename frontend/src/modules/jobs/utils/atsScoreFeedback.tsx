import type { ReactNode } from 'react';
import type { CandidateJobAtsFeedback } from '@/modules/candidates/services/candidateService';

const CRITERION_ROWS: Array<{ key: string; label: string }> = [
    { key: 'mandatory_skills', label: 'Mandatory Skills' },
    { key: 'optional_skills', label: 'Optional Skills' },
    { key: 'experience', label: 'Experience Match' },
    { key: 'salary', label: 'Salary Match' },
    { key: 'location', label: 'Location Match' },
    { key: 'notice_period', label: 'Notice Period' },
    { key: 'work_from_office', label: 'Work From Office' },
    { key: 'permanent_employee', label: 'Permanent Employee' },
];

function isErrorFeedback(feedback: CandidateJobAtsFeedback | null | undefined): boolean {
    if (!feedback || typeof feedback !== 'object') return false;
    if (feedback.code) return true;
    if (
        feedback.error &&
        !feedback.adjustment_details &&
        !feedback.mandatory_skills &&
        (feedback.raw_score === 0 || feedback.raw_score === '0' || feedback.raw_score == null)
    ) {
        return true;
    }
    return false;
}

function formatPenalty(value: unknown): string | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    const n = typeof value === 'number' ? value : Number(String(value));
    if (!Number.isFinite(n) || n === 0) return undefined;
    return n > 0 ? `+${n}` : String(n);
}

function buildSuccessAtsTooltipContent(feedback: CandidateJobAtsFeedback): ReactNode {
    const adj = feedback.adjustment_details;
    const penalties = adj?.penalties;
    const baseScore = feedback.score ?? adj?.baseScore;
    const finalScore =
        adj?.finalScore ??
        feedback.raw_score ??
        feedback.normalized_score ??
        feedback.total_score?.replace('/100', '');

    const criteria = CRITERION_ROWS.map(({ key, label }) => {
        const value = feedback[key];
        if (value === null || value === undefined || value === '') return null;
        return { label, value: String(value) };
    }).filter(Boolean) as Array<{ label: string; value: string }>;

    const penaltyRows = [
        { label: 'Gap Penalty', value: formatPenalty(penalties?.gaps ?? adj?.gapPenalty) },
        { label: 'Keyword Penalty', value: formatPenalty(penalties?.keywords ?? adj?.keywordPenalty) },
        { label: 'Improvement Penalty', value: formatPenalty(penalties?.improvements) },
        { label: 'Total Penalty', value: formatPenalty(penalties?.total) },
    ].filter((row) => row.value != null);

    const gaps = Array.isArray(feedback.gaps) ? feedback.gaps : adj?.gaps;
    const missingKeywords = Array.isArray(feedback.missingKeywords)
        ? feedback.missingKeywords
        : adj?.missingKeywords;

    return (
        <div className="text-left">
            <div className="sticky top-0 z-10 -mx-3 -mt-2 mb-2 border-b border-gray-100 bg-white px-3 py-2">
                <p className="font-semibold text-emerald-700">ATS Score Breakdown</p>
            </div>
            <div className="space-y-2">
                {finalScore != null && finalScore !== '' ? (
                <p className="text-gray-900">
                    Final Score: <span className="font-semibold">{finalScore}</span>
                </p>
            ) : null}

            {criteria.length > 0 ? (
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        Score Distribution
                    </p>
                    <ul className="mt-0.5 space-y-0.5 text-gray-800">
                        {criteria.map((row) => (
                            <li key={row.label}>
                                {row.label}: <span className="font-medium">{row.value}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}

            {baseScore != null || adj?.adjustment != null || penaltyRows.length > 0 ? (
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        AI Adjustments
                    </p>
                    <ul className="mt-0.5 space-y-0.5 text-gray-800">
                        {baseScore != null && baseScore !== '' ? (
                            <li>
                                Base Score: <span className="font-medium">{String(baseScore)}</span>
                            </li>
                        ) : null}
                        {adj?.adjustment != null && adj.adjustment !== '' ? (
                            <li>
                                Adjustment: <span className="font-medium">{String(adj.adjustment)}</span>
                            </li>
                        ) : null}
                        {penaltyRows.map((row) => (
                            <li key={row.label}>
                                {row.label}: <span className="font-medium">{row.value}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}

            {feedback.matchReason ? (
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Summary</p>
                    <p className="text-gray-800">{feedback.matchReason}</p>
                </div>
            ) : null}

            {Array.isArray(gaps) && gaps.length > 0 ? (
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Gaps</p>
                    <ul className="mt-0.5 list-inside list-disc space-y-0.5 text-gray-700">
                        {gaps.map((gap) => (
                            <li key={gap}>{gap}</li>
                        ))}
                    </ul>
                </div>
            ) : null}

            {Array.isArray(missingKeywords) && missingKeywords.length > 0 ? (
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        Missing Keywords
                    </p>
                    <p className="text-gray-700">{missingKeywords.join(', ')}</p>
                </div>
            ) : null}
            </div>
        </div>
    );
}

export function buildAtsTooltipContent(
    feedback: CandidateJobAtsFeedback | null | undefined,
    options?: { candidateName?: string; fallbackScore?: string },
): ReactNode | undefined {
    if (!feedback || typeof feedback !== 'object') {
        if (options?.fallbackScore) {
            return `ATS match score: ${options.fallbackScore}`;
        }
        return undefined;
    }

    if (isErrorFeedback(feedback)) {
        const title = feedback.title || feedback.error || 'Scoring Error';
        const message = feedback.message || feedback.matchReason || 'Unable to compute ATS score.';
        const fixes = Array.isArray(feedback.suggested_fix) ? feedback.suggested_fix : [];

        return (
            <div className="space-y-2 text-left">
                <p className="font-semibold text-red-700">❌ {title}</p>
                {options?.candidateName ? (
                    <p className="text-gray-700">
                        Candidate: <span className="font-medium">{options.candidateName}</span>
                    </p>
                ) : null}
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Reason</p>
                    <p className="text-gray-800">{message}</p>
                </div>
                {feedback.code ? (
                    <p className="text-[10px] font-mono text-gray-400">Code: {feedback.code}</p>
                ) : null}
                {fixes.length > 0 ? (
                    <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                            Suggested fix
                        </p>
                        <ul className="mt-0.5 list-inside list-disc space-y-0.5 text-gray-700">
                            {fixes.map((fix) => (
                                <li key={fix}>{fix}</li>
                            ))}
                        </ul>
                    </div>
                ) : null}
            </div>
        );
    }

    const hasSuccessBreakdown =
        feedback.adjustment_details ||
        feedback.mandatory_skills ||
        feedback.score != null ||
        feedback.matchReason;

    if (hasSuccessBreakdown) {
        return buildSuccessAtsTooltipContent(feedback);
    }

    const skip = new Set([
        'raw_score',
        'normalized_score',
        'scoring_version',
        'mandatory_gate_triggered',
        'score_before_cap',
        'mandatory_match_ratio',
        'mandatory_skills_meta',
        'optional_skills_meta',
        'total_score',
        'code',
        'title',
        'message',
        'matchReason',
        'suggested_fix',
        'details',
        'candidate_id',
        'job_id',
        'subScores',
        'improvements',
    ]);
    const lines: string[] = [];
    for (const [key, val] of Object.entries(feedback)) {
        if (skip.has(key) || key.endsWith('_meta')) continue;
        if (val === null || val === undefined || val === '') continue;
        if (typeof val === 'object') continue;
        lines.push(`${key.replace(/_/g, ' ')}: ${val}`);
    }
    return lines.length > 0
        ? lines.join('\n')
        : options?.fallbackScore
          ? `ATS match score: ${options.fallbackScore}`
          : undefined;
}

export function buildAtsTooltipPlainText(
    feedback: CandidateJobAtsFeedback | null | undefined,
    options?: { candidateName?: string; fallbackScore?: string },
): string | undefined {
    const content = buildAtsTooltipContent(feedback, options);
    if (typeof content === 'string') return content;
    if (!feedback || !isErrorFeedback(feedback)) {
        if (!feedback) return options?.fallbackScore ? `ATS match score: ${options.fallbackScore}` : undefined;

        const lines: string[] = ['ATS Score Breakdown'];
        const finalScore =
            feedback.adjustment_details?.finalScore ??
            feedback.raw_score ??
            feedback.normalized_score;
        if (finalScore != null) lines.push(`Final Score: ${finalScore}`);

        for (const { key, label } of CRITERION_ROWS) {
            const value = feedback[key];
            if (value != null && value !== '') lines.push(`${label}: ${value}`);
        }

        const baseScore = feedback.score ?? feedback.adjustment_details?.baseScore;
        if (baseScore != null) lines.push(`Base Score: ${baseScore}`);

        if (feedback.matchReason) lines.push(`Summary: ${feedback.matchReason}`);
        if (feedback.code) lines.push(`Code: ${feedback.code}`);

        return lines.length > 1 ? lines.join('\n') : options?.fallbackScore ? `ATS match score: ${options.fallbackScore}` : undefined;
    }

    const title = feedback.title || feedback.error || 'Scoring Error';
    const message = feedback.message || feedback.matchReason || '';
    const fixes = (feedback.suggested_fix ?? []).map((f) => `• ${f}`).join('\n');
    const parts = [
        `❌ ${title}`,
        options?.candidateName ? `Candidate: ${options.candidateName}` : '',
        message ? `Reason: ${message}` : '',
        feedback.code ? `Code: ${feedback.code}` : '',
        fixes ? `Suggested fix:\n${fixes}` : '',
    ].filter(Boolean);
    return parts.join('\n');
}
