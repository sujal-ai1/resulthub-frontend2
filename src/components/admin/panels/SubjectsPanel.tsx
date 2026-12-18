'use client';

import { useState } from 'react';
import { Search, Pencil, Check, X, BookOpen } from 'lucide-react';
import type { PanelProps } from './types';
import { backend, AdminSubject, Paged, errMsg, fmtAgo, fmtNum, fmtTime, useAdminQuery } from '../api';
import { Button, Callout, ConfirmDialog, Empty, ErrorBox, PageHeader, Pager, Panel, Spinner, Table, useToast } from '../ui';
import { SourceBadge, useDebounced, usePageForFilters } from './backend-shared';

const SOURCES = [
    { value: '', label: 'All sources' },
    { value: 'printed', label: 'Printed' },
    { value: 'inferred', label: 'Inferred' },
    { value: 'catalog', label: 'Catalog' },
    { value: 'manual', label: 'Manual' },
];

const validCredits = (v: string) => {
    if (v.trim() === '') return false;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 12 && Math.round(n * 2) === n * 2;
};

export function SubjectsPanel({ college }: PanelProps) {
    const toast = useToast();
    const [search, setSearch] = useState('');
    const [source, setSource] = useState('');
    const q = useDebounced(search.trim().toUpperCase());
    const [page, setPage] = usePageForFilters(`${college}|${q}|${source}`);

    const list = useAdminQuery<Paged<AdminSubject>>(
        () => backend.subjects(college, { q: q || undefined, source: source || undefined, page }),
        [college, q, source, page],
    );

    // Inline edit state: one row at a time.
    const [editing, setEditing] = useState<{ code: string; value: string } | null>(null);
    const [confirming, setConfirming] = useState<AdminSubject | null>(null);
    const [busy, setBusy] = useState(false);

    const startEdit = (s: AdminSubject) => setEditing({ code: s.subject_code, value: s.credits == null ? '' : String(s.credits) });
    const requestSave = (s: AdminSubject) => {
        if (!editing || !validCredits(editing.value)) return;
        if (Number(editing.value) === s.credits && s.credits_source === 'manual') { setEditing(null); return; }
        setConfirming(s);
    };

    const save = async () => {
        if (!confirming || !editing) return;
        setBusy(true);
        try {
            const r = await backend.updateSubject(college, confirming.subject_code, Number(editing.value));
            toast('success', `${r.subject_code} set to ${r.credits} credits · ${fmtNum(r.scores_updated)} score rows updated`);
            if (list.data) {
                list.setData({
                    ...list.data,
                    items: list.data.items.map(x => x.subject_code === r.subject_code
                        ? { ...x, credits: r.credits, credits_source: 'manual', updated_at: new Date().toISOString() } : x),
                });
            }
            setConfirming(null);
            setEditing(null);
        } catch (e) {
            toast('danger', `Update failed: ${errMsg(e)}`);
        } finally { setBusy(false); }
    };

    const items = list.data?.items ?? [];
    const filtered = !!q || !!source;
    const newCredits = editing ? Number(editing.value) : null;

    return (
        <div className="space-y-5">
            <PageHeader title="Subjects" description={<>Credit catalog for {college.toUpperCase()} — used for SGPA/CGPA maths.</>} />

            <Panel>
                <div className="flex flex-wrap gap-2 items-end">
                    <div className="relative flex-1 min-w-[200px]">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                        <input className="input !pl-8 mono uppercase" placeholder="Subject code" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search subject code" />
                    </div>
                    <select aria-label="Credit source" className="input !w-auto" value={source} onChange={e => setSource(e.target.value)}>
                        {SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                </div>

                <div className="mt-4">
                    {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
                    {!list.error && list.loading && !list.data && <Spinner />}

                    {list.data && items.length === 0 && (
                        filtered ? <Empty>No subjects match these filters.</Empty> : (
                            <div className="py-10 flex flex-col items-center text-center gap-2">
                                <BookOpen size={28} style={{ color: 'var(--text-muted)' }} />
                                <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>The {college.toUpperCase()} credit catalog is empty</p>
                                <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
                                    The pipeline fills it when it promotes its first result batch (credits printed on the sheet, inferred from SGPA, or from a catalog).
                                    Until then, scores have no per-subject credits and nothing here can be edited.
                                </p>
                            </div>
                        )
                    )}

                    {items.length > 0 && (
                        <div style={{ opacity: list.loading ? 0.6 : 1 }}>
                            <Table compact>
                                <thead>
                                    <tr>
                                        <th className="text-left">Code</th>
                                        <th className="text-right">Credits</th>
                                        <th className="text-left">Source</th>
                                        <th className="text-left">Sems</th>
                                        <th className="text-left">Branches</th>
                                        <th className="text-right">Score rows</th>
                                        <th className="text-left">Updated</th>
                                        <th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {items.map(s => {
                                        const isEditing = editing?.code === s.subject_code;
                                        const ok = isEditing && validCredits(editing.value);
                                        return (
                                            <tr key={s.subject_code}>
                                                <td className="mono font-semibold" style={{ color: 'var(--text-primary)' }}>{s.subject_code}</td>
                                                <td className="text-right">
                                                    {isEditing ? (
                                                        <input autoFocus type="number" min={0} max={12} step={0.5} aria-label={`Credits for ${s.subject_code}`}
                                                            className="input mono !h-8 !w-20 text-right"
                                                            style={!ok ? { borderColor: 'var(--danger)' } : undefined}
                                                            value={editing.value}
                                                            onChange={e => setEditing({ code: s.subject_code, value: e.target.value })}
                                                            onKeyDown={e => { if (e.key === 'Enter') requestSave(s); if (e.key === 'Escape') setEditing(null); }} />
                                                    ) : (
                                                        <span className="tabular-nums font-semibold" style={{ color: s.credits == null ? 'var(--text-muted)' : 'var(--text-primary)' }}>{s.credits ?? '—'}</span>
                                                    )}
                                                </td>
                                                <td>{s.credits_source ? <SourceBadge source={s.credits_source} /> : <span className="text-xs" style={{ color: 'var(--text-muted)' }}>unresolved</span>}</td>
                                                <td className="text-xs">{s.semesters.join(', ') || '—'}</td>
                                                <td className="text-xs max-w-[180px] truncate" title={s.branches.join(', ')}>{s.branches.join(', ') || '—'}</td>
                                                <td className="text-right tabular-nums">{fmtNum(s.score_rows)}</td>
                                                <td className="text-xs whitespace-nowrap" title={fmtTime(s.updated_at)} style={{ color: 'var(--text-muted)' }}>{fmtAgo(s.updated_at)}</td>
                                                <td className="text-right whitespace-nowrap">
                                                    {isEditing ? (
                                                        <span className="inline-flex gap-1">
                                                            <Button size="sm" variant="primary" disabled={!ok} onClick={() => requestSave(s)} aria-label="Save credits"><Check size={12} /></Button>
                                                            <Button size="sm" onClick={() => setEditing(null)} aria-label="Cancel"><X size={12} /></Button>
                                                        </span>
                                                    ) : (
                                                        <Button size="sm" onClick={() => startEdit(s)} aria-label={`Edit credits for ${s.subject_code}`}><Pencil size={12} /></Button>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </Table>
                            {editing && !validCredits(editing.value) && (
                                <p className="text-xs mt-2" style={{ color: 'var(--danger)' }}>Credits must be between 0 and 12, in steps of 0.5.</p>
                            )}
                        </div>
                    )}
                    {list.data && <Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={setPage} />}
                </div>
            </Panel>

            <Callout tone="accent" title="Source legend">
                <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span><SourceBadge source="printed" /> on the result sheet (never overwritten)</span>
                    <span><SourceBadge source="inferred" /> solved from SGPA</span>
                    <span><SourceBadge source="catalog" /> official scheme</span>
                    <span><SourceBadge source="manual" /> set here</span>
                </span>
            </Callout>

            <ConfirmDialog open={!!confirming} production title={`Set ${confirming?.subject_code} to ${newCredits} credits?`}
                confirmLabel="Update credits" loading={busy} onConfirm={save} onClose={() => setConfirming(null)}>
                <p>
                    Changes <strong>{confirming?.credits ?? '—'}</strong> → <strong>{newCredits}</strong>, sets the source to <SourceBadge source="manual" />, and rewrites{' '}
                    <code className="mono">scores.credits</code> for up to {fmtNum(confirming?.score_rows)} score rows of this code — except rows whose credits were printed on the result sheet.
                </p>
                {confirming?.credits_source === 'printed' && (
                    <Callout tone="warning">This subject&apos;s credits came from the printed sheet. The catalog entry changes, but printed per-score credits stay as they are.</Callout>
                )}
            </ConfirmDialog>
        </div>
    );
}
