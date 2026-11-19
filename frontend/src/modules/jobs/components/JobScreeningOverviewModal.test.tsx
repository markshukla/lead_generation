import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { JobScreeningOverviewModal } from '@/modules/jobs/components/JobScreeningOverviewModal';
import type { ScreeningOverviewRow } from '@/modules/jobs/types/jobScreening';

const fetchJobScreeningOverview = vi.hoisted(() => vi.fn());
const saveInterviewQna = vi.hoisted(() => vi.fn());
const fetchJobScreeningDefaults = vi.hoisted(() => vi.fn());
const saveJobScreeningDefaults = vi.hoisted(() => vi.fn());

vi.mock('@/modules/jobs/services/screeningService', () => ({
    fetchJobScreeningOverview,
    saveInterviewQna,
    fetchJobScreeningDefaults,
    saveJobScreeningDefaults,
}));

beforeEach(() => {
    fetchJobScreeningDefaults.mockResolvedValue({});
});

function questionValues(): string[] {
    return screen
        .getAllByRole('textbox')
        .filter((element) => element.getAttribute('aria-label')?.startsWith('Question '))
        .map((element) => (element as HTMLTextAreaElement).value);
}

function row(overrides: Partial<ScreeningOverviewRow> & { candidate_id: number }): ScreeningOverviewRow {
    return {
        candidate_name: `Candidate ${overrides.candidate_id}`,
        candidate_email: null,
        interview_detail: null,
        questions: [],
        ...overrides,
    };
}

const screenedCandidate = row({
    candidate_id: 1,
    candidate_name: 'Asha Sharma',
    candidate_email: 'asha@example.com',
    interview_detail: {
        id: 9,
        interview_round: 'L1',
        interview_status: 'completed',
        candidate_answer: [],
    },
    questions: [
        {
            id: 11,
            question: 'Walk me through your React rendering model.',
            answer: 'Covered reconciliation clearly.',
            rating: 7,
            remarks: 'Strong fundamentals.',
            stage: 'tech_round',
        },
    ],
});

const unscreenedCandidate = row({ candidate_id: 2, candidate_name: 'Ravi Patel' });

function renderModal(open = true) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onClose = vi.fn();
    const utils = render(
        <QueryClientProvider client={client}>
            <JobScreeningOverviewModal
                open={open}
                jobId={42}
                jobTitle="Senior React Engineer"
                companyName="Acme Corp"
                onClose={onClose}
            />
        </QueryClientProvider>,
    );
    return { ...utils, onClose };
}

/** Opens the candidate search box and picks the candidate with this id. */
async function selectCandidate(candidateId: string) {
    const combobox = await screen.findByRole('combobox', { name: 'Candidate' });
    fireEvent.focus(combobox);
    const option = screen
        .getAllByRole('option')
        .find((element) => element.id.endsWith(`-${candidateId}`));
    if (!option) throw new Error(`No candidate option for id ${candidateId}`);
    fireEvent.click(option);
}


afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('JobScreeningOverviewModal', () => {
    it('renders nothing while closed and does not fetch', () => {
        renderModal(false);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(fetchJobScreeningOverview).not.toHaveBeenCalled();
    });

    it('offers every candidate in the dropdown and shows no table', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();

        const combobox = await screen.findByRole('combobox', { name: 'Candidate' });
        expect(fetchJobScreeningOverview).toHaveBeenCalledWith(42, expect.anything());
        expect(screen.queryByRole('table')).toBeNull();

        fireEvent.focus(combobox);
        expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
            'Asha Sharmaasha@example.com',
            'Ravi PatelNot screened',
        ]);
    });

    it('filters candidates by name or email as you type', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();

        const combobox = await screen.findByRole('combobox', { name: 'Candidate' });
        fireEvent.focus(combobox);
        fireEvent.change(combobox, { target: { value: 'ravi' } });
        expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Ravi PatelNot screened']);

        fireEvent.change(combobox, { target: { value: 'ASHA@' } });
        expect(screen.getAllByRole('option')).toHaveLength(1);

        fireEvent.change(combobox, { target: { value: 'nobody' } });
        expect(screen.queryAllByRole('option')).toHaveLength(0);
        expect(screen.getByText('No candidates match “nobody”.')).toBeInTheDocument();

        fireEvent.change(combobox, { target: { value: 'ravi' } });
        fireEvent.keyDown(combobox, { key: 'Enter' });
        expect(combobox).toHaveValue('Ravi Patel');
        expect(screen.getByLabelText('Question 1')).toBeInTheDocument();
    });

    it('closes the candidate list on Escape without closing the modal', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        const { onClose } = renderModal();

        const combobox = await screen.findByRole('combobox', { name: 'Candidate' });
        fireEvent.focus(combobox);
        expect(screen.getByRole('listbox')).toBeInTheDocument();

        fireEvent.keyDown(combobox, { key: 'Escape' });
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('prompts for a selection before the form is shown', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        renderModal();

        expect(
            await screen.findByText('Select a candidate to see their screening questions.'),
        ).toBeInTheDocument();
        expect(screen.queryByLabelText('Total Score')).toBeNull();
    });

    it('prefills Total Score, Round and the question/answer list from saved screening', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();
        await selectCandidate('1');

        expect(screen.getByLabelText('Total Score')).toHaveValue(7);
        expect(screen.getByLabelText('Round')).toHaveValue('L1');
        expect(screen.getByLabelText('Question 1')).toHaveValue(
            'Walk me through your React rendering model.',
        );
        expect(screen.getByLabelText('Answer 1')).toHaveValue('Covered reconciliation clearly.');
        expect(screen.queryByLabelText('Question 2')).toBeNull();
    });

    it('shows a summary of the saved screening below the form', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();
        await selectCandidate('1');

        const summary = screen.getByRole('region', { name: 'Screening summary' });
        expect(summary).toHaveTextContent(
            'Walk me through your React rendering model. : Covered reconciliation clearly.',
        );
        expect(summary).not.toHaveTextContent('1. Walk me');
        expect(summary).toHaveTextContent('Covered reconciliation clearly.');
        expect(summary).toHaveTextContent('Total Score: 7');
        expect(summary).toHaveTextContent('Round: L1');

        await selectCandidate('2');
        expect(screen.getByRole('region', { name: 'Screening summary' })).toHaveTextContent(
            'No screening saved for the Recruiter round yet.',
        );
    });

    it('starts blank for a candidate with no screening yet', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();
        await selectCandidate('2');

        expect(screen.getByLabelText('Total Score')).toHaveValue(null);
        expect(screen.getByLabelText('Round')).toHaveValue('Recruiter');
        expect(screen.getByLabelText('Question 1')).toHaveValue('');
        expect(screen.getByLabelText('Answer 1')).toHaveValue('');
    });

    it("saves edits to the selected round's existing record", async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        saveInterviewQna.mockResolvedValue({
            id: 9,
            interview_round: 'L1',
            interview_status: 'completed',
            candidate_answer: [
                {
                    id: 11,
                    question: 'Updated question',
                    answer: 'Covered reconciliation clearly.',
                    rating: 9,
                    remarks: 'Strong fundamentals.',
                    stage: 'tech_round',
                },
                {
                    id: 12,
                    question: 'Why this role?',
                    answer: 'Wants to own the frontend platform.',
                    rating: null,
                    remarks: '',
                    stage: 'tech_round',
                },
            ],
        });

        renderModal();
        await selectCandidate('1');

        fireEvent.change(screen.getByLabelText('Total Score'), { target: { value: '9' } });
        fireEvent.change(screen.getByLabelText('Question 1'), {
            target: { value: 'Updated question' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Add question' }));
        fireEvent.change(screen.getByLabelText('Question 2'), { target: { value: 'Why this role?' } });
        fireEvent.change(screen.getByLabelText('Answer 2'), {
            target: { value: 'Wants to own the frontend platform.' },
        });
        // A fully blank row is ignored rather than rejected.
        fireEvent.click(screen.getByRole('button', { name: 'Add question' }));
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        await waitFor(() => expect(screen.getByText('Screening saved.')).toBeInTheDocument());
        expect(screen.getByRole('region', { name: 'Screening summary' })).toHaveTextContent(
            'Why this role? : Wants to own the frontend platform.',
        );

        expect(saveInterviewQna).toHaveBeenCalledWith({
            id: 9,
            candidate: 1,
            job: 42,
            interview_round: 'L1',
            interview_status: 'completed',
            candidate_answer: [
                expect.objectContaining({
                    id: 11,
                    question: 'Updated question',
                    answer: 'Covered reconciliation clearly.',
                    rating: 9,
                    // preserved from the saved row, since the form does not expose them
                    remarks: 'Strong fundamentals.',
                    stage: 'tech_round',
                }),
                expect.objectContaining({
                    question: 'Why this role?',
                    answer: 'Wants to own the frontend platform.',
                    rating: null,
                    remarks: '',
                    stage: 'tech_round',
                }),
            ],
        });
    });

    describe('with several saved rounds', () => {
        const recruiterRound = {
            id: 21,
            interview_round: 'Recruiter',
            interview_status: 'completed',
            candidate_answer: [
                { id: 'r1', question: 'Telugu fluency', answer: 'Good', rating: 7, remarks: '', stage: '' },
            ],
        };
        const l1Round = {
            id: 22,
            interview_round: 'L1',
            interview_status: 'scheduled',
            candidate_answer: [
                { id: 'l1', question: 'System design', answer: 'Solid', rating: 8.5, remarks: '', stage: '' },
            ],
        };
        // Newest round first, as the API returns them.
        const multiRoundCandidate = row({
            candidate_id: 5,
            candidate_name: 'Meena Rao',
            interview_detail: l1Round,
            questions: l1Round.candidate_answer,
            interviews: [l1Round, recruiterRound],
        });

        it('opens on the newest round and loads each round\'s saved answers and score', async () => {
            fetchJobScreeningOverview.mockResolvedValue([multiRoundCandidate]);
            fetchJobScreeningDefaults.mockResolvedValue({ HR: ['Why this company?'] });
            renderModal();
            await selectCandidate('5');

            const summary = () => screen.getByRole('region', { name: 'Screening summary' });
            expect(screen.getByLabelText('Round')).toHaveValue('L1');
            expect(screen.getByLabelText('Question 1')).toHaveValue('System design');
            expect(screen.getByLabelText('Total Score')).toHaveValue(8.5);
            expect(summary()).toHaveTextContent('Round: L1');
            expect(summary()).toHaveTextContent('Total Score: 8.5');
            expect(summary()).toHaveTextContent('System design : Solid');
            expect(summary()).toHaveTextContent('Other saved rounds:Recruiter · Score 7');

            fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'Recruiter' } });
            expect(screen.getByLabelText('Question 1')).toHaveValue('Telugu fluency');
            expect(screen.getByLabelText('Answer 1')).toHaveValue('Good');
            expect(screen.getByLabelText('Total Score')).toHaveValue(7);
            expect(summary()).toHaveTextContent('Round: Recruiter');
            expect(summary()).toHaveTextContent('Total Score: 7');
            expect(summary()).toHaveTextContent('Telugu fluency : Good');
            expect(summary()).toHaveTextContent('L1 · Score 8.5');

            // A round with nothing saved shows its default questions and an empty summary.
            fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'HR' } });
            expect(screen.getByLabelText('Question 1')).toHaveValue('Why this company?');
            expect(screen.getByLabelText('Total Score')).toHaveValue(null);
            expect(summary()).toHaveTextContent('No screening saved for the HR round yet.');

            // The chips in the summary switch round too.
            fireEvent.click(screen.getByRole('button', { name: 'Show L1 round' }));
            expect(screen.getByLabelText('Round')).toHaveValue('L1');
            expect(screen.getByLabelText('Question 1')).toHaveValue('System design');
        });

        it('saves into the selected round\'s own record', async () => {
            fetchJobScreeningOverview.mockResolvedValue([multiRoundCandidate]);
            saveInterviewQna.mockImplementation(async (payload) => ({
                id: payload.id ?? 99,
                interview_round: payload.interview_round,
                interview_status: payload.interview_status,
                candidate_answer: payload.candidate_answer,
            }));
            renderModal();
            await selectCandidate('5');

            fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'Recruiter' } });
            fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Fluent' } });
            fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
            await waitFor(() => expect(saveInterviewQna).toHaveBeenCalledTimes(1));
            expect(saveInterviewQna.mock.calls[0][0]).toMatchObject({
                id: 21,
                interview_round: 'Recruiter',
                interview_status: 'completed',
            });

            // A round with no record yet creates a new one instead of overwriting another round.
            fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'HR' } });
            fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Why us?' } });
            fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
            await waitFor(() => expect(saveInterviewQna).toHaveBeenCalledTimes(2));
            expect(saveInterviewQna.mock.calls[1][0]).toMatchObject({
                id: null,
                interview_round: 'HR',
                interview_status: 'scheduled',
            });
            await waitFor(() =>
                expect(screen.getByRole('region', { name: 'Screening summary' })).toHaveTextContent(
                    'Other saved rounds:Recruiter · Score 7L1 · Score 8.5',
                ),
            );
        });

        it('keeps unsaved typing when switching to a round with nothing saved', async () => {
            fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
            renderModal();
            await selectCandidate('2');

            fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Typed question' } });
            fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'L2' } });
            expect(screen.getByLabelText('Question 1')).toHaveValue('Typed question');
        });
    });

    it('defaults round and status when the candidate has no interview record', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        saveInterviewQna.mockResolvedValue({
            id: 31,
            interview_round: 'Recruiter',
            interview_status: 'scheduled',
            candidate_answer: [],
        });

        renderModal();
        await selectCandidate('2');

        fireEvent.change(screen.getByLabelText('Question 1'), {
            target: { value: 'Tell me about yourself.' },
        });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        await waitFor(() => expect(saveInterviewQna).toHaveBeenCalled());
        expect(saveInterviewQna).toHaveBeenCalledWith(
            expect.objectContaining({ id: null, interview_round: 'Recruiter', interview_status: 'scheduled' }),
        );
    });

    it('rejects a Total Score that is not a whole or half number', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        renderModal();
        await selectCandidate('1');

        fireEvent.change(screen.getByLabelText('Total Score'), { target: { value: '7.3' } });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Total Score must be a whole or half number (e.g. 7 or 7.5).',
        );
        expect(saveInterviewQna).not.toHaveBeenCalled();
    });

    it('accepts a half-point Total Score', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        saveInterviewQna.mockResolvedValue({ ...screenedCandidate.interview_detail, candidate_answer: [] });
        renderModal();
        await selectCandidate('1');

        fireEvent.change(screen.getByLabelText('Total Score'), { target: { value: '7.5' } });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        await waitFor(() => expect(saveInterviewQna).toHaveBeenCalled());
        expect(saveInterviewQna.mock.calls[0][0].candidate_answer[0].rating).toBe(7.5);
    });

    it('refuses to save a score with an empty question, which the API would reject', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();
        await selectCandidate('2');

        fireEvent.change(screen.getByLabelText('Total Score'), { target: { value: '5' } });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Add at least one screening question before saving.',
        );
        expect(saveInterviewQna).not.toHaveBeenCalled();
    });

    it('refuses to save an answer without its question', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();
        await selectCandidate('2');

        fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Some answer' } });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Question 1 needs a question before saving.',
        );
        expect(saveInterviewQna).not.toHaveBeenCalled();
    });

    it('offers default rounds in a dropdown and saves a custom round', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        saveInterviewQna.mockResolvedValue({
            id: 31,
            interview_round: 'Culture Fit',
            interview_status: 'scheduled',
            candidate_answer: [],
        });
        renderModal();
        await selectCandidate('2');

        const roundSelect = screen.getByLabelText('Round') as HTMLSelectElement;
        expect([...roundSelect.options].map((option) => option.textContent)).toEqual([
            'Recruiter',
            'HR',
            'L1',
            'L2',
            'Manager',
            'Final',
            '+ Add custom round…',
        ]);

        fireEvent.change(roundSelect, { target: { value: '__custom__' } });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Enter a name for the custom round.');
        expect(saveInterviewQna).not.toHaveBeenCalled();

        fireEvent.change(screen.getByLabelText('Custom round'), { target: { value: '  Culture Fit ' } });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        await waitFor(() => expect(saveInterviewQna).toHaveBeenCalled());
        expect(saveInterviewQna).toHaveBeenCalledWith(
            expect.objectContaining({ interview_round: 'Culture Fit' }),
        );
        await waitFor(() => expect(screen.getByLabelText('Round')).toHaveValue('Culture Fit'));
    });

    it('shows a previously saved custom round as a selectable option', async () => {
        fetchJobScreeningOverview.mockResolvedValue([
            row({
                candidate_id: 3,
                interview_detail: {
                    id: 5,
                    interview_round: 'Culture Fit',
                    interview_status: 'scheduled',
                    candidate_answer: [],
                },
            }),
        ]);
        renderModal();
        await selectCandidate('3');

        expect(screen.getByLabelText('Round')).toHaveValue('Culture Fit');
        expect(screen.queryByLabelText('Custom round')).toBeNull();
    });

    it('pre-fills the job default questions for the round when a candidate has no screening', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        fetchJobScreeningDefaults.mockResolvedValue({
            Recruiter: ['Telugu fluency', 'Expected salary'],
            L1: ['System design'],
        });
        renderModal();
        await selectCandidate('2');

        expect(fetchJobScreeningDefaults).toHaveBeenCalledWith(42, expect.anything());
        expect(screen.getByLabelText('Round')).toHaveValue('Recruiter');
        expect(questionValues()).toEqual(['Telugu fluency', 'Expected salary']);
        expect(screen.getByLabelText('Answer 1')).toHaveValue('');
        expect(screen.getByText('2 default questions saved for Recruiter')).toBeInTheDocument();

        // An untouched table follows the round's defaults…
        fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'L1' } });
        expect(questionValues()).toEqual(['System design']);
        fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'HR' } });
        expect(questionValues()).toEqual(['']);

        // …but once an answer is typed, switching round keeps the table.
        fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'Recruiter' } });
        fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Good' } });
        fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'L1' } });
        expect(questionValues()).toEqual(['Telugu fluency', 'Expected salary']);
    });

    it('keeps saved screening instead of the defaults', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        fetchJobScreeningDefaults.mockResolvedValue({ L1: ['System design'] });
        renderModal();
        await selectCandidate('1');

        expect(questionValues()).toEqual(['Walk me through your React rendering model.']);
    });

    it('saves the current questions as the default for the job and round', async () => {
        fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
        saveJobScreeningDefaults.mockImplementation(async (_jobId, _round, questions) => questions);
        renderModal();
        await selectCandidate('2');

        const saveDefaults = screen.getByRole('button', { name: 'Save as default questions' });
        expect(saveDefaults).toBeDisabled();
        expect(screen.getByText('No default questions saved for Recruiter')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: ' Telugu fluency ' } });
        fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Good' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add question' }));
        fireEvent.change(screen.getByLabelText('Question 2'), { target: { value: 'Notice period' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add question' }));
        fireEvent.click(saveDefaults);

        expect(await screen.findByText('Saved 2 default questions for the Recruiter round.')).toBeInTheDocument();
        // Questions only: answers and blank rows are not part of the defaults.
        expect(saveJobScreeningDefaults).toHaveBeenCalledWith(42, 'Recruiter', ['Telugu fluency', 'Notice period']);
        expect(saveDefaults).toBeDisabled();
        expect(saveInterviewQna).not.toHaveBeenCalled();
    });

    it('surfaces a failure to save default questions', async () => {
        fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
        saveJobScreeningDefaults.mockRejectedValue(new Error('nope'));
        renderModal();
        await selectCandidate('2');

        fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Q' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save as default questions' }));

        expect(await screen.findByRole('alert')).toBeInTheDocument();
    });

    it('still opens the form when default questions fail to load', async () => {
        fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
        fetchJobScreeningDefaults.mockRejectedValue(new Error('404'));
        renderModal();
        await selectCandidate('2');

        expect(await screen.findByLabelText('Question 1')).toHaveValue('');
        expect(screen.getByText("Couldn't load saved default questions")).toBeInTheDocument();
    });

    it('removes a question from the list', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        renderModal();
        await selectCandidate('1');

        fireEvent.click(screen.getByRole('button', { name: 'Add question' }));
        expect(screen.getByLabelText('Question 2')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Remove question 1' }));

        expect(screen.queryByLabelText('Question 2')).toBeNull();
        expect(screen.getByLabelText('Question 1')).toHaveValue('');
    });

    it('surfaces a save failure', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        saveInterviewQna.mockRejectedValue(new Error('nope'));

        renderModal();
        await selectCandidate('1');
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
        expect(screen.queryByText('Screening saved.')).toBeNull();
    });

    it('shows the empty state when the job has no shortlisted candidates', async () => {
        fetchJobScreeningOverview.mockResolvedValue([]);
        renderModal();

        expect(await screen.findByText('No shortlisted candidates yet.')).toBeInTheDocument();
        expect(screen.queryByLabelText('Candidate')).toBeNull();
    });

    it('surfaces a load failure instead of an empty dropdown', async () => {
        fetchJobScreeningOverview.mockRejectedValue(new Error('boom'));
        renderModal();

        await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
        expect(screen.queryByLabelText('Candidate')).toBeNull();
    });

    it('closes on Escape and on the close button', async () => {
        fetchJobScreeningOverview.mockResolvedValue([]);
        const { onClose } = renderModal();
        await screen.findByRole('dialog');

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByLabelText('Close screening overview'));
        expect(onClose).toHaveBeenCalledTimes(2);
    });
});
