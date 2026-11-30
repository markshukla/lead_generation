import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { JobScreeningOverviewModal } from '@/modules/jobs/components/JobScreeningOverviewModal';
import type { ScreeningOverviewRow } from '@/modules/jobs/types/jobScreening';

const fetchJobScreeningOverview = vi.hoisted(() => vi.fn());
const saveInterviewQna = vi.hoisted(() => vi.fn());
const fetchJobScreeningDefaults = vi.hoisted(() => vi.fn());
const saveJobScreeningDefaults = vi.hoisted(() => vi.fn());
const getMembers = vi.hoisted(() => vi.fn());

vi.mock('@/modules/companies/services/companiesService', () => ({
    companiesService: { getMembers },
}));

vi.mock('@/modules/jobs/services/screeningService', () => ({
    fetchJobScreeningOverview,
    saveInterviewQna,
    fetchJobScreeningDefaults,
    saveJobScreeningDefaults,
}));

beforeEach(() => {
    fetchJobScreeningDefaults.mockResolvedValue({});
    getMembers.mockResolvedValue([]);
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

function renderModal(open = true, onActivityChanged?: () => void) {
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
                onActivityChanged={onActivityChanged}
            />
        </QueryClientProvider>,
    );
    return { ...utils, onClose };
}

/** Entries in the open candidate list (the Round and Name dropdowns have options of their own). */
function candidateOptions(): HTMLElement[] {
    return within(screen.getByRole('listbox', { name: 'Candidate options' })).queryAllByRole('option');
}

/** Opens the candidate search box and picks the candidate with this id. */
async function selectCandidate(candidateId: string) {
    const combobox = await screen.findByRole('combobox', { name: 'Candidate' });
    fireEvent.focus(combobox);
    const option = candidateOptions()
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

    it('offers every candidate in the dropdown', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();

        const combobox = await screen.findByRole('combobox', { name: 'Candidate' });
        expect(fetchJobScreeningOverview).toHaveBeenCalledWith(42, expect.anything());

        fireEvent.focus(combobox);
        expect(candidateOptions().map((option) => option.textContent)).toEqual([
            'Asha Sharmaasha@example.com',
            'Ravi PatelNot screened',
        ]);
    });

    it("orders candidates by the shortlist page's Updated time, newest first", async () => {
        const updated = (id: number, name: string, candidate_updated_at: string) =>
            row({ candidate_id: id, candidate_name: name, candidate_updated_at });
        fetchJobScreeningOverview.mockResolvedValue([
            updated(5, 'Anil', '2026-11-18T10:00:00Z'),
            unscreenedCandidate,
            // A recent screening save does not affect the order.
            { ...updated(7, 'Meena', '2026-11-17T10:00:00Z'), interviews: [
                { id: 7, interview_round: 'L1', interview_status: 'scheduled', candidate_answer: [], updated_at: '2026-11-23T10:00:00Z' },
            ] },
            updated(6, 'Zoya', '2026-11-20T10:00:00Z'),
        ]);
        renderModal();

        fireEvent.focus(await screen.findByRole('combobox', { name: 'Candidate' }));
        expect(candidateOptions().map((o) => o.textContent)).toEqual([
            'ZoyaNot screened',
            'AnilNot screened',
            'Meena',
            'Ravi PatelNot screened',
        ]);
    });

    it('offers Round before a candidate is selected and opens the form on it', async () => {
        fetchJobScreeningDefaults.mockResolvedValue({ L2: ['Design a cache'] });
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();

        const roundSelect = await screen.findByLabelText('Round');
        expect(roundSelect).toHaveValue('Recruiter');
        fireEvent.change(roundSelect, { target: { value: 'L2' } });
        await selectCandidate('1');

        expect(await screen.findByLabelText('Question 1')).toHaveValue('Design a cache');
        expect(screen.getByLabelText('Round')).toHaveValue('L2');
    });

    it('filters candidates by name or email as you type', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();

        const combobox = await screen.findByRole('combobox', { name: 'Candidate' });
        fireEvent.focus(combobox);
        fireEvent.change(combobox, { target: { value: 'ravi' } });
        expect(candidateOptions().map((o) => o.textContent)).toEqual(['Ravi PatelNot screened']);

        fireEvent.change(combobox, { target: { value: 'ASHA@' } });
        expect(candidateOptions()).toHaveLength(1);

        fireEvent.change(combobox, { target: { value: 'nobody' } });
        expect(candidateOptions()).toHaveLength(0);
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

    it('shows the form without a candidate, but only saves once one is selected', async () => {
        fetchJobScreeningDefaults.mockResolvedValue({ Recruiter: ['Notice period?'] });
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        renderModal();

        expect(await screen.findByLabelText('Round')).toHaveValue('Recruiter');
        expect(screen.getByLabelText('Name')).toBeInTheDocument();
        expect(questionValues()).toEqual(['Notice period?']);
        for (const name of ['Add question', 'Save as default questions', 'Load questions']) {
            expect(screen.getByRole('button', { name })).toBeInTheDocument();
        }
        expect(screen.queryByLabelText('Total Score')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
        expect(screen.getByRole('alert')).toHaveTextContent('Select a candidate before saving.');
        expect(saveInterviewQna).not.toHaveBeenCalled();
    });

    it('keeps what was entered before a candidate was selected', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        renderModal();
        fireEvent.change(await screen.findByLabelText('Question 1'), { target: { value: 'Expected CTC?' } });

        await selectCandidate('1');
        expect(screen.getByLabelText('Round')).toHaveValue('Recruiter');
        expect(questionValues()).toEqual(['Expected CTC?']);

        // Handed to the first candidate only.
        await selectCandidate('2');
        expect(questionValues()).toEqual(['']);
    });

    it('adds earlier entries below the saved answers of a saved round', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        renderModal();
        fireEvent.change(await screen.findByLabelText('Round'), { target: { value: 'L1' } });
        fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Expected CTC?' } });

        await selectCandidate('1');
        expect(questionValues()).toEqual(['Walk me through your React rendering model.', 'Expected CTC?']);
        expect(screen.getByLabelText('Answer 1')).toHaveValue('Covered reconciliation clearly.');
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
            'No screening saved yet.',
        );
    });

    it('shows the selected candidate phone number and email', async () => {
        fetchJobScreeningOverview.mockResolvedValue([{ ...screenedCandidate, candidate_phone: '+919876543210' }]);
        renderModal();
        await selectCandidate('1');

        expect(screen.getByText('+919876543210')).toBeInTheDocument();
        expect(screen.getByText('asha@example.com')).toBeInTheDocument();
    });

    it('offers a saved custom round to every candidate on the job', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        saveInterviewQna.mockImplementation(async (payload) => ({
            id: 50,
            interview_round: payload.interview_round,
            interview_status: payload.interview_status,
            candidate_answer: payload.candidate_answer,
        }));
        renderModal();
        await selectCandidate('1');
        fireEvent.change(screen.getByLabelText('Round'), { target: { value: '__custom__' } });
        fireEvent.change(screen.getByLabelText('Custom round'), { target: { value: 'Client round' } });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
        await screen.findByText('Screening saved.');

        await selectCandidate('2');
        const labels = [...(screen.getByLabelText('Round') as HTMLSelectElement).options].map((o) => o.value);
        expect(labels).toContain('Client round');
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
            interviewer_name: '',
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
            updated_at: '2026-11-18T10:00:00Z',
        };
        const l1Round = {
            id: 22,
            interview_round: 'L1',
            interview_status: 'scheduled',
            candidate_answer: [
                { id: 'l1', question: 'System design', answer: 'Solid', rating: 8.5, remarks: '', stage: '' },
            ],
            updated_at: '2026-11-19T10:00:00Z',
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
            const roundBlocks = () => within(summary()).getAllByRole('article');
            expect(screen.getByLabelText('Round')).toHaveValue('L1');
            expect(screen.getByLabelText('Question 1')).toHaveValue('System design');
            expect(screen.getByLabelText('Total Score')).toHaveValue(8.5);

            // Every saved round, oldest first, each with its score, date and answers.
            expect(summary()).toHaveTextContent('Rounds: 2');
            expect(roundBlocks().map((block) => block.getAttribute('aria-label'))).toEqual([
                'Recruiter round',
                'L1 round',
            ]);
            // Date plus local time ("18 Nov 2026, 3:30 PM"); the exact time depends on the time zone.
            expect(roundBlocks()[0]).toHaveTextContent(
                /^Round: RecruiterTotal Score: 718 Nov 2026, (1[0-2]|[1-9]):[0-5]\d (AM|PM)Telugu fluency : Good$/,
            );
            expect(roundBlocks()[1]).toHaveTextContent(
                /^Round: L1Total Score: 8\.519 Nov 2026, (1[0-2]|[1-9]):[0-5]\d (AM|PM)System design : Solid$/,
            );
            expect(within(summary()).getByRole('button', { name: 'Show L1 round' })).toHaveAttribute(
                'aria-current',
                'true',
            );

            fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'Recruiter' } });
            expect(screen.getByLabelText('Question 1')).toHaveValue('Telugu fluency');
            expect(screen.getByLabelText('Answer 1')).toHaveValue('Good');
            expect(screen.getByLabelText('Total Score')).toHaveValue(7);
            expect(within(summary()).getByRole('button', { name: 'Show Recruiter round' })).toHaveAttribute(
                'aria-current',
                'true',
            );

            // A round with nothing saved shows its default questions; the summary still lists the others.
            fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'HR' } });
            expect(screen.getByLabelText('Question 1')).toHaveValue('Why this company?');
            expect(screen.getByLabelText('Total Score')).toHaveValue(null);
            expect(summary()).toHaveTextContent('Nothing saved for the HR round yet.');
            expect(roundBlocks()).toHaveLength(2);

            // Clicking a round in the summary switches the form to it.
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
                expect(screen.getByRole('region', { name: 'Screening summary' })).toHaveTextContent('Rounds: 3'),
            );
            const blocks = within(screen.getByRole('region', { name: 'Screening summary' })).getAllByRole('article');
            expect(blocks.map((block) => block.getAttribute('aria-label'))).toEqual(
                expect.arrayContaining(['Recruiter round', 'L1 round', 'HR round']),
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

    it('shows Total Score in red in the summary', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        renderModal();
        await selectCandidate('1');

        const score = within(screen.getByRole('region', { name: 'Screening summary' })).getByText('Total Score: 7');
        expect(score).toHaveClass('text-red-600');
    });

    describe('Load questions', () => {
        it('previews trimmed questions and adds the new ones to the table', async () => {
            fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
            renderModal();
            await selectCandidate('1');

            fireEvent.click(screen.getByRole('button', { name: 'Load questions' }));
            const dialog = screen.getByRole('dialog', { name: 'Load questions' });
            const preview = within(dialog).getByRole('region', { name: 'Questions preview' });
            expect(preview).toHaveTextContent('The trimmed questions will appear here.');

            fireEvent.change(within(dialog).getByLabelText('Paste questions'), {
                target: {
                    value: '1. Telugu fluency : good\n\n- Notice period : 30 days\nWalk me through your React rendering model.',
                },
            });
            // "Keep only the question" is ticked by default, so answers after ":" are dropped.
            const keepQuestionOnly = within(dialog).getByRole('checkbox');
            expect(keepQuestionOnly).toBeChecked();
            expect(within(preview).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
                'Telugu fluency',
                'Notice period',
                'Walk me through your React rendering model.',
            ]);

            // Unticking keeps the full lines.
            fireEvent.click(keepQuestionOnly);
            expect(within(preview).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
                'Telugu fluency : good',
                'Notice period : 30 days',
                'Walk me through your React rendering model.',
            ]);
            fireEvent.click(keepQuestionOnly);

            fireEvent.click(within(dialog).getByRole('button', { name: 'Add 3 questions' }));

            expect(screen.queryByRole('dialog', { name: 'Load questions' })).toBeNull();
            // The saved question keeps its answer; only new questions are appended.
            expect(questionValues()).toEqual([
                'Walk me through your React rendering model.',
                'Telugu fluency',
                'Notice period',
            ]);
            expect(screen.getByLabelText('Answer 1')).toHaveValue('Covered reconciliation clearly.');
            expect(screen.getByLabelText('Answer 2')).toHaveValue('');
            expect(screen.getByText('Added 2 questions (1 already in the table).')).toBeInTheDocument();
        });

        it('fills the paste box from an uploaded file', async () => {
            fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
            renderModal();
            await selectCandidate('2');

            fireEvent.click(screen.getByRole('button', { name: 'Load questions' }));
            const dialog = screen.getByRole('dialog', { name: 'Load questions' });
            const file = new File(['Expected salary\nHindi fluency'], 'questions.txt', { type: 'text/plain' });
            fireEvent.change(within(dialog).getByLabelText('Question file'), { target: { files: [file] } });

            await waitFor(() =>
                expect(within(dialog).getByLabelText('Paste questions')).toHaveValue('Expected salary\nHindi fluency'),
            );
            expect(within(dialog).getByText('questions.txt')).toBeInTheDocument();
            fireEvent.click(within(dialog).getByRole('button', { name: 'Add 2 questions' }));

            // The blank starter row is replaced by the loaded questions.
            expect(questionValues()).toEqual(['Expected salary', 'Hindi fluency']);
        });

        it('appends a second file to the pasted text and clears it all with Clear content', async () => {
            fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
            renderModal();
            await selectCandidate('2');

            fireEvent.click(screen.getByRole('button', { name: 'Load questions' }));
            const dialog = screen.getByRole('dialog', { name: 'Load questions' });
            const pasteBox = within(dialog).getByLabelText('Paste questions');
            const clear = within(dialog).getByRole('button', { name: 'Clear content' });
            expect(clear).toBeDisabled();

            fireEvent.change(pasteBox, { target: { value: 'Telugu fluency' } });
            const file = new File(['Notice period'], 'more.txt', { type: 'text/plain' });
            fireEvent.change(within(dialog).getByLabelText('Question file'), { target: { files: [file] } });
            await waitFor(() => expect(pasteBox).toHaveValue('Telugu fluency\nNotice period'));
            expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);

            fireEvent.click(clear);
            expect(pasteBox).toHaveValue('');
            expect(within(dialog).queryAllByRole('listitem')).toHaveLength(0);
            expect(within(dialog).queryByText('more.txt')).toBeNull();
            expect(clear).toBeDisabled();
        });

        it('adds each load to the end of the existing list', async () => {
            fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
            renderModal();
            await selectCandidate('2');

            const load = (text: string, count: number) => {
                fireEvent.click(screen.getByRole('button', { name: 'Load questions' }));
                const dialog = screen.getByRole('dialog', { name: 'Load questions' });
                fireEvent.change(within(dialog).getByLabelText('Paste questions'), { target: { value: text } });
                fireEvent.click(within(dialog).getByRole('button', { name: `Add ${count} question${count === 1 ? '' : 's'}` }));
            };

            load('Telugu fluency\nHindi fluency', 2);
            fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Good' } });
            load('Expected salary', 1);

            expect(questionValues()).toEqual(['Telugu fluency', 'Hindi fluency', 'Expected salary']);
            expect(screen.getByLabelText('Answer 1')).toHaveValue('Good');
        });

        it('closes on Escape without closing the screening window', async () => {
            fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
            const { onClose } = renderModal();
            await selectCandidate('2');

            fireEvent.click(screen.getByRole('button', { name: 'Load questions' }));
            fireEvent.keyDown(screen.getByLabelText('Paste questions'), { key: 'Escape' });

            expect(screen.queryByRole('dialog', { name: 'Load questions' })).toBeNull();
            expect(onClose).not.toHaveBeenCalled();
        });
    });

    describe('Name', () => {
        const members = [
            { user: { id: 1, first_name: 'Priya', last_name: 'Nair', email: 'priya@example.com' }, role_name: 'Recruiter' },
            { user: { id: 2, first_name: 'Arun', last_name: 'Kumar', email: 'arun@example.com' }, role_name: 'Admin' },
            // External client members are not offered.
            { user: { id: 3, first_name: 'Client', last_name: 'User', email: 'c@example.com' }, role_name: 'External Client' },
        ];
        const nameSelect = () => screen.getByLabelText('Name') as HTMLSelectElement;
        const optionLabels = () => [...nameSelect().options].map((option) => option.textContent);

        it('offers team members and saves the chosen name with the round', async () => {
            getMembers.mockResolvedValue(members);
            fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
            saveInterviewQna.mockImplementation(async (payload) => ({
                id: 40,
                interview_round: payload.interview_round,
                interview_status: payload.interview_status,
                interviewer_name: payload.interviewer_name,
                candidate_answer: payload.candidate_answer,
            }));
            renderModal();
            await selectCandidate('2');

            await waitFor(() =>
                expect(optionLabels()).toEqual(['— Select name —', 'Arun Kumar', 'Priya Nair', '+ Enter name…']),
            );
            expect(nameSelect()).toHaveValue('');

            fireEvent.change(nameSelect(), { target: { value: 'Priya Nair' } });
            fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Notice period?' } });
            fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

            await waitFor(() => expect(screen.getByText('Screening saved.')).toBeInTheDocument());
            expect(saveInterviewQna.mock.calls[0][0]).toMatchObject({ interviewer_name: 'Priya Nair' });
            expect(nameSelect()).toHaveValue('Priya Nair');
            expect(screen.getByRole('region', { name: 'Screening summary' })).toHaveTextContent('Name: Priya Nair');
        });

        it('accepts a typed name that is not a team member', async () => {
            fetchJobScreeningOverview.mockResolvedValue([unscreenedCandidate]);
            saveInterviewQna.mockImplementation(async (payload) => ({
                id: 41,
                interview_round: payload.interview_round,
                interview_status: payload.interview_status,
                interviewer_name: payload.interviewer_name,
                candidate_answer: payload.candidate_answer,
            }));
            renderModal();
            await selectCandidate('2');

            fireEvent.change(nameSelect(), { target: { value: '__custom_interviewer__' } });
            fireEvent.change(screen.getByLabelText('Custom name'), { target: { value: '  Hiring Manager ' } });
            fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Intro' } });
            fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

            await waitFor(() => expect(saveInterviewQna).toHaveBeenCalled());
            expect(saveInterviewQna.mock.calls[0][0]).toMatchObject({ interviewer_name: 'Hiring Manager' });
            // After saving, the typed name becomes a normal option and the text box closes.
            await waitFor(() => expect(nameSelect()).toHaveValue('Hiring Manager'));
            expect(screen.queryByLabelText('Custom name')).toBeNull();
        });

        it('loads the saved name of each round', async () => {
            const recruiter = {
                id: 51,
                interview_round: 'Recruiter',
                interview_status: 'completed',
                interviewer_name: 'Priya Nair',
                candidate_answer: [{ id: 'a', question: 'Q1', answer: 'A1', rating: 6, remarks: '', stage: '' }],
            };
            const l1 = {
                id: 52,
                interview_round: 'L1',
                interview_status: 'scheduled',
                interviewer_name: 'Tech Panel',
                candidate_answer: [{ id: 'b', question: 'Q2', answer: 'A2', rating: 8, remarks: '', stage: '' }],
            };
            fetchJobScreeningOverview.mockResolvedValue([
                row({ candidate_id: 9, interview_detail: l1, questions: l1.candidate_answer, interviews: [l1, recruiter] }),
            ]);
            renderModal();
            await selectCandidate('9');

            expect(nameSelect()).toHaveValue('Tech Panel');
            fireEvent.change(screen.getByLabelText('Round'), { target: { value: 'Recruiter' } });
            expect(nameSelect()).toHaveValue('Priya Nair');
            expect(screen.getByRole('region', { name: 'Screening summary' })).toHaveTextContent('Name: Tech Panel');
        });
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

    it('calls onActivityChanged once after a successful screening save', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate, unscreenedCandidate]);
        saveInterviewQna.mockResolvedValue({
            id: 31,
            interview_round: 'Recruiter',
            interview_status: 'scheduled',
            candidate_answer: [],
        });
        const onActivityChanged = vi.fn();
        renderModal(true, onActivityChanged);
        await selectCandidate('2');

        fireEvent.change(screen.getByLabelText('Question 1'), {
            target: { value: 'Availability?' },
        });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        await waitFor(() => expect(saveInterviewQna).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(onActivityChanged).toHaveBeenCalledTimes(1));
    });

    it('does not call onActivityChanged when screening save fails', async () => {
        fetchJobScreeningOverview.mockResolvedValue([screenedCandidate]);
        saveInterviewQna.mockRejectedValue(new Error('nope'));
        const onActivityChanged = vi.fn();
        renderModal(true, onActivityChanged);
        await selectCandidate('1');
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

        await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
        expect(onActivityChanged).not.toHaveBeenCalled();
    });

    it('still loads the form when the job has no shortlisted candidates', async () => {
        fetchJobScreeningOverview.mockResolvedValue([]);
        saveJobScreeningDefaults.mockResolvedValue(['Notice period?']);
        renderModal();

        expect(await screen.findByLabelText('Round')).toHaveValue('Recruiter');
        expect(screen.getByText(/No shortlisted candidates yet/)).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Notice period?' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save as default questions' }));
        await waitFor(() =>
            expect(saveJobScreeningDefaults).toHaveBeenCalledWith(42, 'Recruiter', ['Notice period?']),
        );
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
