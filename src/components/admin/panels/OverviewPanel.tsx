'use client';

import { useEffect, useState } from 'react';
import { RefreshCw, Database, AlertTriangle } from 'lucide-react';
import type { PanelProps } from './types';
import { backend, CollegeOverview, Overview, StorageInfo, fmtAgo, fmtNum, fmtTime, useAdminQuery, College } from '../api';
import { Badge, Button, Callout, ErrorBox, PageHeader, Panel } from '../ui';

const COLLEGE_COLOR: Record<College, string> = { nsut: '#0EA5E9', dtu: '#6366F1', igdtuw: '#10B981' };
const LEVEL_COLOR: Record<StorageInfo['level'], string> = { ok: 'var(--success)', warn: 'var(--warning)', critical: 'var(--danger)' };
const SEMS = [1, 2, 3, 4, 5, 6, 7, 8];

// ── tiny clock so "loaded Xs ago" ticks without refetching ──
function useNow(intervalMs = 5000) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), intervalMs);
        return () => clearInterval(t);
    }, [intervalMs]);
    return now;
}

function Skeleton({ className = '' }: { className?: string }) {
    return <div className={`skeleton animate-pulse ${className}`} />;
}

// ── storage ────────────────────────────────────────────────

const DB_COLORS = ['#0EA5E9', '#6366F1', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#14B8A6', '#94A3B8'];

function StorageGauge({ storage }: { storage: StorageInfo }) {
    const color = LEVEL_COLOR[storage.level];
    const dbs = [...storage.databases].sort((a, b) => b.total_mb - a.total_mb);
    const free = Math.max(0, storage.quota_mb - storage.used_mb);
    return (
        <Panel title={<span className="inline-flex items-center gap-2"><Database size={14} /> Atlas storage</span>}
            subtitle="Whole shared cluster — every database on it counts against the quota.">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <div className="flex items-baseline gap-2">
                        <span className="stat-number" style={{ color }}>{storage.used_mb.toFixed(1)}</span>
                        <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>/ {storage.quota_mb} MB</span>
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{free.toFixed(1)} MB free</p>
                </div>
                <div className="text-right">
                    <div className="text-2xl font-bold tabular-nums" style={{ color }}>{storage.pct.toFixed(1)}%</div>
                    <Badge tone={storage.level === 'ok' ? 'success' : storage.level === 'warn' ? 'warning' : 'danger'}>{storage.level}</Badge>
                </div>
            </div>

            {/* Usage bar, split by database, with 80% / 92% threshold ticks */}
            <div className="relative mt-4">
                <div className="h-4 rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--border)' }}
                    role="img" aria-label={`${storage.pct.toFixed(1)}% of ${storage.quota_mb} MB used`}>
                    {dbs.map((db, i) => (
                        <div key={db.name} title={`${db.name}: ${db.total_mb.toFixed(1)} MB`}
                            style={{ width: `${(db.total_mb / storage.quota_mb) * 100}%`, backgroundColor: DB_COLORS[i % DB_COLORS.length], borderRight: '1px solid var(--surface)' }} />
                    ))}
                </div>
                {[80, 92].map(t => (
                    <div key={t} className="absolute -top-1 -bottom-1 w-px" style={{ left: `${t}%`, backgroundColor: t === 80 ? 'var(--warning)' : 'var(--danger)' }}>
                        <span className="absolute top-full mt-1 -translate-x-1/2 text-[10px] font-semibold" style={{ color: t === 80 ? 'var(--warning)' : 'var(--danger)' }}>{t}%</span>
                    </div>
                ))}
            </div>

            <div className="mt-7 overflow-x-auto -mx-4 sm:-mx-5">
                <table className="w-full data-table data-table-compact">
                    <thead>
                        <tr>
                            <th className="text-left">Database</th>
                            <th className="text-right">Data</th>
                            <th className="text-right">Index</th>
                            <th className="text-right">Total</th>
                            <th className="text-right">Share</th>
                        </tr>
                    </thead>
                    <tbody>
                        {dbs.map((db, i) => (
                            <tr key={db.name}>
                                <td>
                                    <span className="inline-flex items-center gap-2">
                                        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: DB_COLORS[i % DB_COLORS.length] }} />
                                        <span className="mono">{db.name}</span>
                                        {db.is_result_db && <Badge tone="accent">results</Badge>}
                                    </span>
                                </td>
                                <td className="text-right tabular-nums">{db.data_mb.toFixed(1)}</td>
                                <td className="text-right tabular-nums">{db.index_mb.toFixed(1)}</td>
                                <td className="text-right tabular-nums font-semibold">{db.total_mb.toFixed(1)} MB</td>
                                <td className="text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>{((db.total_mb / storage.quota_mb) * 100).toFixed(1)}%</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Panel>
    );
}

// ── per-college stats ──────────────────────────────────────

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
    return (
        <div className="min-w-0">
            <div className="section-label">{label}</div>
            <div className="text-lg font-bold tabular-nums mt-0.5 truncate" style={{ color: 'var(--text-primary)' }}>{value}</div>
            {sub && <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{sub}</div>}
        </div>
    );
}

function CollegeCard({ c, selected }: { c: CollegeOverview; selected: boolean }) {
    const creditPct = c.scores > 0 ? (c.scores_with_credits / c.scores) * 100 : 0;
    return (
        <div className="card p-4 sm:p-5 space-y-4"
            style={selected ? { borderColor: COLLEGE_COLOR[c.college], boxShadow: `0 0 0 1px ${COLLEGE_COLOR[c.college]}` } : undefined}>
            <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-bold uppercase text-sm" style={{ color: 'var(--text-primary)' }}>
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLLEGE_COLOR[c.college] }} />{c.college}
                </span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }} title={c.last_result_update ? fmtTime(c.last_result_update) : 'unknown'}>
                    results updated {c.last_result_update ? fmtAgo(c.last_result_update) : '—'}
                </span>
            </div>
            <div className="grid grid-cols-3 gap-3">
                <Stat label="Students" value={fmtNum(c.students)} />
                <Stat label="SGPA rows" value={fmtNum(c.sgpas)} />
                <Stat label="Scores" value={fmtNum(c.scores)} />
                <Stat label="Subjects" value={fmtNum(c.subjects)} sub={c.subjects === 0 ? 'catalog empty' : 'in catalog'} />
                <Stat label="Cached stats" value={fmtNum(c.cachedstats)} />
                <Stat label="Profile views" value={fmtNum(c.profile_views_total)} />
            </div>
            <div>
                <div className="flex items-center justify-between text-xs mb-1">
                    <span className="section-label">Scores with credits</span>
                    <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmtNum(c.scores_with_credits)} · {creditPct.toFixed(1)}%</span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border)' }}>
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, creditPct)}%`, backgroundColor: 'var(--accent)' }} />
                </div>
                {c.scores_with_credits === 0 && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>No credit data yet — fills after the first pipeline promotion.</p>
                )}
            </div>
        </div>
    );
}

// ── coverage grid ──────────────────────────────────────────

// Coverage = students with an SGPA row for that semester / students in the batch.
function cellStyle(ratio: number): React.CSSProperties {
    const c = ratio >= 0.95 ? 'var(--success)' : ratio >= 0.5 ? 'var(--warning)' : 'var(--danger)';
    return { backgroundColor: `color-mix(in srgb, ${c} ${ratio >= 0.95 ? 22 : 18}%, transparent)`, color: c, border: `1px solid color-mix(in srgb, ${c} 35%, transparent)` };
}

function CoverageGrid({ c }: { c: CollegeOverview }) {
    const batches = [...c.batches].sort((a, b) => Number(b.year) - Number(a.year));
    return (
        <div className="min-w-0">
            <div className="flex items-center gap-2 mb-2">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLLEGE_COLOR[c.college] }} />
                <span className="text-sm font-bold uppercase" style={{ color: 'var(--text-primary)' }}>{c.college}</span>
            </div>
            {batches.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No batches.</p>
            ) : (
                <div className="overflow-x-auto">
                    <table className="border-separate" style={{ borderSpacing: 3 }}>
                        <thead>
                            <tr>
                                <th className="text-left text-[11px] font-semibold pr-2" style={{ color: 'var(--text-muted)' }}>Batch</th>
                                {SEMS.map(s => <th key={s} className="text-[11px] font-semibold w-14" style={{ color: 'var(--text-muted)' }}>S{s}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {batches.map(b => (
                                <tr key={b.year}>
                                    <td className="pr-2 text-xs whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                                        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{b.year}</span>
                                        <span className="ml-1.5" style={{ color: 'var(--text-muted)' }}>{fmtNum(b.students)}</span>
                                    </td>
                                    {SEMS.map(s => {
                                        const n = b.semesters[String(s)];
                                        if (n == null || n === 0) {
                                            return <td key={s} className="h-8 rounded text-center text-[11px]" style={{ border: '1px dashed var(--border)', color: 'var(--text-muted)' }}>·</td>;
                                        }
                                        const ratio = b.students > 0 ? n / b.students : 0;
                                        return (
                                            <td key={s} className="h-8 rounded text-center text-[11px] font-semibold tabular-nums px-1"
                                                style={cellStyle(ratio)}
                                                title={`${c.college.toUpperCase()} ${b.year} · S${s}: ${n.toLocaleString('en-IN')} of ${b.students.toLocaleString('en-IN')} students (${(ratio * 100).toFixed(1)}%)`}>
                                                {n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n}
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

function CoverageLegend() {
    const items: [string, number][] = [['≥ 95% of batch', 1], ['50–95%', 0.7], ['< 50%', 0.2]];
    return (
        <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {items.map(([label, r]) => (
                <span key={label} className="inline-flex items-center gap-1.5">
                    <span className="w-4 h-3 rounded-sm" style={cellStyle(r)} />{label}
                </span>
            ))}
            <span className="inline-flex items-center gap-1.5"><span className="w-4 h-3 rounded-sm" style={{ border: '1px dashed var(--border)' }} />no results</span>
        </div>
    );
}

// ── panel ──────────────────────────────────────────────────

function LoadingSkeleton() {
    return (
        <div className="space-y-5" aria-busy="true">
            <div className="card p-5 space-y-4">
                <Skeleton className="h-8 w-40" />
                <Skeleton className="h-4 w-full rounded-full" />
                <Skeleton className="h-24 w-full" />
            </div>
            <div className="grid gap-4 md:grid-cols-3">
                {[0, 1, 2].map(i => <div key={i} className="card p-5 space-y-3"><Skeleton className="h-4 w-20" /><Skeleton className="h-20 w-full" /></div>)}
            </div>
            <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>Computing overview — the first load takes a few seconds.</p>
        </div>
    );
}

export function OverviewPanel({ college, goTo }: PanelProps) {
    const [loadedAt, setLoadedAt] = useState<number | null>(null);
    const [forceRefresh, setForceRefresh] = useState(false);
    const q = useAdminQuery<Overview>(async () => {
        const d = await backend.overview(forceRefresh);
        setLoadedAt(Date.now());
        return d;
    }, [forceRefresh]);
    const now = useNow();
    const data = q.data;

    const refresh = () => {
        if (forceRefresh) q.reload(); else setForceRefresh(true);
    };

    const ago = loadedAt ? Math.max(0, Math.round((now - loadedAt) / 1000)) : null;

    return (
        <div className="space-y-5">
            <PageHeader
                title="Overview"
                description="Production database health and result coverage across colleges."
                actions={
                    <>
                        {ago !== null && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>loaded {ago < 60 ? `${ago}s` : `${Math.floor(ago / 60)}m`} ago</span>}
                        <Button size="sm" onClick={refresh} loading={q.loading && !!data}><RefreshCw size={12} /> Refresh</Button>
                    </>
                }
            />

            {data && data.storage.level !== 'ok' && (
                <Callout tone={data.storage.level === 'critical' ? 'danger' : 'warning'} icon={<AlertTriangle size={18} />}
                    title={`Atlas shared tier is ${data.storage.pct.toFixed(1)}% full`}>
                    <p>
                        At 100% <strong>all writes are blocked</strong> — this happened on 2026-12-18. Clear caches or drop unused data before promoting new results.
                    </p>
                    <div className="mt-3"><Button size="sm" variant={data.storage.level === 'critical' ? 'danger' : 'primary'} onClick={() => goTo('caches')}>Go to caches</Button></div>
                </Callout>
            )}

            {q.error && <ErrorBox error={q.error} onRetry={q.reload} />}
            {!data && q.loading && <LoadingSkeleton />}

            {data && (
                <>
                    <StorageGauge storage={data.storage} />

                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {data.colleges.map(c => <CollegeCard key={c.college} c={c} selected={c.college === college} />)}
                    </div>

                    <Panel title="Result coverage" subtitle="Students with an SGPA row per semester, as a share of the batch. Hover a cell for exact numbers."
                        actions={<CoverageLegend />}>
                        <div className="grid gap-6 xl:grid-cols-2">
                            {[...data.colleges]
                                .sort((a, b) => (a.college === college ? -1 : b.college === college ? 1 : 0))
                                .map(c => <CoverageGrid key={c.college} c={c} />)}
                        </div>
                    </Panel>
                </>
            )}
        </div>
    );
}
