'use client';

import { useState } from 'react';
import { SourceBadge, useDebounced, usePageForFilters } from './backend-shared';
import { Search, Eye, RotateCcw, Save } from 'lucide-react';
import type { PanelProps } from './types';
import {
    backend, AdminStudentDetail, AdminStudentRow, College, Paged, errMsg, fmtNum, useAdminQuery,
} from '../api';
import {
    Badge, Button, Callout, ConfirmDialog, Drawer, Empty, ErrorBox, Field, PageHeader, Pager, Panel, Spinner, Table, useToast,
} from '../ui';

const YEARS = ['', '2020', '2021', '2022', '2023', '2024', '2025', '2026'];

type EditFields = { name: string; branch_code: string; year_of_study: string };
const FIELD_LABEL: Record<keyof EditFields, string> = { name: 'Name', branch_code: 'Branch', year_of_study: 'Batch year' };

// ── detail drawer ──────────────────────────────────────────

function StudentDrawer({ college, rollNo, onClose, onChanged }: {
    college: College; rollNo: string; onClose: () => void; onChanged: (s: Partial<AdminStudentRow> & { rollNo: string }) => void;
}) {
    const toast = useToast();
    const q = useAdminQuery<AdminStudentDetail>(() => backend.student(college, rollNo), [college, rollNo]);
    const s = q.data;

    // Draft is keyed to the loaded student so a reload resets it without an effect.
    const [draft, setDraft] = useState<{ key: string; fields: EditFields } | null>(null);
    const loadedKey = s ? `${s.rollNo}|${s.name}|${s.branch_code}|${s.year_of_study}` : '';
    const fields: EditFields | null = s
        ? (draft && draft.key === loadedKey ? draft.fields : { name: s.name, branch_code: s.branch_code, year_of_study: s.year_of_study })
        : null;
    const setField = (k: keyof EditFields, v: string) => fields && setDraft({ key: loadedKey, fields: { ...fields, [k]: v } });

    const changes = s && fields
        ? (Object.keys(fields) as (keyof EditFields)[]).filter(k => fields[k].trim() !== String(s[k] ?? '').trim())
        : [];
    const invalid = fields ? (Object.keys(fields) as (keyof EditFields)[]).filter(k => !fields[k].trim()) : [];

    const [confirm, setConfirm] = useState<'save' | 'reset' | null>(null);
    const [busy, setBusy] = useState(false);

    const save = async () => {
        if (!s || !fields) return;
        setBusy(true);
        try {
            const patch: Partial<EditFields> = {};
            changes.forEach(k => { patch[k] = fields[k].trim(); });
            if (patch.branch_code) patch.branch_code = patch.branch_code.toUpperCase();
            const updated = await backend.updateStudent(college, s.rollNo, patch);
            toast('success', `Saved ${s.rollNo} (${changes.map(k => FIELD_LABEL[k].toLowerCase()).join(', ')})`);
            setConfirm(null);
            setDraft(null);
            q.setData(updated);
            onChanged({ rollNo: s.rollNo, name: updated.name, branch_code: updated.branch_code, year_of_study: updated.year_of_study });
        } catch (e) {
            toast('danger', `Save failed: ${errMsg(e)}`);
        } finally { setBusy(false); }
    };

    const resetViews = async () => {
        if (!s) return;
        setBusy(true);
        try {
            const r = await backend.resetViews(college, s.rollNo);
            toast('success', `Profile views for ${r.rollNo} reset to ${r.profile_views}`);
            setConfirm(null);
            q.setData({ ...s, profile_views: r.profile_views });
            onChanged({ rollNo: s.rollNo, profile_views: r.profile_views });
        } catch (e) {
            toast('danger', `Reset failed: ${errMsg(e)}`);
        } finally { setBusy(false); }
    };

    const sems = s ? [...s.semesters].sort((a, b) => Number(a.semester) - Number(b.semester)) : [];

    return (
        <>
            <Drawer open title={s ? s.name : rollNo} subtitle={<span className="mono">{rollNo} · {college.toUpperCase()}</span>} onClose={onClose}
                footer={s && (
                    <>
                        <Button onClick={() => setConfirm('reset')} disabled={busy}><RotateCcw size={14} /> Reset views</Button>
                        <Button variant="primary" onClick={() => setConfirm('save')} disabled={busy || changes.length === 0 || invalid.length > 0}>
                            <Save size={14} /> Save changes{changes.length ? ` (${changes.length})` : ''}
                        </Button>
                    </>
                )}>
                {q.loading && !s && <Spinner />}
                {q.error && <ErrorBox error={q.error} onRetry={q.reload} />}
                {s && fields && (
                    <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {[
                                ['CGPA', s.cgpa?.toFixed(2)],
                                ['Rank', `#${fmtNum(s.rank)}`],
                                ['Branch rank', `#${fmtNum(s.branch_rank)}`],
                                ['Percentile', s.percentile != null ? `${s.percentile.toFixed(2)}%` : '—'],
                                ['Credits', fmtNum(s.credits_completed)],
                                ['Profile views', fmtNum(s.profile_views)],
                            ].map(([k, v]) => (
                                <div key={k} className="card p-3">
                                    <div className="section-label">{k}</div>
                                    <div className="font-bold tabular-nums mt-0.5" style={{ color: 'var(--text-primary)' }}>{v}</div>
                                </div>
                            ))}
                        </div>

                        <Panel title="Edit details" subtitle="Saving also clears this student's cached Wrapped.">
                            <div className="grid sm:grid-cols-3 gap-3">
                                {(Object.keys(fields) as (keyof EditFields)[]).map(k => (
                                    <Field key={k} label={FIELD_LABEL[k]}>
                                        <input className={`input ${k !== 'name' ? 'mono' : ''}`} value={fields[k]}
                                            aria-invalid={!fields[k].trim()}
                                            style={!fields[k].trim() ? { borderColor: 'var(--danger)' } : changes.includes(k) ? { borderColor: 'var(--accent)' } : undefined}
                                            onChange={e => setField(k, e.target.value)} />
                                    </Field>
                                ))}
                            </div>
                            {invalid.length > 0 && <p className="text-xs mt-2" style={{ color: 'var(--danger)' }}>{invalid.map(k => FIELD_LABEL[k]).join(', ')} can&apos;t be empty.</p>}
                        </Panel>

                        <div className="space-y-3">
                            <h3 className="section-label">Semesters</h3>
                            {sems.length === 0 && <Empty>No semester results.</Empty>}
                            {sems.map(sem => (
                                <div key={String(sem.semester)} className="card overflow-hidden">
                                    <div className="flex items-center justify-between px-4 py-2.5 border-b" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--background)' }}>
                                        <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Semester {sem.semester}</span>
                                        <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                            {sem.credits_secured}/{sem.credits_registered} cr · <strong style={{ color: 'var(--accent)' }}>{Number(sem.sgpa).toFixed(2)}</strong>
                                        </span>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="w-full data-table data-table-compact">
                                            <thead>
                                                <tr><th className="text-left">Subject</th><th className="text-left">Grade</th><th className="text-right">Marks</th><th className="text-right">Credits</th><th className="text-left">Source</th></tr>
                                            </thead>
                                            <tbody>
                                                {sem.subjects.map(sub => (
                                                    <tr key={sub.subject_code}>
                                                        <td className="mono">{sub.subject_code}</td>
                                                        <td><Badge tone="neutral">{sub.grade}</Badge></td>
                                                        <td className="text-right tabular-nums">{sub.marks}</td>
                                                        <td className="text-right tabular-nums">{sub.credits ?? '—'}</td>
                                                        <td>{sub.credits_source ? <SourceBadge source={sub.credits_source} /> : <span className="text-xs" style={{ color: 'var(--text-muted)' }}>legacy</span>}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </Drawer>

            <ConfirmDialog open={confirm === 'save'} production title={`Update ${s?.rollNo ?? ''}?`} confirmLabel="Save to production"
                loading={busy} onConfirm={save} onClose={() => setConfirm(null)}>
                <ul className="space-y-1">
                    {s && fields && changes.map(k => (
                        <li key={k} className="text-sm">
                            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{FIELD_LABEL[k]}:</span>{' '}
                            <span className="line-through" style={{ color: 'var(--text-muted)' }}>{String(s[k] ?? '')}</span> → <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{k === 'branch_code' ? fields[k].trim().toUpperCase() : fields[k].trim()}</span>
                        </li>
                    ))}
                </ul>
                <p className="text-xs">This student&apos;s cached Wrapped will be cleared.</p>
            </ConfirmDialog>

            <ConfirmDialog open={confirm === 'reset'} production tone="danger" title={`Reset profile views for ${s?.rollNo ?? ''}?`}
                confirmLabel="Reset to 0" loading={busy} onConfirm={resetViews} onClose={() => setConfirm(null)}>
                <p>Sets profile_views from {fmtNum(s?.profile_views)} to 0. This can&apos;t be undone.</p>
            </ConfirmDialog>
        </>
    );
}

// ── panel ──────────────────────────────────────────────────

export function StudentsPanel({ college }: PanelProps) {
    const [search, setSearch] = useState('');
    const [year, setYear] = useState('');
    const [branch, setBranch] = useState('');
    const [open, setOpen] = useState<string | null>(null);
    const q = useDebounced(search.trim());
    const b = useDebounced(branch.trim().toUpperCase());

    const [effectivePage, goPage] = usePageForFilters(`${college}|${q}|${year}|${b}`);

    const list = useAdminQuery<Paged<AdminStudentRow>>(
        () => backend.students(college, { q: q || undefined, year: year || undefined, branch: b || undefined, page: effectivePage }),
        [college, q, year, b, effectivePage],
    );

    const patchRow = (r: Partial<AdminStudentRow> & { rollNo: string }) => {
        if (!list.data) return;
        list.setData({ ...list.data, items: list.data.items.map(x => (x.rollNo === r.rollNo ? { ...x, ...r } : x)) });
    };

    const items = list.data?.items ?? [];

    return (
        <div className="space-y-5">
            <PageHeader title="Students" description={<>Search and edit {college.toUpperCase()} student records in production.</>} />

            <Panel>
                <div className="flex flex-wrap gap-2 items-end">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                        <input className="input !pl-8" placeholder="Roll number or name" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search students" />
                    </div>
                    <select aria-label="Batch year" className="input !w-auto" value={year} onChange={e => setYear(e.target.value)}>
                        {YEARS.map(y => <option key={y} value={y}>{y || 'All batches'}</option>)}
                    </select>
                    <input aria-label="Branch code" className="input mono !w-28 uppercase" placeholder="Branch" value={branch} onChange={e => setBranch(e.target.value)} />
                </div>

                <div className="mt-4">
                    {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
                    {!list.error && list.loading && !list.data && <Spinner />}
                    {list.data && items.length === 0 && <Empty>No students match{q ? <> &ldquo;{q}&rdquo;</> : ''}.</Empty>}
                    {items.length > 0 && (
                        <div style={{ opacity: list.loading ? 0.6 : 1 }}>
                            <Table compact>
                                <thead>
                                    <tr>
                                        <th className="text-left">Roll no</th>
                                        <th className="text-left">Name</th>
                                        <th className="text-left">Branch</th>
                                        <th className="text-left">Batch</th>
                                        <th className="text-right">CGPA</th>
                                        <th className="text-right">Rank</th>
                                        <th className="text-right">Pctl</th>
                                        <th className="text-right"><Eye size={12} className="inline" aria-label="Profile views" /></th>
                                        <th className="text-left">Sems</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {items.map(s => (
                                        <tr key={s.rollNo} className="cursor-pointer" onClick={() => setOpen(s.rollNo)}
                                            tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') setOpen(s.rollNo); }}>
                                            <td className="mono whitespace-nowrap" style={{ color: 'var(--accent)' }}>{s.rollNo}</td>
                                            <td className="max-w-[220px] truncate" style={{ color: 'var(--text-primary)' }}>{s.name}</td>
                                            <td><Badge>{s.branch_code}</Badge></td>
                                            <td>{s.year_of_study}</td>
                                            <td className="text-right tabular-nums font-semibold">{s.cgpa?.toFixed(2)}</td>
                                            <td className="text-right tabular-nums whitespace-nowrap">#{s.rank} <span style={{ color: 'var(--text-muted)' }}>/ #{s.branch_rank}</span></td>
                                            <td className="text-right tabular-nums">{s.percentile?.toFixed(1)}</td>
                                            <td className="text-right tabular-nums">{fmtNum(s.profile_views)}</td>
                                            <td>
                                                <div className="flex gap-0.5">
                                                    {s.semesters.map(x => (
                                                        <span key={x} className="text-[10px] font-semibold w-5 h-5 rounded inline-flex items-center justify-center"
                                                            style={{ backgroundColor: 'var(--accent-light)', color: 'var(--accent)' }}>{x}</span>
                                                    ))}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </Table>
                        </div>
                    )}
                    {list.data && <Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={goPage} />}
                </div>
            </Panel>

            <Callout tone="accent" title="Heads-up">
                Edits go straight to the production database. Only identity fields (name, branch, batch year) can be changed here — grades, SGPA and CGPA come from the pipeline.
            </Callout>

            {open && <StudentDrawer key={`${college}|${open}`} college={college} rollNo={open} onClose={() => setOpen(null)} onChanged={patchRow} />}
        </div>
    );
}
