import { describe, expect, it } from 'vitest';
import {
    cleanQuestionLine,
    parseScreeningQuestions,
    readQuestionFile,
} from '@/modules/jobs/utils/parseScreeningQuestions';

describe('parseScreeningQuestions', () => {
    it('keeps one trimmed question per line and drops blank lines', () => {
        expect(parseScreeningQuestions('  Telugu fluency  \n\n\tExpected   salary\r\nNotice period\n')).toEqual([
            'Telugu fluency',
            'Expected salary',
            'Notice period',
        ]);
    });

    it('removes bullets and numbering', () => {
        expect(
            parseScreeningQuestions(
                ['1. Telugu fluency', '2) Hindi fluency', '(3) English fluency', '- Core area', '• Tools used',
                    'Q4: Expected salary', 'a) Notice period', '10. - Site visits'].join('\n'),
            ),
        ).toEqual([
            'Telugu fluency',
            'Hindi fluency',
            'English fluency',
            'Core area',
            'Tools used',
            'Expected salary',
            'Notice period',
            'Site visits',
        ]);
    });

    it('skips repeated questions regardless of case', () => {
        expect(parseScreeningQuestions('Notice period\nnotice PERIOD\nNotice period :')).toEqual(['Notice period']);
    });

    it('optionally keeps only the question from "question : answer" lines', () => {
        const pasted = [
            'Total experience : (Sales / telecalling experience) :  No Expereince',
            'Telugu fluency : good',
            'Previous exp',
            '      core area : Sales Experience',
            'coordination skills :  (speaking with client and organizing site visits)  4/5',
        ].join('\n');

        expect(parseScreeningQuestions(pasted, { dropAnswers: true })).toEqual([
            'Total experience : (Sales / telecalling experience)',
            'Telugu fluency',
            'Previous exp',
            'core area',
            'coordination skills',
        ]);
        // Without the option the full lines are kept (only whitespace is tidied).
        expect(parseScreeningQuestions('Telugu fluency : good')).toEqual(['Telugu fluency : good']);
    });

    it('does not strip words that merely start like a marker', () => {
        expect(cleanQuestionLine('Is the candidate ready to relocate?')).toBe('Is the candidate ready to relocate?');
        expect(cleanQuestionLine('2026 targets met?')).toBe('2026 targets met?');
    });
});

describe('readQuestionFile', () => {
    it('reads plain text files', async () => {
        const file = new File(['Telugu fluency\nNotice period'], 'questions.txt', { type: 'text/plain' });
        await expect(readQuestionFile(file)).resolves.toBe('Telugu fluency\nNotice period');
    });

    it('takes the first column of a CSV file', async () => {
        const file = new File(['"Telugu fluency",good\nNotice period,30 days'], 'q.csv', { type: 'text/csv' });
        await expect(readQuestionFile(file)).resolves.toBe('Telugu fluency\nNotice period');
    });

    it('rejects unsupported files', async () => {
        const file = new File(['%PDF'], 'questions.pdf', { type: 'application/pdf' });
        await expect(readQuestionFile(file)).rejects.toThrow('Unsupported file type');
    });
});
