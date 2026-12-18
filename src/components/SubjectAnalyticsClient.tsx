"use client";

import { useState, useCallback, useEffect, useRef } from 'react';
import { Search, Loader2, AlertTriangle, ArrowLeft, X } from 'lucide-react';
import { SubjectAnalytics, fetchSubjectAnalytics, fetchSubjectCodes } from '@/lib/data';
import { formatGrade } from '@/lib/utils';
import { useCollege } from '@/components/CollegeProvider';
import { BrandHeading } from '@/components/BrandHeading';
import {
    MarksHistogramChart,
    BranchAvgMarksChart,
    SubjectYearTrendChart,
} from '@/components/AnalyticsCharts';

// Fallback ordering for legacy responses without grade_breakdown (NSUT/DTU convention: O above A+).
const GRADE_ORDER = ['O', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D', 'P', 'F', 'FD'];
const GRADE_COLORS: Record<string, string> = {
    'A+': '#059669', O: '#2D6A4F', A: '#3B82F6',
    'B+': '#14B8A6', B: '#F59E0B', 'C+': '#FB923C', C: '#F97316',
    D: '#EA580C', P: '#A16207', F: '#EF4444', FD: '#DC2626',
};

type GradeRow = { grade: string; count: number; percentage: number };
type Filters = { year: string; branch: string };
const NO_FILTERS: Filters = { year: '', branch: '' };

/** Normalise legacy grade keys from older API deployments ("0" → "O", "c" → "C", drop RL/blank). */
function normaliseGradeKey(raw: string): string | null {
    const g = raw.trim().toUpperCase();
    if (g === '0') return 'O';
    if (!g || g === 'RL') return null;
    return g;
}

/**
 * Rows ordered best → worst. Uses the API's grade_breakdown when present (handles IGDTUW's A+
 * top grade and DTU's P); otherwise rebuilds it from grade_distribution.
 */
function buildGradeRows(data: SubjectAnalytics): GradeRow[] {
    if (data.grade_breakdown?.length) {
        return data.grade_breakdown.filter((g) => g.count > 0);
    }
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(data.grade_distribution ?? {})) {
        const g = normaliseGradeKey(k);
        if (g) counts[g] = (counts[g] ?? 0) + (Number(v) || 0);
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    const rank = (g: string) => { const i = GRADE_ORDER.indexOf(g); return i === -1 ? GRADE_ORDER.length : i; };
    return Object.entries(counts)
        .filter(([, c]) => c > 0)
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(([grade, count]) => ({ grade, count, percentage: Math.round((count / total) * 10000) / 100 }));
}

// Theme-aware verdict colours; VERDICT_STYLES (shared) are fixed light-mode hexes.
const VERDICT_THEME: Record<string, { bg: string; text: string; border: string }> = {
    'Safe Pick': { bg: 'var(--success-bg)', text: 'var(--success)', border: 'var(--success)' },
    'Moderate Pick': { bg: 'var(--warning-bg)', text: 'var(--warning)', border: 'var(--warning)' },
    'Risky Pick': { bg: 'var(--danger-bg)', text: 'var(--danger)', border: 'var(--danger)' },
};

const RELATIVE_STYLES: Record<string, { bg: string; text: string; border: string }> = {
    Scoring: { bg: 'var(--success-bg)', text: 'var(--success)', border: 'var(--success)' },
    'On par': { bg: 'var(--background)', text: 'var(--text-primary)', border: 'var(--border-strong)' },
    'Tougher than usual': { bg: 'var(--danger-bg)', text: 'var(--danger)', border: 'var(--danger)' },
};

function formatDelta(n: number): string {
    const abs = Math.abs(n).toFixed(2);
    return n > 0 ? `+${abs}` : n < 0 ? `\u2212${abs}` : abs;
}

function readFiltersFromUrl(): Filters {
    if (typeof window === 'undefined') return NO_FILTERS;
    const sp = new URLSearchParams(window.location.search);
    return { year: sp.get('year') ?? '', branch: (sp.get('branch') ?? '').toUpperCase() };
}

function subjectUrl(code: string, f: Filters): string {
    const sp = new URLSearchParams();
    if (f.year) sp.set('year', f.year);
    if (f.branch) sp.set('branch', f.branch);
    const qs = sp.toString();
    return `/subjects/${encodeURIComponent(code)}${qs ? `?${qs}` : ''}`;
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
    return (
        <div className="card p-4">
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</p>
            <p className="font-black text-2xl mt-1" style={{ color: 'var(--text-primary)' }}>{value}</p>
            {sub && <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{sub}</p>}
        </div>
    );
}

export function SubjectAnalyticsClient({ initialCode }: { initialCode?: string }) {
    const { college } = useCollege();
    const [code, setCode] = useState(initialCode ?? '');
    const [data, setData] = useState<SubjectAnalytics | null>(null);
    // Unfiltered response for the current subject — source of the year/branch filter options.
    const [baseData, setBaseData] = useState<SubjectAnalytics | null>(null);
    const [filters, setFilters] = useState<Filters>(NO_FILTERS);
    const [filterLoading, setFilterLoading] = useState(false);
    const [filterEmpty, setFilterEmpty] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [searched, setSearched] = useState(Boolean(initialCode));

    const [allCodes, setAllCodes] = useState<string[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [activeSuggestion, setActiveSuggestion] = useState(-1);
    const suggestionBoxRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        fetchSubjectCodes(college).then(setAllCodes);
    }, [college]);

    const suggestions = code.trim()
        ? allCodes.filter((c) => c.includes(code.trim())).slice(0, 8)
        : [];

    // Close the dropdown on outside click
    useEffect(() => {
        function handleClickOutside(e: MouseEvent) {
            if (suggestionBoxRef.current && !suggestionBoxRef.current.contains(e.target as Node)) {
                setShowSuggestions(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const load = useCallback(async (rawCode: string, initialFilters: Filters = NO_FILTERS) => {
        const cleaned = rawCode.trim().toUpperCase();
        if (!cleaned) return;
        setLoading(true);
        setError(null);
        setSearched(true);
        setFilterEmpty(false);
        try {
            const hasFilters = Boolean(initialFilters.year || initialFilters.branch);
            const [base, filtered] = await Promise.all([
                fetchSubjectAnalytics(cleaned, college),
                hasFilters ? fetchSubjectAnalytics(cleaned, college, initialFilters) : Promise.resolve(null),
            ]);
            if (base) {
                // Older API deployments ignore the filter params (no `scope` field) — fall back to unfiltered.
                const useFilters = hasFilters && base.scope !== undefined;
                setBaseData(base);
                setFilters(useFilters ? initialFilters : NO_FILTERS);
                setData(useFilters ? filtered : base);
                setFilterEmpty(useFilters && !filtered);
                // Update the address bar only — a router.replace() here would trigger a real
                // Next.js navigation into /subjects/[code], remounting this component and
                // firing its auto-load effect a second time.
                window.history.replaceState(null, '', subjectUrl(cleaned, useFilters ? initialFilters : NO_FILTERS));
            } else {
                setData(null);
                setBaseData(null);
                setError(`No historical records found for subject '${cleaned}'.`);
            }
        } catch {
            setData(null);
            setBaseData(null);
            setError('Something went wrong. Please try again.');
        } finally {
            setLoading(false);
        }
    }, [college]);

    // Re-scope the already-loaded subject without blanking the page.
    const applyFilters = useCallback(async (next: Filters) => {
        if (!baseData) return;
        const code = baseData.subject_code;
        setFilters(next);
        window.history.replaceState(null, '', subjectUrl(code, next));
        if (!next.year && !next.branch) {
            setData(baseData);
            setFilterEmpty(false);
            return;
        }
        setFilterLoading(true);
        try {
            const result = await fetchSubjectAnalytics(code, college, next);
            setData(result);
            setFilterEmpty(!result);
        } catch {
            setData(null);
            setFilterEmpty(true);
        } finally {
            setFilterLoading(false);
        }
    }, [baseData, college]);

    // Auto-load when arriving via a direct URL like /subjects/CO201
    const didAutoLoad = useRef(false);
    useEffect(() => {
        if (initialCode && !didAutoLoad.current) {
            didAutoLoad.current = true;
            load(initialCode, readFiltersFromUrl());
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setShowSuggestions(false);
        load(activeSuggestion >= 0 && suggestions[activeSuggestion] ? suggestions[activeSuggestion] : code);
    }

    function selectSuggestion(value: string) {
        setCode(value);
        setShowSuggestions(false);
        setActiveSuggestion(-1);
        load(value);
    }

    function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
        if (!showSuggestions || suggestions.length === 0) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveSuggestion((i) => (i + 1) % suggestions.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveSuggestion((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
        } else if (e.key === 'Escape') {
            setShowSuggestions(false);
            setActiveSuggestion(-1);
        }
    }

    const searchBar = (
        <form onSubmit={handleSubmit} className="flex gap-2 max-w-md w-full">
            <div className="relative flex-1" ref={suggestionBoxRef}>
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
                <input
                    type="text"
                    value={code}
                    onChange={(e) => { setCode(e.target.value.toUpperCase()); setShowSuggestions(true); setActiveSuggestion(-1); }}
                    onFocus={() => setShowSuggestions(true)}
                    onKeyDown={handleKeyDown}
                    placeholder="e.g. CO201"
                    autoComplete="off"
                    className="input mono"
                    style={{ paddingLeft: '2.25rem' }}
                />
                {showSuggestions && suggestions.length > 0 && (
                    <ul
                        className="absolute left-0 right-0 mt-1 rounded-lg overflow-hidden shadow-lg z-20"
                        style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
                    >
                        {suggestions.map((s, i) => (
                            <li key={s}>
                                <button
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => selectSuggestion(s)}
                                    className="w-full text-left px-3 py-2 text-sm mono transition-colors"
                                    style={{
                                        color: 'var(--text-primary)',
                                        backgroundColor: i === activeSuggestion ? 'var(--accent)' : 'transparent',
                                    }}
                                >
                                    {s}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            <button type="submit" className="btn-accent px-5 text-sm">Look Up</button>
        </form>
    );

    if (!searched) {
        return (
            <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 space-y-6">
                <div className="text-center">
                    <BrandHeading
                        className="text-3xl sm:text-5xl tracking-tight font-black"
                        style={{ fontFamily: 'var(--font-bungee), Bungee, sans-serif', color: 'var(--text-primary)' }}
                    />
                </div>
                <div className="card p-6 sm:p-8 text-center">
                    <h2 className="text-xl font-black" style={{ color: 'var(--text-primary)' }}>Subject Lookup</h2>
                    <p className="text-sm mt-2 mb-4" style={{ color: 'var(--text-secondary)' }}>
                        Enter a subject code to see how it has historically played out — grade distribution, pass rate, and whether you should take it.
                    </p>
                    <div className="flex justify-center">{searchBar}</div>
                </div>
            </div>
        );
    }

    if (loading) {
        return (
            <div className="max-w-3xl mx-auto px-4 py-20 text-center">
                <Loader2 size={28} className="animate-spin mx-auto mb-4" style={{ color: 'var(--accent)' }} />
                <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>Crunching the numbers…</p>
                <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>Fetching analytics for {code}</p>
            </div>
        );
    }

    if (error || !baseData || (!data && !filterEmpty)) {
        return (
            <div className="max-w-3xl mx-auto px-4 py-20 text-center">
                <AlertTriangle size={24} className="mx-auto mb-3" style={{ color: 'var(--danger)' }} />
                <p className="font-semibold" style={{ color: 'var(--danger)' }}>{error ?? 'No data found.'}</p>
                <div className="flex items-center justify-center gap-3 mt-4">
                    <button onClick={() => { setSearched(false); setError(null); setCode(''); window.history.replaceState(null, '', '/subjects'); }} className="btn-ghost text-sm">
                        Try Another Subject
                    </button>
                </div>
            </div>
        );
    }

    const yearOptions = [...new Set([...baseData.year_breakdown.map((y) => String(y.year_of_study)), filters.year])]
        .filter(Boolean)
        .sort((a, b) => b.localeCompare(a));
    const branchOptions = [...new Set([...baseData.branch_breakdown.map((b) => b.branch_code), filters.branch])]
        .filter((b) => b && b !== 'Unknown')
        .sort();
    const hasFilters = Boolean(filters.year || filters.branch);
    // Older API deployments ignore ?year/&branch and omit `scope` — don't offer filters they'd silently ignore.
    const filtersSupported = baseData.scope !== undefined;
    const showFilterBar = filtersSupported && (yearOptions.length > 1 || branchOptions.length > 1 || hasFilters);
    const scopeLabel = [filters.year && `${filters.year} batch`, filters.branch].filter(Boolean).join(' · ');

    const filterBar = showFilterBar && (
        <div className="card p-3 sm:p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
                <p className="section-label">Scope</p>
                <div className="flex items-center gap-2 min-w-0">
                    {filterLoading && <Loader2 size={14} className="animate-spin shrink-0" style={{ color: 'var(--accent)' }} />}
                    {hasFilters && (
                        <button
                            onClick={() => applyFilters(NO_FILTERS)}
                            className="inline-flex items-center gap-1 text-xs font-medium"
                            style={{ color: 'var(--accent)' }}
                        >
                            <X size={12} /> Clear
                        </button>
                    )}
                </div>
            </div>
            {(yearOptions.length > 1 || filters.year) && (
                <div className="flex items-center gap-2 overflow-x-auto -mx-1 px-1 pb-0.5" role="group" aria-label="Filter by batch">
                    <span className="text-xs w-12 shrink-0" style={{ color: 'var(--text-muted)' }}>Batch</span>
                    {['', ...yearOptions].map((y) => (
                        <button
                            key={y || 'all'}
                            onClick={() => applyFilters({ ...filters, year: y })}
                            className={`pill-toggle ${filters.year === y ? 'active' : ''}`}
                            aria-pressed={filters.year === y}
                        >
                            {y || 'All'}
                        </button>
                    ))}
                </div>
            )}
            {(branchOptions.length > 1 || filters.branch) && (
                <div className="flex items-center gap-2">
                    <label htmlFor="subject-branch-filter" className="text-xs w-12 shrink-0" style={{ color: 'var(--text-muted)' }}>Branch</label>
                    <select
                        id="subject-branch-filter"
                        value={filters.branch}
                        onChange={(e) => applyFilters({ ...filters, branch: e.target.value })}
                        className="input mono max-w-[12rem]"
                        style={{ height: 34 }}
                    >
                        <option value="">All branches</option>
                        {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
                    </select>
                </div>
            )}
        </div>
    );

    const backButton = (
        <button
            onClick={() => { setSearched(false); setData(null); setBaseData(null); setFilters(NO_FILTERS); setFilterEmpty(false); setError(null); setCode(''); window.history.replaceState(null, '', '/subjects'); }}
            className="inline-flex items-center gap-1.5 text-sm group"
            style={{ color: 'var(--text-secondary)' }}
        >
            <ArrowLeft size={14} className="group-hover:-translate-x-0.5 transition-transform" />
            Look Up Another Subject
        </button>
    );

    if (filterEmpty || !data) {
        return (
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
                {backButton}
                <h1 className="text-3xl font-extrabold tracking-tight" style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-mono), monospace' }}>
                    {baseData.subject_code}
                </h1>
                {filterBar}
                <div className="card p-8 text-center">
                    <AlertTriangle size={22} className="mx-auto mb-3" style={{ color: 'var(--warning)' }} />
                    <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>No data for this subject with the given filters</p>
                    {scopeLabel && <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>{scopeLabel}</p>}
                    <button onClick={() => applyFilters(NO_FILTERS)} className="btn-ghost text-sm mt-4">
                        Clear filters
                    </button>
                </div>
            </div>
        );
    }

    const verdictStyle = VERDICT_THEME[data.verdict.label] || VERDICT_THEME['Moderate Pick'];
    const gradeRows = buildGradeRows(data);
    const maxGradePct = Math.max(...gradeRows.map((g) => g.percentage), 1);
    const relative = data.relative_difficulty ?? null;
    const relativeStyle = relative ? (RELATIVE_STYLES[relative.label] ?? RELATIVE_STYLES['On par']) : null;
    const bands = data.cgpa_band_breakdown?.filter((b) => b.total_students > 0) ?? [];
    const showMostCommon = data.year_breakdown.some((y) => y.most_common_grade);

    return (
        <div className={`max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-8 transition-opacity ${filterLoading ? 'opacity-60' : ''}`}>
            {backButton}

            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-extrabold tracking-tight" style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-mono), monospace' }}>
                        {data.subject_code} {data.is_killer && <span>🔥</span>}
                    </h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                        Based on {data.total_students.toLocaleString()} {hasFilters ? '' : 'historical '}student records
                        {scopeLabel && <> · <span className="font-semibold" style={{ color: 'var(--accent)' }}>{scopeLabel}</span></>}
                    </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
                    <div className="card p-4 sm:max-w-xs" style={{ backgroundColor: verdictStyle.bg, borderColor: `color-mix(in srgb, ${verdictStyle.border} 35%, transparent)` }}>
                        <p className="badge inline-block mb-1.5" style={{ backgroundColor: verdictStyle.text, color: 'var(--surface)' }}>
                            {data.verdict.label}
                        </p>
                        <p className="text-sm" style={{ color: verdictStyle.text }}>{data.verdict.reason}</p>
                    </div>
                    {relative && relativeStyle && (
                        <div className="card p-4 sm:max-w-xs" style={{ backgroundColor: relativeStyle.bg, borderColor: `color-mix(in srgb, ${relativeStyle.border} 35%, transparent)` }}>
                            <p className="section-label" style={{ color: relativeStyle.text, opacity: 0.8 }}>vs. own CGPA</p>
                            <p className="font-black text-lg mt-0.5" style={{ color: relativeStyle.text }}>{relative.label}</p>
                            <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                                <strong className="mono" style={{ color: relativeStyle.text }}>{formatDelta(relative.avg_delta_vs_cgpa)}</strong> grade points vs students&apos; own CGPA
                                {' · '}<strong style={{ color: 'var(--text-primary)' }}>{relative.scored_above_own_cgpa_pct.toFixed(0)}%</strong> beat their CGPA here
                            </p>
                            <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                                Based on {relative.sample_size.toLocaleString()} students
                            </p>
                        </div>
                    )}
                </div>
            </div>

            {filterBar}

            {/* Stat cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard label="Avg GPA" value={formatGrade(data.avg_marks, 2)} sub={`Median ${formatGrade(data.median_marks, 2)}`} />
                <StatCard label="Pass Rate" value={`${data.pass_percentage.toFixed(1)}%`} sub={`Fail ${data.fail_percentage.toFixed(1)}%`} />
                <StatCard label="Low Grades (C or below)" value={`${data.low_grade_percentage.toFixed(1)}%`} />
                <StatCard label="Difficulty" value={data.difficulty} sub={`Harder than ${data.comparison.harder_than_percentage}% of subjects`} />
            </div>

            {/* Comparison callout */}
            <div className="card p-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
                Overall average across all subjects is <strong style={{ color: 'var(--text-primary)' }}>{formatGrade(data.comparison.overall_avg_marks_all_subjects, 2)}</strong>.
                {' '}This subject sits{' '}
                <strong style={{ color: data.comparison.difference_from_overall >= 0 ? 'var(--success, #2D6A4F)' : 'var(--danger)' }}>
                    {data.comparison.difference_from_overall >= 0 ? 'above' : 'below'} average by {Math.abs(data.comparison.difference_from_overall).toFixed(2)}
                </strong>{' '}
                grade points, and spread (std dev) is <strong style={{ color: 'var(--text-primary)' }}>{data.std_dev}</strong>.
            </div>

            {/* Charts grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="card p-4">
                    <h3 className="font-bold text-sm mb-3" style={{ color: 'var(--text-primary)' }}>Grade Distribution</h3>
                    <ul className="space-y-2">
                        {gradeRows.map((g) => (
                            <li key={g.grade} className="flex items-center gap-3 text-sm">
                                <span className="mono font-bold w-7 shrink-0" style={{ color: GRADE_COLORS[g.grade] || 'var(--text-primary)' }}>{g.grade}</span>
                                <div className="flex-1 h-5 rounded" style={{ backgroundColor: 'var(--background)' }}>
                                    <div
                                        className="h-full rounded"
                                        style={{ width: `${Math.max((g.percentage / maxGradePct) * 100, 1.5)}%`, backgroundColor: GRADE_COLORS[g.grade] || 'var(--accent)' }}
                                    />
                                </div>
                                <span className="mono text-xs w-24 shrink-0 text-right" style={{ color: 'var(--text-secondary)' }}>
                                    {g.percentage.toFixed(1)}% <span style={{ color: 'var(--text-muted)' }}>({g.count})</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="card p-4">
                    <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--text-primary)' }}>Marks Histogram</h3>
                    <MarksHistogramChart data={data.marks_histogram} />
                </div>
                {data.branch_breakdown.length > 1 && (
                    <div className="card p-4">
                        <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--text-primary)' }}>Average GPA by Branch</h3>
                        <BranchAvgMarksChart data={data.branch_breakdown} />
                    </div>
                )}
                {data.year_breakdown.length > 1 && (
                    <div className="card p-4">
                        <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--text-primary)' }}>Trend Across Batches</h3>
                        <SubjectYearTrendChart data={data.year_breakdown} />
                    </div>
                )}
            </div>

            {/* CGPA band breakdown */}
            {bands.length > 0 && (
                <div className="card p-4">
                    <h3 className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>How students at each CGPA level did</h3>
                    <p className="text-xs mt-0.5 mb-3" style={{ color: 'var(--text-muted)' }}>Find your band to see what to realistically expect.</p>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm min-w-[480px]">
                            <thead>
                                <tr style={{ color: 'var(--text-muted)' }}>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">CGPA band</th>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Students</th>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Avg GPA</th>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Typical grade</th>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Low grades</th>
                                </tr>
                            </thead>
                            <tbody>
                                {bands.map((b) => (
                                    <tr key={b.cgpa_band} style={{ borderTop: '1px solid var(--border)' }}>
                                        <td className="py-2 mono font-semibold">{b.cgpa_band}</td>
                                        <td className="py-2">{b.total_students}</td>
                                        <td className="py-2 font-semibold">{formatGrade(b.avg_marks, 2)}</td>
                                        <td className="py-2">
                                            <span className="mono font-bold" style={{ color: GRADE_COLORS[b.most_common_grade] || 'var(--text-primary)' }}>{b.most_common_grade}</span>
                                        </td>
                                        <td className="py-2">
                                            <div className="flex items-center gap-2">
                                                <div className="w-16 h-1.5 rounded-full" style={{ backgroundColor: 'var(--background)' }}>
                                                    <div className="h-full rounded-full" style={{ width: `${Math.min(b.low_grade_percentage, 100)}%`, backgroundColor: 'var(--danger)' }} />
                                                </div>
                                                <span className="text-xs mono" style={{ color: 'var(--text-secondary)' }}>{b.low_grade_percentage.toFixed(0)}%</span>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Year breakdown table */}
            {data.year_breakdown.length > 1 && (
                <div className="card p-4">
                    <h3 className="font-bold text-sm mb-3" style={{ color: 'var(--text-primary)' }}>By Batch</h3>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm min-w-[420px]">
                            <thead>
                                <tr style={{ color: 'var(--text-muted)' }}>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Batch</th>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Students</th>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Avg GPA</th>
                                    {showMostCommon && <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Typical grade</th>}
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Low grades</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.year_breakdown.map((y) => (
                                    <tr key={y.year_of_study} style={{ borderTop: '1px solid var(--border)' }}>
                                        <td className="py-2">{y.year_of_study}</td>
                                        <td className="py-2">{y.total_students}</td>
                                        <td className="py-2 font-semibold">{formatGrade(y.avg_marks, 2)}</td>
                                        {showMostCommon && (
                                            <td className="py-2 mono font-bold" style={{ color: GRADE_COLORS[y.most_common_grade ?? ''] || 'var(--text-primary)' }}>
                                                {y.most_common_grade ?? '—'}
                                            </td>
                                        )}
                                        <td className="py-2">{y.low_grade_percentage.toFixed(1)}%</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Semester breakdown table */}
            {data.semester_breakdown.length > 1 && (
                <div className="card p-4">
                    <h3 className="font-bold text-sm mb-3" style={{ color: 'var(--text-primary)' }}>By Semester</h3>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ color: 'var(--text-muted)' }}>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Semester</th>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Students</th>
                                    <th className="text-left font-medium pb-2 pr-3 whitespace-nowrap">Avg GPA</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.semester_breakdown.map((s) => (
                                    <tr key={s.semester} style={{ borderTop: '1px solid var(--border)' }}>
                                        <td className="py-2">{s.semester}</td>
                                        <td className="py-2">{s.total_students}</td>
                                        <td className="py-2 font-semibold">{formatGrade(s.avg_marks, 2)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Top scorers */}
            <div className="card p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                    <h3 className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>Top Scorers</h3>
                    {typeof data.max_scorers_count === 'number' && data.max_scorers_count > 0 && (
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>{data.max_scorers_count.toLocaleString()}</strong>{' '}
                            {data.max_scorers_count === 1 ? 'student' : 'students'} hit max marks
                        </p>
                    )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    {data.top_scorers.map((s, i) => (
                        <a
                            key={s.roll_no}
                            href={`/student/${s.roll_no}`}
                            className="p-3 rounded-lg border transition-colors hover:border-[var(--border-strong)] min-w-0"
                            style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}
                        >
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>#{i + 1}</p>
                            {s.name ? (
                                <>
                                    <p className="text-sm font-semibold mt-0.5 truncate" style={{ color: 'var(--text-primary)' }} title={s.name}>{s.name}</p>
                                    <p className="mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{s.roll_no}</p>
                                </>
                            ) : (
                                <p className="mono text-sm font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>{s.roll_no}</p>
                            )}
                            <p className="text-xs mt-1" style={{ color: GRADE_COLORS[s.grade] || 'var(--text-secondary)' }}>
                                {s.grade} · {s.marks} GPA
                            </p>
                        </a>
                    ))}
                </div>
            </div>

        </div>
    );
}
