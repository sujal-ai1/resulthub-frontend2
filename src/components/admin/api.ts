'use client';

// Client for the two admin APIs described in resulthubnsut/docs/ADMIN_API.md:
//   • backend admin API  → `${NEXT_PUBLIC_API_BASE_URL}/admin/*`  (base already ends in /api)
//   • pipeline API       → configurable, default http://127.0.0.1:8787/api (owner's Mac)
// Tokens live in sessionStorage only (cleared when the tab closes).

import { useCallback, useEffect, useRef, useState } from 'react';

export type College = 'nsut' | 'dtu' | 'igdtuw';
export const COLLEGES: College[] = ['nsut', 'dtu', 'igdtuw'];

const BACKEND_BASE = `${process.env.NEXT_PUBLIC_API_BASE_URL || 'https://api.resulthubnsut.com/api'}/admin`;
export const DEFAULT_PIPELINE_BASE = 'http://127.0.0.1:8787/api';

const K_BACKEND = 'rh_admin_backend_token';
const K_PIPELINE = 'rh_admin_pipeline_token';
const K_PIPELINE_BASE = 'rh_admin_pipeline_base'; // localStorage: not a secret, survives tabs

// ── token / settings storage ───────────────────────────────

export const store = {
    backendToken: () => safe(() => sessionStorage.getItem(K_BACKEND)) || '',
    pipelineToken: () => safe(() => sessionStorage.getItem(K_PIPELINE)) || '',
    pipelineBase: () => (safe(() => localStorage.getItem(K_PIPELINE_BASE)) || DEFAULT_PIPELINE_BASE).replace(/\/+$/, ''),
    setTokens(backend: string, pipeline: string) {
        safe(() => sessionStorage.setItem(K_BACKEND, backend.trim()));
        safe(() => sessionStorage.setItem(K_PIPELINE, pipeline.trim()));
    },
    setPipelineBase(url: string) {
        safe(() => localStorage.setItem(K_PIPELINE_BASE, url.trim().replace(/\/+$/, '')));
    },
    clear() {
        safe(() => sessionStorage.removeItem(K_BACKEND));
        safe(() => sessionStorage.removeItem(K_PIPELINE));
    },
};

function safe<T>(fn: () => T): T | null {
    try { return fn(); } catch { return null; }
}

// ── errors ─────────────────────────────────────────────────

export type ApiTarget = 'backend' | 'pipeline';

export class AdminApiError extends Error {
    constructor(
        message: string,
        public status: number,          // 0 = network failure / unreachable
        public target: ApiTarget,
        public data: unknown = null,
    ) {
        super(message);
        this.name = 'AdminApiError';
    }
    get unauthorized() { return this.status === 401; }
    get unreachable() { return this.status === 0; }
    /** Backend returns 503 when ADMIN_TOKEN isn't set on the server. */
    get notConfigured() { return this.status === 503 && this.target === 'backend'; }
}

// A 401 anywhere sends the user back to the login screen.
type UnauthorizedListener = (target: ApiTarget) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();
export function onUnauthorized(fn: UnauthorizedListener) {
    unauthorizedListeners.add(fn);
    return () => { unauthorizedListeners.delete(fn); };
}

// ── core request ───────────────────────────────────────────

interface RequestOpts {
    method?: 'GET' | 'POST' | 'PATCH';
    body?: unknown;          // JSON-encoded unless FormData
    query?: Record<string, string | number | boolean | undefined | null>;
    signal?: AbortSignal;
    token?: string;          // override (used by the login check)
    base?: string;           // override (used by settings "test connection")
}

async function request<T>(target: ApiTarget, path: string, opts: RequestOpts = {}): Promise<T> {
    const base = opts.base ?? (target === 'backend' ? BACKEND_BASE : store.pipelineBase());
    const token = opts.token ?? (target === 'backend' ? store.backendToken() : store.pipelineToken());

    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) {
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    const url = `${base}${path}${qs.toString() ? `?${qs}` : ''}`;

    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let body: BodyInit | undefined;
    if (opts.body instanceof FormData) body = opts.body;
    else if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(opts.body);
    }

    let res: Response;
    try {
        res = await fetch(url, { method: opts.method ?? 'GET', headers, body, signal: opts.signal, cache: 'no-store' });
    } catch (e) {
        if ((e as Error)?.name === 'AbortError') throw e;
        throw new AdminApiError(
            target === 'pipeline' ? 'Pipeline API unreachable' : 'Backend API unreachable',
            0, target,
        );
    }

    const json = await res.json().catch(() => null);
    if (!res.ok || json?.success === false) {
        const message = (typeof json?.message === 'string' && json.message) || `${res.status} ${res.statusText}`;
        const err = new AdminApiError(message, res.status, target, json?.data ?? null);
        if (res.status === 401 && !opts.token) unauthorizedListeners.forEach(fn => fn(target));
        throw err;
    }
    return (json && 'data' in json ? json.data : json) as T;
}

/** Roll numbers may contain "/" (DTU): keep slashes as path separators, encode each segment. */
export const encodeRoll = (roll: string) => roll.split('/').map(encodeURIComponent).join('/');

// ── types (mirror ADMIN_API.md) ────────────────────────────

export interface StorageInfo {
    used_mb: number; quota_mb: number; pct: number;
    level: 'ok' | 'warn' | 'critical';
    databases: { name: string; data_mb: number; index_mb: number; total_mb: number; is_result_db: boolean }[];
}
export interface CollegeOverview {
    college: College;
    students: number; sgpas: number; scores: number;
    scores_with_credits: number; subjects: number; cachedstats: number;
    profile_views_total: number;
    batches: { year: string; students: number; semesters: Record<string, number> }[];
    last_result_update: string | null;
}
export interface Overview { storage: StorageInfo; colleges: CollegeOverview[] }

export interface Paged<T> { items: T[]; page: number; totalPages: number; total: number }

export interface AdminStudentRow {
    rollNo: string; name: string; branch_code: string; year_of_study: string;
    cgpa: number; rank: number; branch_rank: number; percentile: number;
    credits_completed: number; profile_views: number; semesters: string[];
}
export interface AdminSubjectScore { subject_code: string; grade: string; marks: number | string; credits?: number | null; credits_source?: string | null }
export interface AdminStudentDetail extends Omit<AdminStudentRow, 'semesters'> {
    semesters: { semester: string | number; sgpa: number; credits_registered: number | string; credits_secured: number | string; subjects: AdminSubjectScore[] }[];
}
export type CreditSource = 'printed' | 'inferred' | 'catalog' | 'manual';
export interface AdminSubject {
    subject_code: string; credits: number | null; credits_source: CreditSource | null;
    semesters: (string | number)[]; branches: string[]; updated_at: string | null; score_rows: number;
}

export interface PipelineHealth {
    ok: boolean; version: string; staging_uri: string; colleges: College[];
    busy: boolean; current_job: string | null;
}
export type BatchStatus = 'staged' | 'approved' | 'promoted' | 'rejected';
export interface BatchDiff {
    new_students: number; new_student_semesters: number; changed_grades: number;
    pass_to_fail_grades: number; changed_sgpas: number;
}
export interface BatchSummary {
    batch_id: string; college: College; status: BatchStatus; kind: string; title: string;
    semesters: (number | string)[]; years: string[]; students: number; valid: boolean;
    failed_checks: string[]; diff: BatchDiff | null;
    published_at: string | null; created_at: string | null; promoted_at: string | null;
}
export interface ValidationCheck { name: string; ok: boolean; severity: string; detail: string }
export interface BatchDetail extends BatchSummary {
    validation: { ok: boolean; checks: ValidationCheck[] };
    credits: { groups: unknown[]; unresolved: unknown[]; weak_subjects: unknown[] };
    live_diff: (Partial<BatchDiff> & { blocking_reasons?: string[]; [k: string]: unknown }) | null;
    /** Set when live_diff couldn't be computed (prod unreachable, or batch not staged). */
    live_diff_error?: string | null;
    warnings: string[];
    source: { title: string; url: string; published_at: string | null; kind: string; meta: unknown } | null;
    file_path: string | null;
}
export interface BatchRow {
    roll_no: string; name: string; branch_code: string; year_of_study: string; semester: number | string;
    sgpa: number; credits_registered: number | null; credits_secured: number | null; is_lateral: boolean; partial: boolean;
    subjects: AdminSubjectScore[]; diff: unknown;
}
export type JobStatus = 'queued' | 'running' | 'done' | 'failed';
/** Shape of job.result when an approve / approve-all is refused (see ADMIN_API.md). */
export interface ApproveRefusal {
    refused: true;
    reason_type: 'validation' | 'order' | 'state';
    blocking_reasons: string[];
    batch_id: string;
}
export const isRefusal = (r: unknown): r is ApproveRefusal =>
    !!r && typeof r === 'object' && (r as { refused?: unknown }).refused === true;
export interface Job {
    id: string; type: string; params: unknown; status: JobStatus;
    started_at: string | null; finished_at: string | null; result: unknown; error: string | null;
    log?: string[]; log_next?: number; progress?: { done: number; total: number };
}
export interface Run { run_id: string; college: College; kind: string; status?: string; duration_s?: number | null; started_at: string; finished_at: string | null; summary: unknown }
export interface Source {
    source_id: string; college: College; title: string; kind: string; semester: number | string | null;
    status: string; attempts: number; last_error: string | null; published_at: string | null; updated_at: string | null;
}
export interface DtuInboxItem {
    file: string; sha: string; program: string; semester: number | string | null; branch: string | null;
    kind: string; exam_session: string | null; batches: string[]; state: string; ignored_reason: string | null;
}
export interface DtuTodo {
    page_saved_at: string | null;
    items: { filename: string; url: string; session: string; kind: string; semester: number | string; branch: string; group: string }[];
}

// ── endpoints ──────────────────────────────────────────────

export const backend = {
    session: (token?: string) => request<{ colleges: College[] }>('backend', '/session', { token }),
    /** Cached 60s server-side (cold call ≈5s); refresh=true bypasses the cache. */
    overview: (refresh = false) => request<Overview>('backend', '/overview', { query: { refresh: refresh ? 1 : undefined } }),
    clearCache: (c: College, scope: 'all' | 'stats' | 'subjects' | 'wrapped' | 'battle') =>
        request<{ deleted: number }>('backend', `/${c}/cache/clear`, { method: 'POST', body: { scope } }),
    recomputeStats: (c: College) =>
        request<{ cachedAt: string; years: string[] }>('backend', `/${c}/stats/recompute`, { method: 'POST' }),
    students: (c: College, q: { q?: string; year?: string; branch?: string; page?: number }) =>
        request<Paged<AdminStudentRow>>('backend', `/${c}/students`, { query: q }),
    student: (c: College, roll: string) => request<AdminStudentDetail>('backend', `/${c}/students/${encodeRoll(roll)}`),
    updateStudent: (c: College, roll: string, patch: Partial<Pick<AdminStudentRow, 'name' | 'branch_code' | 'year_of_study'>>) =>
        request<AdminStudentDetail>('backend', `/${c}/students/${encodeRoll(roll)}`, { method: 'PATCH', body: patch }),
    resetViews: (c: College, roll: string) =>
        request<{ rollNo: string; profile_views: number }>('backend', `/${c}/students/${encodeRoll(roll)}/reset-views`, { method: 'POST' }),
    subjects: (c: College, q: { q?: string; source?: string; page?: number }) =>
        request<Paged<AdminSubject>>('backend', `/${c}/subjects`, { query: q }),
    updateSubject: (c: College, code: string, credits: number) =>
        request<{ subject_code: string; credits: number; scores_updated: number }>('backend', `/${c}/subjects/${encodeURIComponent(code)}`, { method: 'PATCH', body: { credits } }),
};

export const pipeline = {
    health: (base?: string) => request<PipelineHealth>('pipeline', '/health', { base, token: '' }),
    /** Cheap authenticated call used to validate the pipeline token at login. */
    checkToken: (token: string, base?: string) => request<Job[]>('pipeline', '/jobs', { query: { limit: 1 }, token, base }),
    batches: (q: { college?: string; status?: string; valid?: string; q?: string }) =>
        request<BatchSummary[]>('pipeline', '/batches', { query: q }),
    batch: (id: string) => request<BatchDetail>('pipeline', `/batches/${encodeURIComponent(id)}`),
    batchRows: (id: string, q: { limit?: number; offset?: number; q?: string }) =>
        request<{ total: number; rows: BatchRow[] }>('pipeline', `/batches/${encodeURIComponent(id)}/rows`, { query: q }),
    approve: (id: string, opts: { force?: boolean; allow_regression?: boolean } = {}) =>
        request<Job>('pipeline', `/batches/${encodeURIComponent(id)}/approve`, { method: 'POST', body: opts }),
    reject: (id: string, reason: string) =>
        request<{ batch_id: string; status: 'rejected' }>('pipeline', `/batches/${encodeURIComponent(id)}/reject`, { method: 'POST', body: { reason } }),
    approveAllPlan: (college: College) =>
        request<{ batches: BatchSummary[]; failed_validation: number }>('pipeline', '/approve-all/plan', { query: { college } }),
    approveAll: (college: College) => request<Job>('pipeline', '/approve-all', { method: 'POST', body: { college } }),
    restage: (body: { college: College; batch_ids?: string[]; failed_only?: boolean }) =>
        request<Job>('pipeline', '/restage', { method: 'POST', body }),
    watch: (body: { college?: College; dry_run?: boolean }) => request<Job>('pipeline', '/watch', { method: 'POST', body }),
    backfill: (body: { college: College; since?: string; archive?: boolean }) =>
        request<Job>('pipeline', '/backfill', { method: 'POST', body }),
    runs: (q: { college?: string; limit?: number }) => request<Run[]>('pipeline', '/runs', { query: q }),
    sources: (q: { college?: string; status?: string; limit?: number }) => request<Source[]>('pipeline', '/sources', { query: q }),
    dtuInbox: () => request<DtuInboxItem[]>('pipeline', '/dtu/inbox'),
    dtuUpload: (files: File[]) => {
        const fd = new FormData();
        files.forEach(f => fd.append('files[]', f, f.name));
        return request<{ saved: string[]; inbox: DtuInboxItem[] }>('pipeline', '/dtu/upload', { method: 'POST', body: fd });
    },
    dtuTodo: () => request<DtuTodo>('pipeline', '/dtu/todo'),
    dtuResultsPage: (file: File) => {
        const fd = new FormData();
        fd.append('file', file, file.name);
        return request<DtuTodo>('pipeline', '/dtu/results-page', { method: 'POST', body: fd });
    },
    jobs: (limit = 20) => request<Job[]>('pipeline', '/jobs', { query: { limit } }),
    job: (id: string, since = 0, signal?: AbortSignal) =>
        request<Job>('pipeline', `/jobs/${encodeURIComponent(id)}`, { query: { since }, signal }),
};

// ── hooks ──────────────────────────────────────────────────

/** Generic loader: returns { data, error, loading, reload }. Re-runs when `deps` change. */
export function useAdminQuery<T>(fn: () => Promise<T>, deps: unknown[], enabled = true) {
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState<AdminApiError | Error | null>(null);
    const [loading, setLoading] = useState(enabled);
    const [nonce, setNonce] = useState(0);
    const fnRef = useRef(fn);
    useEffect(() => { fnRef.current = fn; });

    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        // Loading flag flips inside the async tick so the effect body stays side-effect-free.
        Promise.resolve()
            .then(() => { if (!cancelled) setLoading(true); })
            .then(() => fnRef.current())
            .then(d => { if (!cancelled) { setData(d); setError(null); } })
            .catch(e => { if (!cancelled && (e as Error)?.name !== 'AbortError') setError(e); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [...deps, nonce, enabled]);

    const reload = useCallback(() => setNonce(n => n + 1), []);
    return { data, error, loading, reload, setData };
}

/**
 * Tails a pipeline job: polls GET /jobs/:id?since=n every ~1.5s until done/failed,
 * accumulating log lines. Uses `log_next` when the API provides it, else since += lines.
 */
export function useJobTail(jobId: string | null, onFinish?: (job: Job) => void) {
    const [job, setJob] = useState<Job | null>(null);
    const [lines, setLines] = useState<string[]>([]);
    const [error, setError] = useState<AdminApiError | Error | null>(null);
    const finishRef = useRef(onFinish);
    useEffect(() => { finishRef.current = onFinish; });

    useEffect(() => {
        if (!jobId) return;
        const ctrl = new AbortController();
        let since = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let first = true;

        const tick = async () => {
            try {
                const j = await pipeline.job(jobId, since, ctrl.signal);
                const newLines = j.log ?? [];
                since = typeof j.log_next === 'number' ? j.log_next : since + newLines.length;
                if (first) { setLines(newLines); first = false; }
                else if (newLines.length) setLines(prev => prev.concat(newLines).slice(-2000));
                setJob(j);
                setError(null);
                if (j.status === 'done' || j.status === 'failed') { finishRef.current?.(j); return; }
            } catch (e) {
                if ((e as Error)?.name === 'AbortError') return;
                setError(e as Error);
            }
            timer = setTimeout(tick, 1500);
        };
        tick();
        return () => { ctrl.abort(); if (timer) clearTimeout(timer); };
    }, [jobId]);

    return { job, lines, error };
}

/** Pipeline reachability, re-checked every 20s (and on demand). */
export function usePipelineHealth() {
    const q = useAdminQuery(() => pipeline.health(), []);
    const { reload } = q;
    useEffect(() => {
        const t = setInterval(reload, 20000);
        return () => clearInterval(t);
    }, [reload]);
    return { health: q.data, online: !!q.data?.ok && !q.error, checking: q.loading && !q.data, error: q.error, recheck: reload };
}

// ── formatting helpers ─────────────────────────────────────

export const fmtNum = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('en-IN'));
export function fmtTime(iso: string | null | undefined) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function fmtAgo(iso: string | null | undefined) {
    if (!iso) return '—';
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (Number.isNaN(s)) return iso;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
}
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
