/**
 * Turn pasted or uploaded text into a clean list of screening questions:
 * one question per line, with bullets/numbering, extra spaces and duplicates removed.
 */

export type ParseScreeningQuestionsOptions = {
    /**
     * Treat each line as "question : answer" and keep only the question
     * (the text before the last ':').
     */
    dropAnswers?: boolean;
};

/** Leading list markers: "-", "*", "•", "1.", "1)", "(1)", "a)", "Q1.", "Q1:" … */
const LIST_MARKER = /^(?:[-*•▪◦·–—>]+\s*|\(?\d{1,3}[.)\]:-]\s*|\(?[a-zA-Z][.)]\s+|q\s*\d{1,3}\s*[.):-]?\s*)/i;

export function cleanQuestionLine(line: string, options: ParseScreeningQuestionsOptions = {}): string {
    let text = line.replace(/\s+/g, ' ').trim();
    // Strip stacked markers such as "1. - Question".
    for (let i = 0; i < 3; i += 1) {
        const stripped = text.replace(LIST_MARKER, '').trim();
        if (stripped === text) break;
        text = stripped;
    }
    if (options.dropAnswers) {
        const lastColon = text.lastIndexOf(':');
        if (lastColon > 0) text = text.slice(0, lastColon).trim();
    }
    // Trailing separators left over after the question, e.g. "Notice period :".
    return text.replace(/[\s:–—-]+$/, '').trim();
}

export function parseScreeningQuestions(text: string, options: ParseScreeningQuestionsOptions = {}): string[] {
    const seen = new Set<string>();
    const questions: string[] = [];
    for (const line of text.split(/\r?\n/)) {
        const question = cleanQuestionLine(line, options);
        if (!question) continue;
        const key = question.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        questions.push(question);
    }
    return questions;
}

export const QUESTION_FILE_ACCEPT = '.txt,.csv,.md,.docx';

/** Read an uploaded question file as plain text (.txt/.csv/.md as-is, .docx via mammoth). */
export async function readQuestionFile(file: File): Promise<string> {
    const name = file.name.toLowerCase();
    if (name.endsWith('.docx')) {
        const mammoth = await import('mammoth');
        const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        return value;
    }
    if (/\.(txt|csv|md)$/.test(name) || file.type.startsWith('text/')) {
        const text = await file.text();
        // CSV: one question per row, taken from the first column.
        if (name.endsWith('.csv')) {
            return text
                .split(/\r?\n/)
                .map((row) => row.split(',')[0]?.replace(/^"|"$/g, '') ?? '')
                .join('\n');
        }
        return text;
    }
    throw new Error('Unsupported file type. Use a .txt, .csv, .md or .docx file.');
}
