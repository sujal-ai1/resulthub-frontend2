'use client';

import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, History, RefreshCw, X } from 'lucide-react';
import { COLLEGES, College, Job, errMsg, fmtAgo, fmtTime, pipeline, useAdminQuery } from '../api';
import { Badge, Button, ConfirmDialog, Empty, ErrorBox, Field, JobLog, PageHeader, Panel, Select, Spinner, Table, statusTone, useToast } from '../ui';
import type { PanelProps } from './types';
import { BUSY_HINT, Check, CollegeFilter, KvChips, PipelineGate, compactJson, orAll } from './pipeline-common';

const SOURCE_STATUS = [
    { value: 'all', label: 'Any status' },
    { value: 'pending', label: 'Pending' },
    { value: 'ingested', label: 'Ingested' },
    { value: 'failed', label: 'Failed' },
    { value: 'ignored', label: 'Ignored' },
];

function duration(start: string | null, end: string | null): string {
    if (!start) return '—';
    const ms = (end ? new Date(end).getTime() : Date.now()) - new Date(start).getTime();
    if (Number.isNaN(ms) || ms < 0) return '—';
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
    return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

function JobsList({ currentJob, onChange }: { currentJob: string | null; onChange: () => void }) {
    const jobs = useAdminQuery(() => pipeline.jobs(20), []);
    const [openId, setOpenId] = useState<string | null>(null);
    const active = (jobs.data ?? []).some(j => j.status === 'running' || j.status === 'queued');
    const { reload } = jobs;

    // Poll while something is running or queued.
    useEffect(() => {
        if (!active) return;
        const t = setInterval(reload, 5000);
        return () => clearInterval(t);
    }, [active, reload]);

    const others = (jobs.data ?? []).filter(j => j.id !== currentJob);

    return (
        <>
            {currentJob && (
                <Panel title="Running now" subtitle="Live log of the job holding the pipeline lock.">
                    <JobLog jobId={currentJob} onFinish={() => { reload(); onChange(); }} />
                </Panel>
            )}
            <Panel
                title="Recent jobs"
                subtitle={active ? 'Refreshing every 5s while jobs are active' : undefined}
                actions={<Button size="sm" onClick={reload} aria-label="Refresh jobs" loading={jobs.loading && !!jobs.data}><RefreshCw size={12} /></Button>}
            >
                {jobs.error ? <ErrorBox error={jobs.error} onRetry={reload} />
                    : !jobs.data ? <Spinner />
                        : others.length === 0 ? <Empty>No other jobs yet.</Empty>
                            : (
                                <Table compact>
                                    <thead>
                                        <tr>
                                            <th className="w-6" />
                                            <th className="text-left">Type</th>
                                            <th className="text-left">Status</th>
                                            <th className="text-left">Params</th>
                                            <th className="text-left">Started</th>
                                            <th className="text-left">Duration</th>
                                            <th className="text-left">Error</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {others.map((j: Job) => {
                                            const open = openId === j.id;
                                            return (
                                                <Fragment key={j.id}>
                                                    <tr className="cursor-pointer" onClick={() => setOpenId(open ? null : j.id)} aria-expanded={open}>
                                                        <td>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                                                        <td className="whitespace-nowrap">
                                                            <span className="font-medium">{j.type}</span>
                                                            <span className="mono text-[11px] ml-1.5" style={{ color: 'var(--text-muted)' }}>{j.id}</span>
                                                        </td>
                                                        <td><Badge tone={statusTone(j.status)}>{j.status}</Badge></td>
                                                        <td className="mono text-[11px] max-w-[260px] truncate" title={compactJson(j.params)}>{compactJson(j.params)}</td>
                                                        <td className="whitespace-nowrap text-xs" title={j.started_at ?? undefined}>{fmtAgo(j.started_at)}</td>
                                                        <td className="whitespace-nowrap text-xs">{duration(j.started_at, j.finished_at)}</td>
                                                        <td className="text-xs max-w-[240px] truncate" title={j.error ?? undefined} style={{ color: 'var(--danger)' }}>{j.error ?? ''}</td>
                                                    </tr>
                                                    {open && (
                                                        <tr>
                                                            <td colSpan={7} className="!h-auto !py-3" style={{ backgroundColor: 'var(--background)' }}>
                                                                <JobLog jobId={j.id} compact onFinish={reload} />
                                                                {j.result != null && (
                                                                    <div className="mt-2 flex items-start gap-2 text-xs">
                                                                        <span className="section-label pt-0.5">Result</span>
                                                                        <KvChips value={j.result} />
                                                                    </div>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    )}
                                                </Fragment>
                                            );
                                        })}
                                    </tbody>
                                </Table>
                            )}
            </Panel>
        </>
    );
}

function Backfill({ defaultCollege, busy, onLaunched }: { defaultCollege: College; busy: boolean; onLaunched: () => void }) {
    const toast = useToast();
    const [college, setCollege] = useState<College>(defaultCollege === 'dtu' ? 'nsut' : defaultCollege);
    const [since, setSince] = useState('');
    const [archive, setArchive] = useState(true);
    const [confirm, setConfirm] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [jobId, setJobId] = useState<string | null>(null);

    const body = college === 'igdtuw' ? { college, since } : { college, archive };
    const invalid = college === 'dtu' || (college === 'igdtuw' && !since) || (college === 'nsut' && !archive);

    const run = async () => {
        setSubmitting(true);
        try {
            const j = await pipeline.backfill(body);
            setJobId(j.id);
            setConfirm(false);
            onLaunched();
            if (j.status === 'queued') toast('success', 'Backfill queued behind the current job');
        } catch (e) {
            toast('danger', `Backfill failed: ${errMsg(e)}`);
        } finally { setSubmitting(false); }
    };

    return (
        <Panel title="Backfill" subtitle="Re-scan older result notices into local staging.">
            <div className="flex flex-wrap items-end gap-3">
                <Field label="College">
                    <Select value={college} onChange={v => setCollege(v as College)} options={COLLEGES.map(c => ({ value: c, label: c.toUpperCase() }))} />
                </Field>
                {college === 'igdtuw' && (
                    <Field label="Since">
                        <input type="date" className="input !w-auto" value={since} max={new Date().toISOString().slice(0, 10)} onChange={e => setSince(e.target.value)} />
                    </Field>
                )}
                {college === 'nsut' && <div className="pb-2"><Check checked={archive} onChange={setArchive} label="Scan the full archive" /></div>}
                <Button variant="primary" onClick={() => setConfirm(true)} disabled={invalid || busy} title={busy ? BUSY_HINT : undefined}>
                    <History size={14} /> Start backfill…
                </Button>
            </div>
            {college === 'dtu' && (
                <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>DTU has no backfill: drop the PDFs in the DTU inbox instead.</p>
            )}
            {college === 'igdtuw' && !since && <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>Pick a start date.</p>}
            {jobId && (
                <div className="mt-4 space-y-2">
                    <div className="flex justify-end"><Button size="sm" onClick={() => setJobId(null)} aria-label="Dismiss"><X size={12} /></Button></div>
                    <JobLog jobId={jobId} />
                </div>
            )}
            <ConfirmDialog
                open={confirm}
                title={`Backfill ${college.toUpperCase()}?`}
                confirmLabel="Start backfill"
                loading={submitting}
                onConfirm={run}
                onClose={() => setConfirm(false)}
            >
                <p>Writes only to <strong>local staging</strong>. New batches appear under Pipeline for review; nothing reaches production until approved.</p>
                <p className="mono text-xs">{compactJson(body)}</p>
                {busy && <p className="text-xs" style={{ color: 'var(--warning)' }}>{BUSY_HINT}</p>}
            </ConfirmDialog>
        </Panel>
    );
}

function RunsAndSources({ defaultCollege }: { defaultCollege: College }) {
    const [college, setCollege] = useState<string>(defaultCollege);
    const [srcStatus, setSrcStatus] = useState('all');
    const runs = useAdminQuery(() => pipeline.runs({ college: orAll(college), limit: 20 }), [college]);
    const sources = useAdminQuery(() => pipeline.sources({ college: orAll(college), status: orAll(srcStatus), limit: 100 }), [college, srcStatus]);

    return (
        <>
            <div className="flex flex-wrap items-center gap-2">
                <span className="section-label">Runs &amp; sources for</span>
                <CollegeFilter value={college} onChange={setCollege} />
            </div>
            <Panel title="Runs" actions={<Button size="sm" onClick={runs.reload} aria-label="Refresh runs"><RefreshCw size={12} /></Button>}>
                {runs.error ? <ErrorBox error={runs.error} onRetry={runs.reload} />
                    : !runs.data ? <Spinner />
                        : runs.data.length === 0 ? <Empty>No runs yet.</Empty>
                            : (
                                <Table compact>
                                    <thead>
                                        <tr>
                                            <th className="text-left">Run</th>
                                            <th className="text-left">College</th>
                                            <th className="text-left">Kind</th>
                                            <th className="text-left">Started</th>
                                            <th className="text-left">Duration</th>
                                            <th className="text-left">Summary</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {runs.data.map(r => (
                                            <tr key={r.run_id}>
                                                <td className="mono text-xs">{r.run_id}</td>
                                                <td><Badge>{r.college.toUpperCase()}</Badge></td>
                                                <td>
                                                    <div className="flex items-center gap-1.5">
                                                        {r.kind}
                                                        {r.status && <Badge tone={statusTone(r.status)}>{r.status}</Badge>}
                                                    </div>
                                                </td>
                                                <td className="whitespace-nowrap text-xs" title={fmtTime(r.started_at)}>{fmtAgo(r.started_at)}</td>
                                                <td className="whitespace-nowrap text-xs">
                                                    {r.finished_at ? duration(r.started_at, r.finished_at) : <Badge tone="accent">running</Badge>}
                                                </td>
                                                <td className="!py-1.5"><KvChips value={r.summary} omit={['college', 'run_id', 'kind']} /></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </Table>
                            )}
            </Panel>
            <Panel
                title="Sources"
                subtitle="Result notices the watcher has seen"
                actions={
                    <>
                        <Select ariaLabel="Source status" value={srcStatus} onChange={setSrcStatus} options={SOURCE_STATUS} />
                        <Button size="sm" onClick={sources.reload} aria-label="Refresh sources"><RefreshCw size={12} /></Button>
                    </>
                }
            >
                {sources.error ? <ErrorBox error={sources.error} onRetry={sources.reload} />
                    : !sources.data ? <Spinner />
                        : sources.data.length === 0 ? <Empty>No sources match.</Empty>
                            : (
                                <Table compact>
                                    <thead>
                                        <tr>
                                            <th className="text-left">Title</th>
                                            <th className="text-left">Kind</th>
                                            <th className="text-right">Sem</th>
                                            <th className="text-left">Status</th>
                                            <th className="text-right">Tries</th>
                                            <th className="text-left">Last error</th>
                                            <th className="text-left">Published</th>
                                            <th className="text-left">Updated</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {sources.data.map(s => (
                                            <tr key={s.source_id}>
                                                <td className="max-w-[300px] truncate" title={s.title}>
                                                    {college === 'all' && <span className="text-[10px] font-bold mr-1.5" style={{ color: 'var(--text-muted)' }}>{s.college.toUpperCase()}</span>}
                                                    {s.title}
                                                </td>
                                                <td>{s.kind}</td>
                                                <td className="text-right">{s.semester ?? '—'}</td>
                                                <td><Badge tone={statusTone(s.status)}>{s.status}</Badge></td>
                                                <td className="text-right tabular-nums">{s.attempts}</td>
                                                <td className="text-xs max-w-[220px] truncate" title={s.last_error ?? undefined} style={{ color: 'var(--danger)' }}>{s.last_error ?? ''}</td>
                                                <td className="whitespace-nowrap text-xs">{fmtAgo(s.published_at)}</td>
                                                <td className="whitespace-nowrap text-xs">{fmtAgo(s.updated_at)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </Table>
                            )}
            </Panel>
        </>
    );
}

function JobsInner({ college, pipeline: pipe }: PanelProps) {
    const busy = !!pipe.health?.busy;
    return (
        <div className="space-y-5">
            <PageHeader title="Jobs & runs" description="Pipeline jobs run one at a time; later ones queue." />
            <JobsList currentJob={pipe.health?.current_job ?? null} onChange={pipe.recheck} />
            <Backfill defaultCollege={college} busy={busy} onLaunched={pipe.recheck} />
            <RunsAndSources defaultCollege={college} />
        </div>
    );
}

export function JobsPanel(props: PanelProps) {
    return (
        <PipelineGate pipeline={props.pipeline} title="Jobs & runs">
            <JobsInner {...props} />
        </PipelineGate>
    );
}
