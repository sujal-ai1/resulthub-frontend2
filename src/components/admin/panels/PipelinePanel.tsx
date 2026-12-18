'use client';

import { useState } from 'react';
import { CheckCheck, Eye, RefreshCw, RotateCcw, X } from 'lucide-react';
import { BatchSummary, COLLEGES, College, Job, errMsg, fmtAgo, fmtNum, isRefusal, pipeline, useAdminQuery } from '../api';
import { Badge, Button, Callout, ConfirmDialog, Empty, ErrorBox, Field, JobLog, PageHeader, Panel, Select, Spinner, Table, statusTone, useToast } from '../ui';
import type { PanelProps } from './types';
import { BUSY_HINT, Check, CollegeFilter, PipelineGate, orAll } from './pipeline-common';
import { BatchDrawer } from './pipeline-BatchDrawer';

const STATUS_OPTIONS = [
    { value: 'all', label: 'Any status' },
    { value: 'staged', label: 'Staged' },
    { value: 'approved', label: 'Approved' },
    { value: 'promoted', label: 'Promoted' },
    { value: 'rejected', label: 'Rejected' },
];
const VALID_OPTIONS = [
    { value: 'all', label: 'Valid: any' },
    { value: 'true', label: 'Valid only' },
    { value: 'false', label: 'Invalid only' },
];

type ActiveJob = { id: string; label: string };
type Dialog = null | 'approve-all' | 'restage' | 'watch';

function DiffCell({ b }: { b: BatchSummary }) {
    if (!b.diff) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
    const d = b.diff;
    return (
        <div className="text-xs leading-5 whitespace-nowrap tabular-nums">
            <span title="new students">+{fmtNum(d.new_students)} new</span>
            <span style={{ color: 'var(--text-muted)' }}> · </span>
            <span title="changed grades">{fmtNum(d.changed_grades)} grades</span>
            <span style={{ color: 'var(--text-muted)' }}> · </span>
            <span title="changed SGPAs">{fmtNum(d.changed_sgpas)} SGPAs</span>
            {d.pass_to_fail_grades > 0 && (
                <div className="font-semibold" style={{ color: 'var(--danger)' }}>{d.pass_to_fail_grades} pass → fail</div>
            )}
        </div>
    );
}

function BatchTable({ batches, onOpen }: { batches: BatchSummary[]; onOpen: (id: string) => void }) {
    return (
        <Table>
            <thead>
                <tr>
                    <th className="text-left">Batch</th>
                    <th className="text-left">College</th>
                    <th className="text-left">Sem / year</th>
                    <th className="text-right">Students</th>
                    <th className="text-left">Validation</th>
                    <th className="text-left">Diff</th>
                    <th className="text-left">Created</th>
                    <th className="text-left">Status</th>
                </tr>
            </thead>
            <tbody>
                {batches.map(b => (
                    <tr key={b.batch_id} className="cursor-pointer" tabIndex={0} onClick={() => onOpen(b.batch_id)}
                        onKeyDown={e => { if (e.key === 'Enter') onOpen(b.batch_id); }}>
                        <td className="!py-2 max-w-[280px]">
                            <div className="font-medium truncate" style={{ color: 'var(--text-primary)' }} title={b.title}>{b.title}</div>
                            <div className="mono text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{b.batch_id}</div>
                        </td>
                        <td><Badge>{b.college.toUpperCase()}</Badge></td>
                        <td className="whitespace-nowrap text-xs">S{b.semesters.join(', S')} · {b.years.join(', ')}</td>
                        <td className="text-right tabular-nums">{fmtNum(b.students)}</td>
                        <td className="!py-2">
                            <div className="flex flex-wrap gap-1 max-w-[220px]">
                                <Badge tone={b.valid ? 'success' : 'danger'}>{b.valid ? 'valid' : 'invalid'}</Badge>
                                {b.failed_checks.map(c => <Badge key={c} tone="danger">{c}</Badge>)}
                            </div>
                        </td>
                        <td className="!py-2"><DiffCell b={b} /></td>
                        <td className="text-xs whitespace-nowrap" title={b.published_at ? `published ${b.published_at}` : undefined}>
                            {fmtAgo(b.created_at)}
                            {b.published_at && <div style={{ color: 'var(--text-muted)' }}>pub. {fmtAgo(b.published_at)}</div>}
                        </td>
                        <td><Badge tone={statusTone(b.status)}>{b.status}</Badge></td>
                    </tr>
                ))}
            </tbody>
        </Table>
    );
}

function PipelineInner({ college: defaultCollege, pipeline: pipe }: PanelProps) {
    const toast = useToast();
    const [college, setCollege] = useState<string>(defaultCollege);
    const [status, setStatus] = useState('staged');
    const [valid, setValid] = useState('all');
    const [qInput, setQInput] = useState('');
    const [q, setQ] = useState('');
    const [openId, setOpenId] = useState<string | null>(null);
    const [job, setJob] = useState<ActiveJob | null>(null);
    const [jobResult, setJobResult] = useState<Job | null>(null);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [submitting, setSubmitting] = useState(false);

    // dialog-local state
    const [actionCollege, setActionCollege] = useState<College>(defaultCollege);
    const [watchCollege, setWatchCollege] = useState<string>('all');
    const [failedOnly, setFailedOnly] = useState(true);
    const [dryRun, setDryRun] = useState(false);
    const [plan, setPlan] = useState<{ batches: BatchSummary[]; failed_validation: number } | null>(null);
    const [planError, setPlanError] = useState<string | null>(null);

    const busy = !!pipe.health?.busy;
    const list = useAdminQuery(
        () => pipeline.batches({ college: orAll(college), status: orAll(status), valid: orAll(valid), q: q || undefined }),
        [college, status, valid, q],
    );

    const openApproveAll = async () => {
        const c = (college === 'all' ? defaultCollege : college) as College;
        setActionCollege(c);
        setPlan(null); setPlanError(null);
        setDialog('approve-all');
        try { setPlan(await pipeline.approveAllPlan(c)); }
        catch (e) { setPlanError(errMsg(e)); }
    };

    const launch = async (label: string, fn: () => Promise<Job>) => {
        setSubmitting(true);
        try {
            const j = await fn();
            setJob({ id: j.id, label });
            setJobResult(null);
            setDialog(null);
            if (j.status === 'queued') toast('success', `${label} queued behind the current job`);
        } catch (e) {
            toast('danger', `${label} failed: ${errMsg(e)}`);
        } finally { setSubmitting(false); }
    };

    const onJobFinish = (j: Job) => {
        setJobResult(j);
        list.reload();
        pipe.recheck();
        if (j.status === 'done') toast('success', `${job?.label ?? 'Job'} finished`);
    };

    const refusal = jobResult && isRefusal(jobResult.result) ? jobResult.result : null;
    const staged = list.data?.filter(b => b.status === 'staged').length ?? 0;

    return (
        <div className="space-y-5">
            <PageHeader
                title="Pipeline"
                description={<>Staged result batches waiting for review{list.data ? ` · ${staged} staged in view` : ''}.</>}
                actions={
                    <>
                        <Button onClick={() => setDialog('watch')} disabled={busy} title={busy ? BUSY_HINT : 'Check result sources for new PDFs'}>
                            <Eye size={14} /> Run watch…
                        </Button>
                        <Button onClick={() => { setActionCollege((college === 'all' ? defaultCollege : college) as College); setDialog('restage'); }}
                            disabled={busy} title={busy ? BUSY_HINT : 'Re-parse and re-validate staged batches'}>
                            <RotateCcw size={14} /> Restage…
                        </Button>
                        <Button variant="success" onClick={openApproveAll} disabled={busy} title={busy ? BUSY_HINT : 'Promote every staged batch of one college, in safe order'}>
                            <CheckCheck size={14} /> Approve all…
                        </Button>
                    </>
                }
            />
            {busy && (
                <p className="text-xs -mt-3" style={{ color: 'var(--warning)' }}>
                    Pipeline busy with <span className="mono">{pipe.health?.current_job}</span>. New jobs are disabled until it finishes (see Jobs &amp; runs).
                </p>
            )}

            {job && (
                <Panel
                    title={job.label}
                    actions={<Button size="sm" onClick={() => { setJob(null); setJobResult(null); }} aria-label="Dismiss job"><X size={14} /></Button>}
                >
                    <JobLog jobId={job.id} onFinish={onJobFinish} />
                    {refusal && (
                        <div className="mt-3">
                            <Callout tone="danger" title={`Stopped: refused (${refusal.reason_type}) at ${refusal.batch_id}`}>
                                <ul className="list-disc pl-4 space-y-0.5">{refusal.blocking_reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
                                <div className="mt-2"><Button size="sm" onClick={() => setOpenId(refusal.batch_id)}>Open {refusal.batch_id}</Button></div>
                            </Callout>
                        </div>
                    )}
                </Panel>
            )}

            <Panel>
                <form className="flex flex-wrap gap-2 mb-4" onSubmit={e => { e.preventDefault(); setQ(qInput.trim()); }}>
                    <CollegeFilter value={college} onChange={setCollege} />
                    <Select ariaLabel="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
                    <Select ariaLabel="Validity" value={valid} onChange={setValid} options={VALID_OPTIONS} />
                    <input className="input !w-auto flex-1 min-w-[160px]" placeholder="Search title or batch id" value={qInput} onChange={e => setQInput(e.target.value)} />
                    <Button type="submit">Search</Button>
                    <Button type="button" onClick={list.reload} aria-label="Refresh" loading={list.loading && !!list.data}><RefreshCw size={14} /></Button>
                </form>
                {list.error ? <ErrorBox error={list.error} onRetry={list.reload} />
                    : !list.data ? <Spinner label="Loading batches…" />
                        : list.data.length === 0 ? <Empty>No batches match these filters.</Empty>
                            : <BatchTable batches={list.data} onOpen={setOpenId} />}
            </Panel>

            {openId && <BatchDrawer batchId={openId} busy={busy} onClose={() => setOpenId(null)} onChanged={list.reload} />}

            {/* ── Approve all ── */}
            <ConfirmDialog
                open={dialog === 'approve-all'}
                title={`Approve all staged ${actionCollege.toUpperCase()} batches?`}
                confirmLabel="Approve all"
                tone="success"
                production
                typeToConfirm={actionCollege}
                loading={submitting}
                onConfirm={() => launch(`Approve all · ${actionCollege.toUpperCase()}`, () => pipeline.approveAll(actionCollege))}
                onClose={() => setDialog(null)}
            >
                {planError ? <ErrorBox error={new Error(planError)} />
                    : !plan ? <Spinner label="Loading plan…" />
                        : plan.batches.length === 0 ? <p>Nothing staged for {actionCollege.toUpperCase()}.</p>
                            : (
                                <>
                                    <p>Promotes these batches in this order and stops at the first refusal:</p>
                                    <ol className="list-decimal pl-5 space-y-1 max-h-48 overflow-y-auto text-xs">
                                        {plan.batches.map(b => (
                                            <li key={b.batch_id}>
                                                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{b.title}</span>{' '}
                                                <span className="mono" style={{ color: 'var(--text-muted)' }}>{b.batch_id}</span>{' '}
                                                {!b.valid && <Badge tone="danger">invalid</Badge>}
                                            </li>
                                        ))}
                                    </ol>
                                    {plan.failed_validation > 0 && (
                                        <p className="text-xs font-semibold" style={{ color: 'var(--danger)' }}>
                                            {plan.failed_validation} batch{plan.failed_validation === 1 ? '' : 'es'} failed validation; the run will stop there.
                                        </p>
                                    )}
                                </>
                            )}
            </ConfirmDialog>

            {/* ── Restage ── */}
            <ConfirmDialog
                open={dialog === 'restage'}
                title="Restage batches"
                confirmLabel="Restage"
                loading={submitting}
                onConfirm={() => launch(`Restage · ${actionCollege.toUpperCase()}`, () => pipeline.restage({ college: actionCollege, failed_only: failedOnly }))}
                onClose={() => setDialog(null)}
            >
                <p>Re-parses and re-validates staged batches in local staging. Production is not touched.</p>
                <Field label="College">
                    <Select value={actionCollege} onChange={v => setActionCollege(v as College)} options={COLLEGES.map(c => ({ value: c, label: c.toUpperCase() }))} className="!w-full" />
                </Field>
                <Check checked={failedOnly} onChange={setFailedOnly} label="Only batches that failed validation" />
            </ConfirmDialog>

            {/* ── Watch ── */}
            <ConfirmDialog
                open={dialog === 'watch'}
                title="Run watch"
                confirmLabel={dryRun ? 'Dry run' : 'Run watch'}
                loading={submitting}
                onConfirm={() => launch(`Watch${dryRun ? ' (dry run)' : ''} · ${watchCollege === 'all' ? 'all colleges' : watchCollege.toUpperCase()}`,
                    () => pipeline.watch({ college: orAll(watchCollege) as College | undefined, dry_run: dryRun }))}
                onClose={() => setDialog(null)}
            >
                <p>Checks result sources for new notices and stages anything new. Writes to local staging only.</p>
                <Field label="College"><CollegeFilter value={watchCollege} onChange={setWatchCollege} /></Field>
                <Check checked={dryRun} onChange={setDryRun} label="Dry run (report only, stage nothing)" />
            </ConfirmDialog>
        </div>
    );
}

export function PipelinePanel(props: PanelProps) {
    return (
        <PipelineGate pipeline={props.pipeline} title="Pipeline">
            <PipelineInner {...props} />
        </PipelineGate>
    );
}
