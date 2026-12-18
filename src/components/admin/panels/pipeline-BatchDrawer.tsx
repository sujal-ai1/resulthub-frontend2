'use client';

import { Fragment, useState } from 'react';
import { Check as CheckIcon, ChevronDown, ChevronRight, Copy, ExternalLink, ShieldAlert, X as XIcon } from 'lucide-react';
import { ApproveRefusal, BatchDetail, Job, errMsg, fmtAgo, fmtNum, fmtTime, isRefusal, pipeline, useAdminQuery } from '../api';
import { Badge, Button, Callout, ConfirmDialog, Drawer, Empty, ErrorBox, Field, JobLog, Pager, Spinner, Table, statusTone, useToast } from '../ui';
import { BUSY_HINT, Check, compactJson } from './pipeline-common';

const ROWS_LIMIT = 50;

type Dialog = null | 'reject' | 'approve' | 'force';

function Stat({ label, value, danger }: { label: string; value: React.ReactNode; danger?: boolean }) {
    return (
        <div className="rounded-lg p-3" style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}>
            <div className="section-label">{label}</div>
            <div className="text-lg font-bold mt-1 tabular-nums" style={{ color: danger ? 'var(--danger)' : 'var(--text-primary)' }}>{value}</div>
        </div>
    );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
    return <h3 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{children}</h3>;
}

const HEADLINE_DIFF_KEYS = ['new_students', 'new_student_semesters', 'changed_grades', 'pass_to_fail_grades', 'changed_sgpas'];

function DiffStats({ diff }: { diff: BatchDetail['live_diff'] | BatchDetail['diff'] }) {
    if (!diff) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No diff available.</p>;
    const d = diff as Record<string, unknown>;
    const num = (k: string) => (typeof d[k] === 'number' ? (d[k] as number) : null);
    // The live diff carries many more counters (new_subject_rows, name_fills, …) — list them under "more".
    const extras = Object.entries(d).filter(([k, v]) => typeof v === 'number' && !HEADLINE_DIFF_KEYS.includes(k)) as [string, number][];
    return (
        <div className="space-y-2">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <Stat label="New students" value={fmtNum(num('new_students'))} />
            <Stat label="New stud-sems" value={fmtNum(num('new_student_semesters'))} />
            <Stat label="Changed grades" value={fmtNum(num('changed_grades'))} />
            <Stat label="Pass → fail" value={fmtNum(num('pass_to_fail_grades'))} danger={(num('pass_to_fail_grades') ?? 0) > 0} />
            <Stat label="Changed SGPAs" value={fmtNum(num('changed_sgpas'))} />
        </div>
        {extras.length > 0 && (
            <details className="text-xs">
                <summary className="cursor-pointer select-none" style={{ color: 'var(--text-muted)' }}>{extras.length} more counters</summary>
                <div className="flex flex-wrap gap-1.5 mt-2">
                    {extras.map(([k, v]) => (
                        <span key={k} className="px-2 py-0.5 rounded border mono" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
                            {k.replace(/_/g, ' ')}: <strong style={{ color: 'var(--text-primary)' }}>{fmtNum(v)}</strong>
                        </span>
                    ))}
                </div>
            </details>
        )}
        </div>
    );
}

// Real rows always carry a diff object ({status, changed_grades: [], sgpa_prev, …}); only flag rows that actually change.
type RowDiff = {
    status?: string;
    changed_grades?: { subject_code: string; old: string; new: string }[];
    new_subjects?: number;
    sgpa_prev?: number | null;
    credits_prev?: { credits_registered?: number | null; credits_secured?: number | null } | null;
};
function describeRowDiff(raw: unknown, sgpa: number): { changed: boolean; isNew: boolean; parts: string[] } {
    if (!raw || typeof raw !== 'object') return { changed: false, isNew: false, parts: [] };
    const d = raw as RowDiff;
    const parts: string[] = [];
    const isNew = d.status === 'new';
    for (const g of d.changed_grades ?? []) parts.push(`${g.subject_code}: ${g.old} → ${g.new}`);
    if (d.new_subjects) parts.push(`+${d.new_subjects} new subject${d.new_subjects === 1 ? '' : 's'}`);
    if (typeof d.sgpa_prev === 'number' && Math.abs(d.sgpa_prev - sgpa) >= 0.005) parts.push(`SGPA ${d.sgpa_prev.toFixed(2)} → ${sgpa.toFixed(2)}`);
    // Unknown diff shapes (older pipeline) still count as changed if they have any content.
    const known = 'status' in d || 'changed_grades' in d || 'sgpa_prev' in d;
    return { changed: isNew || parts.length > 0 || (!known && Object.keys(d).length > 0), isNew, parts };
}
const cr = (v: number | null | undefined) => (v == null ? '—' : String(v));

function RowsTable({ batchId }: { batchId: string }) {
    const [offset, setOffset] = useState(0);
    const [input, setInput] = useState('');
    const [q, setQ] = useState('');
    const [open, setOpen] = useState<Set<string>>(new Set());
    const rows = useAdminQuery(() => pipeline.batchRows(batchId, { limit: ROWS_LIMIT, offset, q }), [batchId, offset, q]);
    const total = rows.data?.total ?? 0;
    const page = Math.floor(offset / ROWS_LIMIT) + 1;
    const totalPages = Math.max(1, Math.ceil(total / ROWS_LIMIT));

    const toggle = (key: string) => setOpen(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

    return (
        <div>
            <form className="flex gap-2 mb-3" onSubmit={e => { e.preventDefault(); setOffset(0); setQ(input.trim()); }}>
                <input className="input" placeholder="Search roll or name" value={input} onChange={e => setInput(e.target.value)} />
                <Button type="submit">Search</Button>
            </form>
            {rows.error ? <ErrorBox error={rows.error} onRetry={rows.reload} />
                : !rows.data ? <Spinner />
                    : rows.data.rows.length === 0 ? <Empty>No rows{q ? ` matching “${q}”` : ''}.</Empty>
                        : (
                            <div className="card overflow-hidden" style={{ opacity: rows.loading ? 0.6 : 1 }}>
                                <div className="px-4 sm:px-5">
                                    <Table compact>
                                        <thead>
                                            <tr>
                                                <th className="text-left w-6" />
                                                <th className="text-left">Roll</th>
                                                <th className="text-left">Name</th>
                                                <th className="text-left">Br</th>
                                                <th className="text-left">Year</th>
                                                <th className="text-right">Sem</th>
                                                <th className="text-right">SGPA</th>
                                                <th className="text-right">Credits</th>
                                                <th className="text-left">Flags</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {rows.data.rows.map(r => {
                                                const key = `${r.roll_no}-${r.semester}`;
                                                const isOpen = open.has(key);
                                                const rd = describeRowDiff(r.diff, r.sgpa);
                                                const changed = rd.changed;
                                                const tint = changed ? { backgroundColor: 'color-mix(in srgb, var(--warning) 9%, transparent)' } : undefined;
                                                return (
                                                    <Fragment key={key}>
                                                        <tr className="cursor-pointer" onClick={() => toggle(key)} aria-expanded={isOpen}>
                                                            <td style={tint}>{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                                                            <td style={tint}><span className="mono">{r.roll_no}</span></td>
                                                            <td style={tint} className="max-w-[180px] truncate">{r.name}</td>
                                                            <td style={tint}>{r.branch_code}</td>
                                                            <td style={tint}>{r.year_of_study}</td>
                                                            <td style={tint} className="text-right">{r.semester}</td>
                                                            <td style={tint} className="text-right font-semibold tabular-nums">{r.sgpa?.toFixed?.(2) ?? r.sgpa}</td>
                                                            <td style={tint} className="text-right tabular-nums" title="secured / registered">
                                                                <span style={{ color: r.credits_secured != null && r.credits_registered != null && r.credits_secured < r.credits_registered ? 'var(--warning)' : undefined }}>{cr(r.credits_secured)}</span>/{cr(r.credits_registered)}
                                                            </td>
                                                            <td style={tint}>
                                                                <div className="flex gap-1">
                                                                    {rd.isNew ? <Badge tone="accent">new</Badge> : changed && <Badge tone="warning">changed</Badge>}
                                                                    {r.is_lateral && <Badge tone="accent">lateral</Badge>}
                                                                    {r.partial && <Badge tone="warning">partial</Badge>}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                        {isOpen && (
                                                            <tr>
                                                                <td colSpan={9} className="!h-auto !py-3" style={{ backgroundColor: 'var(--background)' }}>
                                                                    {rd.parts.length > 0 ? (
                                                                        <div className="flex flex-wrap gap-1.5 mb-2">
                                                                            {rd.parts.map(t => <span key={t} className="text-xs mono px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}>{t}</span>)}
                                                                        </div>
                                                                    ) : changed && !rd.isNew && (
                                                                        <p className="text-xs mb-2 mono" style={{ color: 'var(--warning)' }}>diff: {compactJson(r.diff)}</p>
                                                                    )}
                                                                    <div className="grid grid-cols-[auto_auto_auto_auto_1fr] gap-x-4 gap-y-1 text-xs">
                                                                        <span className="section-label">Code</span><span className="section-label">Grade</span>
                                                                        <span className="section-label">Marks</span><span className="section-label">Credits</span><span className="section-label">Source</span>
                                                                        {r.subjects.map(s => (
                                                                            <Fragment key={s.subject_code}>
                                                                                <span className="mono">{s.subject_code}</span>
                                                                                <span className="font-semibold">{s.grade}</span>
                                                                                <span>{s.marks}</span>
                                                                                <span style={{ color: s.credits == null ? 'var(--danger)' : undefined }}>{s.credits ?? 'missing'}</span>
                                                                                <span style={{ color: 'var(--text-muted)' }}>{s.credits_source ?? '—'}</span>
                                                                            </Fragment>
                                                                        ))}
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        )}
                                                    </Fragment>
                                                );
                                            })}
                                        </tbody>
                                    </Table>
                                </div>
                            </div>
                        )}
            {rows.data && <Pager page={page} totalPages={totalPages} total={total} onPage={p => setOffset((p - 1) * ROWS_LIMIT)} />}
        </div>
    );
}

export function BatchDrawer({ batchId, busy, onClose, onChanged }: {
    batchId: string; busy: boolean; onClose: () => void; onChanged: () => void;
}) {
    const toast = useToast();
    const detail = useAdminQuery(() => pipeline.batch(batchId), [batchId]);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [reason, setReason] = useState('');
    const [reasonError, setReasonError] = useState<string | null>(null);
    const [allowRegression, setAllowRegression] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [jobId, setJobId] = useState<string | null>(null);
    const [refusal, setRefusal] = useState<ApproveRefusal | null>(null);

    const d = detail.data;
    const blocking = d?.live_diff?.blocking_reasons ?? [];
    const passToFail = (d?.live_diff?.pass_to_fail_grades as number | undefined) ?? d?.diff?.pass_to_fail_grades ?? 0;
    const needsForce = !!d && (!d.valid || blocking.length > 0);
    const staged = d?.status === 'staged';
    const jobRunning = !!jobId && !refusal;

    const closeDialog = () => { setDialog(null); setReasonError(null); };

    const approve = async (force: boolean) => {
        setSubmitting(true);
        try {
            const job = await pipeline.approve(batchId, force ? { force: true, allow_regression: allowRegression } : {});
            setRefusal(null);
            setJobId(job.id);
            closeDialog();
        } catch (e) {
            toast('danger', `Approve failed: ${errMsg(e)}`);
        } finally { setSubmitting(false); }
    };

    const reject = async () => {
        if (!reason.trim()) { setReasonError('A reason is required.'); return; }
        setSubmitting(true);
        try {
            await pipeline.reject(batchId, reason.trim());
            toast('success', `Rejected ${batchId}`);
            closeDialog();
            setReason('');
            detail.reload();
            onChanged();
        } catch (e) {
            toast('danger', `Reject failed: ${errMsg(e)}`);
        } finally { setSubmitting(false); }
    };

    const onJobFinish = (job: Job) => {
        if (isRefusal(job.result)) {
            setRefusal(job.result);
            return;
        }
        if (job.status === 'done') {
            toast('success', `Approved ${batchId}`);
            detail.reload();
            onChanged();
        }
    };

    const footer = d && staged ? (
        <>
            {needsForce && (
                <span className="mr-auto text-xs self-center max-w-xs" style={{ color: 'var(--text-muted)' }}>
                    {!d.valid ? 'Validation failed' : 'Blocked by the live diff'}: a plain approve would be refused. Review the reasons above, then force if you are sure.
                </span>
            )}
            <Button variant="ghost" onClick={() => setDialog('reject')} disabled={jobRunning}>Reject…</Button>
            {(needsForce || refusal) && (
                <Button variant="danger" onClick={() => setDialog('force')} disabled={jobRunning} title={busy ? BUSY_HINT : undefined}>
                    <ShieldAlert size={14} /> Approve (force)…
                </Button>
            )}
            <Button variant="success" onClick={() => setDialog('approve')} disabled={needsForce || jobRunning}
                title={needsForce ? 'Fix validation / blocking reasons or use Approve (force)' : busy ? BUSY_HINT : undefined}>
                Approve…
            </Button>
        </>
    ) : undefined;

    return (
        <>
        <Drawer
            open
            onClose={() => { if (!dialog) onClose(); }}
            title={d?.title ?? batchId}
            subtitle={<span className="mono">{batchId}</span>}
            footer={footer}
        >
            {detail.error ? <ErrorBox error={detail.error} onRetry={detail.reload} />
                : !d ? <Spinner />
                    : (
                        <>
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge tone={statusTone(d.status)}>{d.status}</Badge>
                                <Badge tone={d.valid ? 'success' : 'danger'}>{d.valid ? 'valid' : 'invalid'}</Badge>
                                <Badge>{d.college.toUpperCase()}</Badge>
                                <Badge>{d.kind}</Badge>
                                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                    Sem {d.semesters.join(', ')} · batch {d.years.join(', ')} · created {fmtAgo(d.created_at)}
                                    {d.promoted_at && ` · promoted ${fmtAgo(d.promoted_at)}`}
                                </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                <Stat label="Students" value={fmtNum(d.students)} />
                                <Stat label="Checks failed" value={d.validation.checks.filter(c => !c.ok).length} danger={!d.validation.ok} />
                                <Stat label="Unresolved credits" value={d.credits.unresolved.length} danger={d.credits.unresolved.length > 0} />
                                <Stat label="Published" value={<span className="text-sm">{fmtTime(d.published_at)}</span>} />
                            </div>

                            {jobId && (
                                <div className="card p-4 space-y-3">
                                    <SectionTitle>Approve job</SectionTitle>
                                    <JobLog jobId={jobId} onFinish={onJobFinish} compact />
                                    {refusal && (
                                        <Callout tone="danger" title={`Refused (${refusal.reason_type})`}>
                                            <ul className="list-disc pl-4 space-y-0.5">{refusal.blocking_reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
                                            <p className="mt-2">Use <strong>Approve (force)</strong> below if you have reviewed these.</p>
                                        </Callout>
                                    )}
                                </div>
                            )}

                            {blocking.length > 0 && (
                                <Callout tone="danger" title="Blocking reasons">
                                    <ul className="list-disc pl-4 space-y-0.5">{blocking.map((r, i) => <li key={i}>{r}</li>)}</ul>
                                </Callout>
                            )}
                            {d.warnings.length > 0 && (
                                <Callout tone="warning" title="Warnings">
                                    <ul className="list-disc pl-4 space-y-0.5">{d.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                                </Callout>
                            )}

                            <div>
                                <SectionTitle>Validation</SectionTitle>
                                <ul className="card divide-y" style={{ borderColor: 'var(--border)' }}>
                                    {d.validation.checks.map(c => (
                                        <li key={c.name} className="flex items-start gap-3 px-4 py-2.5 text-sm" style={{ borderColor: 'var(--border)' }}>
                                            <span className="mt-0.5 shrink-0" style={{ color: c.ok ? 'var(--success)' : c.severity === 'warn' ? 'var(--warning)' : 'var(--danger)' }}>
                                                {c.ok ? <CheckIcon size={16} /> : <XIcon size={16} />}
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="mono font-semibold" style={{ color: 'var(--text-primary)' }}>{c.name}</span>
                                                    {!c.ok && <Badge tone={c.severity === 'warn' ? 'warning' : 'danger'}>{c.severity}</Badge>}
                                                </div>
                                                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{c.detail}</p>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            <div>
                                <SectionTitle>{d.live_diff ? 'Live diff vs production' : 'Diff (stored at staging time)'}</SectionTitle>
                                {!d.live_diff && d.live_diff_error && (
                                    <p className="text-xs mb-2" style={{ color: 'var(--warning)' }}>Live diff unavailable: {d.live_diff_error}</p>
                                )}
                                <DiffStats diff={d.live_diff ?? d.diff} />
                            </div>

                            {d.credits.unresolved.length > 0 && (
                                <div>
                                    <SectionTitle>Unresolved credits</SectionTitle>
                                    <div className="flex flex-wrap gap-1.5">
                                        {d.credits.unresolved.map((u, i) => (
                                            <Badge key={i} tone="danger">{typeof u === 'string' ? u : compactJson(u)}</Badge>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div>
                                <SectionTitle>Source</SectionTitle>
                                <div className="card p-4 space-y-2 text-sm">
                                    {d.source ? (
                                        <div className="flex flex-wrap items-center gap-2">
                                            <a href={d.source.url} target="_blank" rel="noopener noreferrer" className="font-medium inline-flex items-center gap-1 hover:underline" style={{ color: 'var(--accent)' }}>
                                                {d.source.title} <ExternalLink size={12} />
                                            </a>
                                            <Badge>{d.source.kind}</Badge>
                                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>published {fmtTime(d.source.published_at)}</span>
                                        </div>
                                    ) : <p style={{ color: 'var(--text-muted)' }}>No source recorded.</p>}
                                    {d.file_path && (
                                        <div className="flex items-center gap-2 min-w-0">
                                            <code className="mono text-xs truncate" style={{ color: 'var(--text-secondary)' }} title={d.file_path}>{d.file_path}</code>
                                            <button aria-label="Copy file path" className="shrink-0 p-1 rounded" style={{ color: 'var(--text-muted)' }}
                                                onClick={() => { navigator.clipboard.writeText(d.file_path!); toast('success', 'Path copied'); }}>
                                                <Copy size={12} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div>
                                <SectionTitle>Rows</SectionTitle>
                                <RowsTable batchId={batchId} />
                            </div>
                        </>
                    )}
        </Drawer>

            {/* ── dialogs (outside the drawer so its transform can't trap position:fixed) ── */}
            <ConfirmDialog
                open={dialog === 'reject'}
                title={`Reject ${batchId}?`}
                confirmLabel="Reject batch"
                tone="danger"
                confirmDisabled={!reason.trim()}
                loading={submitting}
                onConfirm={reject}
                onClose={closeDialog}
            >
                <p>This only marks the batch as rejected in <strong>local staging</strong>; production is not touched. You can restage it later.</p>
                <Field label="Reason (required)">
                    <textarea className="input !h-20 py-2 resize-y" value={reason} onChange={e => { setReason(e.target.value); setReasonError(null); }} placeholder="e.g. PDF is a partial upload; wait for the full list" />
                </Field>
                {reasonError && <p className="text-xs" style={{ color: 'var(--danger)' }}>{reasonError}</p>}
            </ConfirmDialog>

            <ConfirmDialog
                open={dialog === 'approve'}
                title={`Approve ${batchId}?`}
                confirmLabel="Approve & promote"
                tone="success"
                production
                loading={submitting}
                onConfirm={() => approve(false)}
                onClose={closeDialog}
            >
                {d && (
                    <p>
                        Promotes <strong>{fmtNum(d.students)}</strong> student rows ({d.college.toUpperCase()}, sem {d.semesters.join(', ')}) into the production database:{' '}
                        {fmtNum(d.live_diff?.new_students as number | undefined ?? d.diff?.new_students)} new students,{' '}
                        {fmtNum(d.live_diff?.changed_grades as number | undefined ?? d.diff?.changed_grades)} changed grades.
                    </p>
                )}
                {busy && <p className="text-xs" style={{ color: 'var(--warning)' }}>{BUSY_HINT}</p>}
            </ConfirmDialog>

            <ConfirmDialog
                open={dialog === 'force'}
                title={`Force-approve ${batchId}?`}
                confirmLabel="Force approve"
                tone="danger"
                production
                typeToConfirm={batchId}
                loading={submitting}
                onConfirm={() => approve(true)}
                onClose={closeDialog}
            >
                <p>Skips the safety checks below and writes this batch to production anyway.</p>
                {[...(refusal?.blocking_reasons ?? []), ...blocking, ...(d?.failed_checks ?? []).map(c => `failed check: ${c}`)]
                    .filter((v, i, a) => a.indexOf(v) === i)
                    .map((r, i) => <p key={i} className="text-xs" style={{ color: 'var(--danger)' }}>• {r}</p>)}
                {passToFail > 0 && (
                    <div className="pt-1">
                        <Check checked={allowRegression} onChange={setAllowRegression}
                            label={<span>Allow regression: <strong style={{ color: 'var(--danger)' }}>{passToFail}</strong> grades go from pass to fail</span>} />
                    </div>
                )}
            </ConfirmDialog>
        </>
    );
}
