import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';
import { candidateService, type Candidate } from '@/modules/candidates/services/candidateService';
import type { InterviewDetailPayload, JobScreeningQuestion, ScreeningOverviewRow } from '@/modules/jobs/types/jobScreening';

/** Matches DRF default PAGE_SIZE until list endpoint accepts `page_size`. */
const CANDIDATE_PAGE_SIZE = 10;
const MAX_PAGES = 50;

function candidateNumericId(c: Candidate): number | null {
    const n = Number(c.id);
    return Number.isFinite(n) ? n : null;
}

function parseListResponse(res: unknown): { rows: Candidate[]; count: number } {
    let rows: Candidate[] = [];
    let count = 0;
    if (Array.isArray(res)) {
        rows = res;
        count = res.length;
    } else if (res && typeof res === 'object' && 'results' in res && Array.isArray((res as { results: unknown }).results)) {
        const r = res as { results: Candidate[]; count?: number };
        rows = r.results;
        count = r.count ?? rows.length;
    }
    return { rows, count };
}

function emptyInterviewDetail(): InterviewDetailPayload {
    return {
        id: null,
        interview_round: '',
        interview_status: '',
        candidate_answer: [],
    };
}

function normalizeQuestions(raw: unknown): JobScreeningQuestion[] {
    const questions: JobScreeningQuestion[] = [];
    if (!Array.isArray(raw)) return questions;
    for (const q of raw) {
        if (!q || typeof q !== 'object') continue;
        const o = q as Record<string, unknown>;
        questions.push({
            id: o.id != null ? (typeof o.id === 'number' ? o.id : String(o.id)) : `tmp-${Math.random().toString(36).slice(2)}`,
            question: typeof o.question === 'string' ? o.question : String(o.question ?? ''),
            answer: typeof o.answer === 'string' ? o.answer : String(o.answer ?? ''),
            rating:
                o.rating != null && o.rating !== ''
                    ? (() => {
                          const n = Number(o.rating);
                          return Number.isFinite(n) ? n : null;
                      })()
                    : null,
            remarks: typeof o.remarks === 'string' ? o.remarks : String(o.remarks ?? ''),
            stage: typeof o.stage === 'string' ? o.stage : String(o.stage ?? ''),
        });
    }
    return questions;
}

function normalizeApiRow(raw: Record<string, unknown>): ScreeningOverviewRow | null {
    const cid = raw.candidate_id ?? raw.candidateId;
    const n = typeof cid === 'number' ? cid : Number(cid);
    if (!Number.isFinite(n)) return null;
    const interview_detail = normalizeInterviewDetail(raw.interview_detail ?? raw.interviewDetail);
    const interviews = Array.isArray(raw.interviews)
        ? raw.interviews
              .map(normalizeInterviewDetail)
              .filter((item): item is InterviewDetailPayload => item !== null)
        : undefined;
    const qList = raw.candidate_answer ?? raw.questions ?? raw.screening_questions;
    const questions = normalizeQuestions(qList);
    const name =
        typeof raw.candidate_name === 'string'
            ? raw.candidate_name
            : String(raw.full_name ?? raw.candidate_name ?? '');
    const email =
        raw.candidate_email != null && typeof raw.candidate_email === 'string'
            ? raw.candidate_email
            : raw.primary_email != null && typeof raw.primary_email === 'string'
              ? raw.primary_email
              : null;
    const candidateStatus =
        typeof raw.candidate_status === 'string'
            ? raw.candidate_status
            : raw.status != null && typeof raw.status === 'string'
              ? raw.status
              : undefined;
    return {
        candidate_id: n,
        candidate_name: name || `Candidate ${n}`,
        candidate_email: email,
        candidate_phone: stringOrNull(raw.candidate_phone),
        candidate_updated_at: stringOrNull(raw.candidate_updated_at),
        ...(candidateStatus ? { candidate_status: candidateStatus } : {}),
        current_title: stringOrNull(raw.current_title),
        years_of_experience: numberStringOrNull(raw.years_of_experience),
        expected_ctc: numberStringOrNull(raw.expected_ctc),
        expected_salary: numberStringOrNull(raw.expected_salary ?? raw.expected_ctc),
        expected_joining: stringOrNull(raw.expected_joining),
        expected_joining_date: stringOrNull(raw.expected_joining_date ?? raw.expected_joining),
        current_ctc: numberStringOrNull(raw.current_ctc),
        notice_period: stringOrNull(raw.notice_period),
        current_designation: stringOrNull(raw.current_designation),
        current_location: stringOrNull(raw.current_location),
        interview_detail,
        questions,
        ...(interviews ? { interviews } : {}),
    };
}

function normalizeInterviewDetail(raw: unknown): InterviewDetailPayload | null {
    if (!raw || typeof raw !== 'object') return null;
    const d = raw as Record<string, unknown>;
    return {
        id: d.id != null ? Number(d.id) : null,
        interview_round: typeof d.interview_round === 'string' ? d.interview_round : String(d.interview_round ?? ''),
        interview_status: typeof d.interview_status === 'string' ? d.interview_status : String(d.interview_status ?? ''),
        candidate_answer: normalizeQuestions(d.candidate_answer),
        interviewer_name: typeof d.interviewer_name === 'string' ? d.interviewer_name : '',
        updated_at: typeof d.updated_at === 'string' ? d.updated_at : null,
    };
}

function stringOrNull(value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    return typeof value === 'string' ? value : String(value);
}

function numberStringOrNull(value: unknown): number | string | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number' || typeof value === 'string') return value;
    return String(value);
}

async function fetchAllBestMatchCandidates(jobId: number, signal?: AbortSignal): Promise<Candidate[]> {
    const merged: Candidate[] = [];
    const seen = new Set<number>();
    let page = 1;
    while (page <= MAX_PAGES) {
        const res = await candidateService.getCandidates(
            { best_match_job: jobId, page },
            { signal },
        );
        const { rows, count } = parseListResponse(res);
        if (rows.length === 0) break;
        for (const c of rows) {
            const id = candidateNumericId(c);
            if (id !== null && !seen.has(id)) {
                seen.add(id);
                merged.push(c);
            }
        }
        if (merged.length >= count || rows.length < CANDIDATE_PAGE_SIZE) break;
        page += 1;
    }
    return merged;
}

/**
 * Screening rows from the screening-overview endpoint only (no candidate-pool fallback).
 * Returns null when the response has no `rows` array; throws on request failure.
 */
export async function fetchSavedJobScreeningRows(
    jobId: number,
    signal?: AbortSignal,
): Promise<ScreeningOverviewRow[] | null> {
    const response = await apiClient.get(API_ROUTES.jobs.screeningOverview(jobId), { signal });
    const data = unwrapApiResponse<{ rows?: unknown[] }>(response.data);
    if (!Array.isArray(data.rows)) return null;
    const out: ScreeningOverviewRow[] = [];
    for (const r of data.rows) {
        if (r && typeof r === 'object') {
            const row = normalizeApiRow(r as Record<string, unknown>);
            if (row) out.push(row);
        }
    }
    return out;
}

/**
 * Load screening overview for a job.
 * Tries the future REST endpoint; until the backend exists, builds rows from best-match candidates only (empty Q&A).
 */
export async function fetchJobScreeningOverview(jobId: number, signal?: AbortSignal): Promise<ScreeningOverviewRow[]> {
    try {
        const rows = await fetchSavedJobScreeningRows(jobId, signal);
        if (rows) return rows;
    } catch {
        /* 404 / no route yet — use candidate pool */
    }

    const candidates = await fetchAllBestMatchCandidates(jobId, signal);
    return candidates.map((c) => {
        const id = candidateNumericId(c);
        const cid = id ?? 0;
        return {
            candidate_id: cid,
            candidate_name: c.full_name?.trim() || `Candidate ${cid}`,
            candidate_email: c.primary_email?.trim() || null,
            candidate_phone: c.phone?.trim() || null,
            candidate_updated_at: c.updated_at ?? null,
            candidate_status: c.status,
            current_title: c.current_title ?? null,
            years_of_experience: c.years_of_experience ?? null,
            expected_ctc: c.expected_ctc ?? null,
            expected_salary: c.expected_salary ?? c.expected_ctc ?? null,
            expected_joining: c.expected_joining ?? null,
            expected_joining_date: c.expected_joining_date ?? c.expected_joining ?? null,
            current_ctc: c.current_ctc ?? null,
            notice_period: c.notice_period ?? null,
            current_designation: c.current_designation ?? null,
            current_location: c.current_location ?? null,
            interview_detail: emptyInterviewDetail(),
            questions: [],
        };
    });
}

export type SaveInterviewQnaPayload = {
    id?: number | null;
    candidate: number;
    job: number;
    interview_round: string;
    interview_status: string;
    /** Optional; omitted keeps the saved value. */
    interviewer_name?: string;
    candidate_answer: JobScreeningQuestion[];
};

export type InterviewStageChoice = {
    value: string;
    label: string;
};

export async function fetchInterviewStageChoices(signal?: AbortSignal): Promise<InterviewStageChoice[]> {
    const response = await apiClient.get(API_ROUTES.interviews.stageChoices, { signal });
    const data = unwrapApiResponse<{ choices?: unknown[] }>(response.data);
    const raw = Array.isArray(data.choices) ? data.choices : [];
    return raw
        .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const obj = item as Record<string, unknown>;
            const value = typeof obj.value === 'string' ? obj.value : '';
            const label = typeof obj.label === 'string' ? obj.label : value;
            return value ? { value, label } : null;
        })
        .filter((item): item is InterviewStageChoice => item !== null);
}

export async function saveInterviewQna(payload: SaveInterviewQnaPayload): Promise<InterviewDetailPayload> {
    const body = {
        candidate: payload.candidate,
        job: payload.job,
        interview_round: payload.interview_round,
        interview_status: payload.interview_status,
        ...(payload.interviewer_name !== undefined ? { interviewer_name: payload.interviewer_name } : {}),
        candidate_answer: payload.candidate_answer.map((q) => ({
            question: q.question,
            answer: q.answer,
            rating: q.rating,
            remarks: q.remarks,
            stage: q.stage,
        })),
    };
    const response = payload.id
        ? await apiClient.patch(API_ROUTES.interviews.qnaDetail(payload.id), body)
        : await apiClient.post(API_ROUTES.interviews.qna, body);
    const data = unwrapApiResponse<{
        id: number;
        interview_round: string;
        interview_status: string;
        candidate_answer: unknown;
        candidate_status?: string;
        interviewer_name?: string;
        updated_at?: string | null;
    }>(response.data);
    return {
        id: data.id,
        interview_round: data.interview_round,
        interview_status: data.interview_status,
        candidate_answer: normalizeQuestions(data.candidate_answer),
        interviewer_name: typeof data.interviewer_name === 'string' ? data.interviewer_name : '',
        updated_at: typeof data.updated_at === 'string' ? data.updated_at : null,
        ...(typeof data.candidate_status === 'string' ? { candidate_status: data.candidate_status } : {}),
    };
}

/** Default screening questions for one job, keyed by interview round. */
export type ScreeningDefaultQuestions = Record<string, string[]>;

function normalizeDefaultQuestions(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter((q): q is string => typeof q === 'string' && q.trim() !== '').map((q) => q.trim());
}

export async function fetchJobScreeningDefaults(
    jobId: number,
    signal?: AbortSignal,
): Promise<ScreeningDefaultQuestions> {
    const response = await apiClient.get(API_ROUTES.interviews.defaultQuestions(jobId), { signal });
    const data = unwrapApiResponse<{ results?: unknown }>(response.data);
    const rows = Array.isArray(data?.results) ? data.results : [];
    const defaults: ScreeningDefaultQuestions = {};
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const { interview_round: round, questions } = row as Record<string, unknown>;
        if (typeof round === 'string' && round.trim()) {
            defaults[round.trim()] = normalizeDefaultQuestions(questions);
        }
    }
    return defaults;
}

/** Replaces the default questions for one job and round; returns the saved list. */
export async function saveJobScreeningDefaults(
    jobId: number,
    interviewRound: string,
    questions: string[],
): Promise<string[]> {
    const response = await apiClient.put(API_ROUTES.interviews.defaultQuestions(jobId), {
        interview_round: interviewRound,
        questions,
    });
    const data = unwrapApiResponse<{ questions?: unknown }>(response.data);
    return normalizeDefaultQuestions(data?.questions);
}
