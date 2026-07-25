import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildAtsTooltipContent, buildAtsTooltipPlainText } from './atsScoreFeedback';

describe('atsScoreFeedback', () => {
    it('renders structured resume error with candidate name', () => {
        const html = renderToStaticMarkup(
            <>
                {buildAtsTooltipContent(
                    {
                        code: 'RESUME_TEXT_EMPTY',
                        title: 'Resume Text Empty',
                        message: 'The resume file contains no extractable text.',
                        suggested_fix: [
                            'Upload a searchable PDF with selectable text.',
                            'Avoid image-only or scanned PDFs without OCR.',
                        ],
                    },
                    { candidateName: 'Rahul Sharma' },
                )}
            </>,
        );
        expect(html).toContain('Resume Text Empty');
        expect(html).toContain('Rahul Sharma');
        expect(html).toContain('RESUME_TEXT_EMPTY');
        expect(html).toContain('searchable PDF');
    });

    it('renders full score breakdown for successful scoring', () => {
        const html = renderToStaticMarkup(
            <>
                {buildAtsTooltipContent({
                    score: 85,
                    matchReason: 'Strong Python and Azure alignment.',
                    mandatory_skills: '28/30',
                    optional_skills: '8/10',
                    experience: '18/20',
                    salary: '12/15',
                    location: '9/10',
                    notice_period: '4/5',
                    work_from_office: '5/5',
                    permanent_employee: '5/5',
                    raw_score: 98,
                    gaps: ['Limited Databricks exposure'],
                    missingKeywords: ['Synapse'],
                    adjustment_details: {
                        baseScore: 85,
                        finalScore: 98,
                        adjustment: 13,
                        penalties: {
                            gaps: -2.5,
                            keywords: -1.2,
                            improvements: -0.8,
                            total: -4.5,
                        },
                    },
                })}
            </>,
        );

        expect(html).toContain('ATS Score Breakdown');
        expect(html).toContain('sticky top-0');
        expect(html).toContain('Final Score');
        expect(html).toContain('98');
        expect(html).toContain('Mandatory Skills');
        expect(html).toContain('28/30');
        expect(html).toContain('Experience Match');
        expect(html).toContain('Base Score');
        expect(html).toContain('85');
        expect(html).toContain('Gap Penalty');
        expect(html).toContain('Missing Keywords');
        expect(html).toContain('Synapse');
        expect(html).not.toContain('RESUME_TEXT_EMPTY');
    });

    it('does not treat successful feedback with score fields as an error', () => {
        const html = renderToStaticMarkup(
            <>
                {buildAtsTooltipContent({
                    mandatory_skills: '25/30',
                    raw_score: 72,
                    adjustment_details: { finalScore: 72 },
                })}
            </>,
        );
        expect(html).toContain('ATS Score Breakdown');
        expect(html).not.toContain('Scoring Error');
    });

    it('builds plain text fallback for errors', () => {
        const text = buildAtsTooltipPlainText({
            code: 'JD_TEXT_EMPTY',
            title: 'Job Description Text Empty',
            message: 'The job description file contains no readable text.',
            suggested_fix: ['Upload a searchable JD document.'],
        });
        expect(text).toContain('Job Description Text Empty');
        expect(text).toContain('JD_TEXT_EMPTY');
    });

    it('builds plain text breakdown for successful scoring', () => {
        const text = buildAtsTooltipPlainText({
            score: 85,
            mandatory_skills: '28/30',
            experience: '18/20',
            raw_score: 98,
            adjustment_details: { finalScore: 98, baseScore: 85 },
        });
        expect(text).toContain('ATS Score Breakdown');
        expect(text).toContain('Mandatory Skills: 28/30');
        expect(text).toContain('Base Score: 85');
    });
});
