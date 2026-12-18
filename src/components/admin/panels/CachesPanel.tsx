'use client';

import { useState } from 'react';
import { Trash2, Calculator, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import type { PanelProps } from './types';
import { backend, College, COLLEGES, errMsg, fmtTime } from '../api';
import { Button, Callout, ConfirmDialog, PageHeader, Panel, useToast } from '../ui';

type Scope = 'all' | 'stats' | 'subjects' | 'wrapped' | 'battle';
const SCOPES: { id: Scope; label: string; keys: string; effect: string }[] = [
    { id: 'stats', label: 'Stats', keys: 'yearWiseStats*', effect: 'Analytics dashboard numbers. Rebuilt on next visit (slow first load) or via Recompute.' },
    { id: 'subjects', label: 'Subjects', keys: 'subjectAnalytics*, subjectAverages*', effect: 'Subject difficulty pages. Rebuilt per subject on next visit.' },
    { id: 'wrapped', label: 'Wrapped', keys: 'wrapped:*', effect: 'Semester Wrapped + AI narratives. Regenerating narratives costs LLM calls.' },
    { id: 'battle', label: 'Battle', keys: 'battle:*', effect: 'Branch/year battle comparisons.' },
    { id: 'all', label: 'Everything', keys: 'all of the above', effect: 'Every cached key for the college. Expect slow pages until caches warm up.' },
];

type Action = { kind: 'clear'; scope: Scope; colleges: College[] } | { kind: 'recompute'; colleges: College[] };
type Outcome = { college: College; status: 'running' | 'ok' | 'error'; text: string };

export function CachesPanel({ college }: PanelProps) {
    const toast = useToast();
    const [scope, setScope] = useState<Scope>('stats');
    const [pending, setPending] = useState<Action | null>(null);
    const [busy, setBusy] = useState(false);
    const [results, setResults] = useState<{ title: string; rows: Outcome[] } | null>(null);

    // Run one action per college sequentially (mutating routes are rate-limited to 10/min).
    const run = async (action: Action) => {
        setBusy(true);
        const title = action.kind === 'clear'
            ? `Clear ${SCOPES.find(s => s.id === action.scope)!.label.toLowerCase()} cache`
            : 'Recompute stats';
        const rows: Outcome[] = action.colleges.map(c => ({ college: c, status: 'running', text: 'waiting…' }));
        setResults({ title, rows: [...rows] });
        for (let i = 0; i < action.colleges.length; i++) {
            const c = action.colleges[i];
            rows[i] = { college: c, status: 'running', text: 'running…' };
            setResults({ title, rows: [...rows] });
            try {
                if (action.kind === 'clear') {
                    const r = await backend.clearCache(c, action.scope);
                    rows[i] = { college: c, status: 'ok', text: `deleted ${r.deleted} key${r.deleted === 1 ? '' : 's'}` };
                } else {
                    const r = await backend.recomputeStats(c);
                    rows[i] = { college: c, status: 'ok', text: `cached ${fmtTime(r.cachedAt)} · batches ${r.years.join(', ') || '—'}` };
                }
            } catch (e) {
                rows[i] = { college: c, status: 'error', text: errMsg(e) };
            }
            setResults({ title, rows: [...rows] });
        }
        setBusy(false);
        setPending(null);
        const failed = rows.filter(r => r.status === 'error').length;
        toast(failed ? 'danger' : 'success', failed ? `${title}: ${failed} of ${rows.length} failed` : `${title}: done for ${rows.map(r => r.college.toUpperCase()).join(', ')}`);
    };

    const scopeInfo = SCOPES.find(s => s.id === scope)!;
    const all = pending?.colleges.length === COLLEGES.length;
    const needsTyping = pending ? (pending.kind === 'clear' && pending.scope === 'all') || all : false;

    return (
        <div className="space-y-5">
            <PageHeader title="Caches & stats" description="Free cached keys in production MongoDB, or rebuild the analytics stats." />

            <div className="grid gap-5 lg:grid-cols-2">
                <Panel title={<span className="inline-flex items-center gap-2"><Trash2 size={14} /> Clear cache</span>} subtitle="Deletes cached documents; pages rebuild them on demand.">
                    <fieldset className="space-y-2">
                        <legend className="sr-only">Cache scope</legend>
                        {SCOPES.map(s => (
                            <label key={s.id} className="flex items-start gap-3 rounded-lg p-3 cursor-pointer border transition-colors"
                                style={scope === s.id
                                    ? { borderColor: s.id === 'all' ? 'var(--danger)' : 'var(--accent)', backgroundColor: s.id === 'all' ? 'var(--danger-bg)' : 'var(--accent-light)' }
                                    : { borderColor: 'var(--border)' }}>
                                <input type="radio" name="scope" className="mt-1" checked={scope === s.id} onChange={() => setScope(s.id)} />
                                <span className="min-w-0">
                                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{s.label}</span>
                                    <code className="mono text-[11px] ml-2" style={{ color: 'var(--text-muted)' }}>{s.keys}</code>
                                    <span className="block text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{s.effect}</span>
                                </span>
                            </label>
                        ))}
                    </fieldset>
                    <div className="flex flex-wrap gap-2 mt-4">
                        <Button variant={scope === 'all' ? 'danger' : 'primary'} disabled={busy}
                            onClick={() => setPending({ kind: 'clear', scope, colleges: [college] })}>
                            Clear {scopeInfo.label.toLowerCase()} · {college.toUpperCase()}
                        </Button>
                        <Button disabled={busy} onClick={() => setPending({ kind: 'clear', scope, colleges: [...COLLEGES] })}>
                            All colleges
                        </Button>
                    </div>
                </Panel>

                <div className="space-y-5">
                    <Panel title={<span className="inline-flex items-center gap-2"><Calculator size={14} /> Recompute stats</span>}
                        subtitle="Rebuilds and caches year-wise stats (what the old POST /stats/reset did).">
                        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                            Run after promoting new results so the analytics dashboard, leaderboards and percentiles reflect them. Takes a few seconds per college.
                        </p>
                        <div className="flex flex-wrap gap-2 mt-4">
                            <Button variant="primary" disabled={busy} onClick={() => setPending({ kind: 'recompute', colleges: [college] })}>
                                Recompute · {college.toUpperCase()}
                            </Button>
                            <Button disabled={busy} onClick={() => setPending({ kind: 'recompute', colleges: [...COLLEGES] })}>All colleges</Button>
                        </div>
                    </Panel>

                    {results && (
                        <Panel title={results.title} subtitle={busy ? 'Running one college at a time…' : 'Finished'}>
                            <ul className="space-y-2">
                                {results.rows.map(r => (
                                    <li key={r.college} className="flex items-start gap-2 text-sm">
                                        {r.status === 'running' ? <Loader2 size={16} className="animate-spin shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
                                            : r.status === 'ok' ? <CheckCircle2 size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--success)' }} />
                                                : <XCircle size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--danger)' }} />}
                                        <span className="font-bold uppercase w-16 shrink-0" style={{ color: 'var(--text-primary)' }}>{r.college}</span>
                                        <span className="min-w-0 break-words" style={{ color: r.status === 'error' ? 'var(--danger)' : 'var(--text-secondary)' }}>{r.text}</span>
                                    </li>
                                ))}
                            </ul>
                        </Panel>
                    )}

                    <Callout tone="warning" title="Storage tip">
                        Cached data lives in the same 512 MB Atlas tier as the results, so clearing caches frees space — at the cost of slower first page loads until they warm up.
                    </Callout>
                </div>
            </div>

            <ConfirmDialog
                // Remount per action so a previously typed confirmation never carries over.
                key={pending ? JSON.stringify(pending) : 'none'}
                open={!!pending}
                production
                tone={pending?.kind === 'clear' && pending.scope === 'all' ? 'danger' : 'primary'}
                title={pending?.kind === 'clear'
                    ? `Clear ${SCOPES.find(s => s.id === pending.scope)!.label.toLowerCase()} cache for ${all ? 'ALL colleges' : pending.colleges[0].toUpperCase()}?`
                    : `Recompute stats for ${all ? 'ALL colleges' : pending?.colleges[0].toUpperCase()}?`}
                confirmLabel={pending?.kind === 'clear' ? 'Delete keys' : 'Recompute'}
                typeToConfirm={needsTyping ? (all ? 'all' : pending!.colleges[0]) : undefined}
                loading={busy}
                onConfirm={() => pending && run(pending)}
                onClose={() => setPending(null)}
            >
                {pending?.kind === 'clear' ? (
                    <p>Deletes keys matching <code className="mono">{SCOPES.find(s => s.id === pending.scope)!.keys}</code>. {SCOPES.find(s => s.id === pending.scope)!.effect}</p>
                ) : (
                    <p>Recomputes and overwrites the cached year-wise stats used by the analytics pages and leaderboards.</p>
                )}
                {all && <p className="text-xs">Runs one college at a time (writes are limited to 10/min).</p>}
            </ConfirmDialog>
        </div>
    );
}
