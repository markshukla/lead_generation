import type { JobScreeningQuestion } from '@/modules/jobs/types/jobScreening';

export type ScreeningWorksheet = {
    questionsDocument: string;
    candidateAnswer: string;
    rating: number | null;
    stage: string;
    remarks: string;
};

export function createClientQuestionId(): string {
    return `new-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;
}

/** Map persisted Q&A rows into a single interview worksheet for editing. */
export function rowToScreeningWorksheet(questions: JobScreeningQuestion[]): ScreeningWorksheet {
    if (questions.length === 0) {
        return {
            questionsDocument: '',
            candidateAnswer: '',
            rating: null,
            stage: '',
            remarks: '',
        };
    }

    if (questions.length === 1) {
        const [only] = questions;
        return {
            questionsDocument: only.question,
            candidateAnswer: only.answer,
            rating: only.rating,
            stage: only.stage,
            remarks: only.remarks,
        };
    }

    return {
        questionsDocument: questions
            .map((q) => q.question.trim())
            .filter(Boolean)
            .join('\n'),
        candidateAnswer: questions
            .map((q) => q.answer.trim())
            .filter(Boolean)
            .join('\n\n'),
        rating: questions.find((q) => q.rating != null)?.rating ?? questions[0]?.rating ?? null,
        stage: questions.find((q) => q.stage.trim())?.stage ?? questions[0]?.stage ?? '',
        remarks: questions.find((q) => q.remarks.trim())?.remarks ?? questions[0]?.remarks ?? '',
    };
}

/** Persist worksheet edits as a single API-compatible candidate_answer row. */
export function screeningWorksheetToQuestions(
    worksheet: ScreeningWorksheet,
    existingQuestions: JobScreeningQuestion[],
): JobScreeningQuestion[] {
    const hasContent = Boolean(
        worksheet.questionsDocument.trim() ||
            worksheet.candidateAnswer.trim() ||
            worksheet.remarks.trim() ||
            worksheet.stage.trim() ||
            worksheet.rating != null,
    );
    if (!hasContent) return [];

    const preservedId = existingQuestions[0]?.id ?? createClientQuestionId();
    return [
        {
            id: preservedId,
            question: worksheet.questionsDocument,
            answer: worksheet.candidateAnswer,
            rating: worksheet.rating,
            remarks: worksheet.remarks,
            stage: worksheet.stage,
        },
    ];
}

export function screeningWorksheetHasContent(worksheet: ScreeningWorksheet): boolean {
    return Boolean(
        worksheet.questionsDocument.trim() ||
            worksheet.candidateAnswer.trim() ||
            worksheet.remarks.trim() ||
            worksheet.stage.trim() ||
            worksheet.rating != null,
    );
}
