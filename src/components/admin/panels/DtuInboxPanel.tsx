'use client';

import { useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, FileUp, RefreshCw, Trash2, UploadCloud } from 'lucide-react';
import { DtuTodo, errMsg, fmtAgo, fmtTime, pipeline, useAdminQuery } from '../api';
import { Badge, Button, Callout, Empty, ErrorBox, PageHeader, Panel, Spinner, Table, statusTone, useToast } from '../ui';
import type { PanelProps } from './types';
import { PipelineGate } from './pipeline-common';

const MAX_BYTES = 50 * 1024 * 1024;
const DONE_KEY = 'rh_admin_dtu_done';

type Pending = { file: File; error: string | null };

function validate(file: File): string | null {
    if (!/\.(pdf|zip)$/i.test(file.name)) return 'Only .pdf or .zip';
    if (file.size > MAX_BYTES) return `Too large (${(file.size / 1048576).toFixed(1)} MB > 50 MB)`;
    return null;
}
const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function loadDone(): Set<string> {
    try { return new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]')); } catch { return new Set(); }
}

function Dropzone({ onUploaded }: { onUploaded: (res: { saved: string[]; inbox: Awaited<ReturnType<typeof pipeline.dtuInbox>> }) => void }) {
    const toast = useToast();
    const inputRef = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const [pending, setPending] = useState<Pending[]>([]);
    const [uploading, setUploading] = useState(false);
    const [saved, setSaved] = useState<string[] | null>(null);

    const add = (files: FileList | File[]) => {
        const next = Array.from(files).map(f => ({ file: f, error: validate(f) }));
        setPending(p => {
            const names = new Set(p.map(x => x.file.name));
            return [...p, ...next.filter(n => !names.has(n.file.name))];
        });
        setSaved(null);
    };
    const valid = pending.filter(p => !p.error);

    const upload = async () => {
        if (!valid.length) return;
        setUploading(true);
        try {
            const res = await pipeline.dtuUpload(valid.map(p => p.file));
            setSaved(res.saved);
            setPending(p => p.filter(x => x.error));
            onUploaded(res);
            toast('success', `Saved ${res.saved.length} file${res.saved.length === 1 ? '' : 's'} to the inbox`);
        } catch (e) {
            toast('danger', `Upload failed: ${errMsg(e)}`);
        } finally { setUploading(false); }
    };

    return (
        <Panel title="Drop result PDFs" subtitle="PDF or ZIP, up to 50 MB each. Files land in the pipeline's DTU inbox for the next watch run.">
            <div
                role="button"
                tabIndex={0}
                onClick={() => inputRef.current?.click()}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
                onDragOver={e => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={e => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) add(e.dataTransfer.files); }}
                className="rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 py-10 px-4 text-center cursor-pointer transition-colors"
                style={{
                    borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
                    backgroundColor: dragging ? 'var(--accent-light)' : 'var(--background)',
                }}
            >
                <UploadCloud size={28} style={{ color: dragging ? 'var(--accent)' : 'var(--text-muted)' }} />
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Drag PDFs/ZIPs here, or click to choose</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Multiple files OK</p>
                <input ref={inputRef} type="file" multiple accept=".pdf,.zip,application/pdf,application/zip" className="hidden"
                    onChange={e => { if (e.target.files?.length) add(e.target.files); e.target.value = ''; }} />
            </div>

            {pending.length > 0 && (
                <div className="mt-4 space-y-2">
                    <ul className="card divide-y" style={{ borderColor: 'var(--border)' }}>
                        {pending.map(p => (
                            <li key={p.file.name} className="flex items-center gap-3 px-3 py-2 text-sm" style={{ borderColor: 'var(--border)' }}>
                                <FileUp size={14} className="shrink-0" style={{ color: p.error ? 'var(--danger)' : 'var(--text-muted)' }} />
                                <span className="mono text-xs truncate flex-1" title={p.file.name}>{p.file.name}</span>
                                <span className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>{fmtSize(p.file.size)}</span>
                                {p.error && <span className="text-xs shrink-0" style={{ color: 'var(--danger)' }}>{p.error}</span>}
                                <button aria-label={`Remove ${p.file.name}`} className="p-1 shrink-0" style={{ color: 'var(--text-muted)' }}
                                    onClick={() => setPending(x => x.filter(y => y.file.name !== p.file.name))}><Trash2 size={13} /></button>
                            </li>
                        ))}
                    </ul>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button variant="primary" onClick={upload} loading={uploading} disabled={!valid.length}>
                            Upload {valid.length} file{valid.length === 1 ? '' : 's'}
                        </Button>
                        <Button onClick={() => setPending([])} disabled={uploading}>Clear</Button>
                        {pending.length > valid.length && (
                            <span className="text-xs" style={{ color: 'var(--danger)' }}>{pending.length - valid.length} file(s) will be skipped</span>
                        )}
                    </div>
                </div>
            )}
            {saved && saved.length > 0 && (
                <div className="mt-4">
                    <Callout tone="success" icon={<CheckCircle2 size={16} />} title={`Saved to inbox`}>
                        <ul className="mono text-xs space-y-0.5">{saved.map(s => <li key={s}>{s}</li>)}</ul>
                    </Callout>
                </div>
            )}
        </Panel>
    );
}

function TodoList({ todo, onRefresh }: { todo: ReturnType<typeof useAdminQuery<DtuTodo>>; onRefresh: () => void }) {
    const toast = useToast();
    const pageRef = useRef<HTMLInputElement>(null);
    const [done, setDone] = useState<Set<string>>(loadDone);
    const [uploadingPage, setUploadingPage] = useState(false);

    const toggle = (name: string) => setDone(prev => {
        const n = new Set(prev);
        if (n.has(name)) n.delete(name); else n.add(name);
        try { localStorage.setItem(DONE_KEY, JSON.stringify([...n])); } catch { /* ignore */ }
        return n;
    });

    const uploadPage = async (file: File) => {
        setUploadingPage(true);
        try {
            const res = await pipeline.dtuResultsPage(file);
            todo.setData(res);
            toast('success', `Results page updated: ${res.items.length} PDFs to download`);
        } catch (e) {
            toast('danger', `Results page upload failed: ${errMsg(e)}`);
        } finally { setUploadingPage(false); }
    };

    const groups = new Map<string, DtuTodo['items']>();
    for (const it of todo.data?.items ?? []) {
        const g = it.group || 'Other';
        groups.set(g, [...(groups.get(g) ?? []), it]);
    }
    const doneCount = (todo.data?.items ?? []).filter(i => done.has(i.filename)).length;

    return (
        <Panel
            title="To download"
            subtitle={todo.data?.page_saved_at
                ? `From the results page saved ${fmtAgo(todo.data.page_saved_at)} (${fmtTime(todo.data.page_saved_at)})`
                : 'B.Tech result PDFs on the saved DTU results page that are not ingested yet'}
            actions={
                <>
                    <Button size="sm" onClick={onRefresh} aria-label="Refresh to-download list"><RefreshCw size={12} /></Button>
                    <Button size="sm" onClick={() => pageRef.current?.click()} loading={uploadingPage}>
                        <FileUp size={12} /> Upload saved results page (result.htm)
                    </Button>
                    <input ref={pageRef} type="file" accept=".htm,.html,text/html" className="hidden"
                        onChange={e => { const f = e.target.files?.[0]; if (f) uploadPage(f); e.target.value = ''; }} />
                </>
            }
        >
            <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>
                The pipeline never downloads from exam.dtu.ac.in. Open these links in your own browser, then drop the PDFs above.
                Ticks are only a local reminder in this browser.
            </p>
            {todo.error ? <ErrorBox error={todo.error} onRetry={todo.reload} />
                : !todo.data ? <Spinner />
                    : todo.data.items.length === 0 ? <Empty>Nothing to download. Upload a fresh results page to check again.</Empty>
                        : (
                            <div className="space-y-4">
                                <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{doneCount} / {todo.data.items.length} done</p>
                                {[...groups.entries()].map(([group, items]) => (
                                    <div key={group}>
                                        <div className="section-label mb-1.5">{group}</div>
                                        <ul className="card divide-y" style={{ borderColor: 'var(--border)' }}>
                                            {items.map(it => {
                                                const isDone = done.has(it.filename);
                                                return (
                                                    <li key={it.filename} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm" style={{ borderColor: 'var(--border)' }}>
                                                        <input type="checkbox" aria-label={`Mark ${it.filename} downloaded`} className="w-4 h-4 accent-[var(--accent)]"
                                                            checked={isDone} onChange={() => toggle(it.filename)} />
                                                        <a href={it.url} target="_blank" rel="noopener noreferrer"
                                                            className="mono text-xs inline-flex items-center gap-1 hover:underline min-w-0 truncate"
                                                            style={{ color: isDone ? 'var(--text-muted)' : 'var(--accent)', textDecoration: isDone ? 'line-through' : undefined }}>
                                                            {it.filename} <ExternalLink size={11} className="shrink-0" />
                                                        </a>
                                                        <span className="flex gap-1 ml-auto">
                                                            <Badge>{it.session}</Badge>
                                                            <Badge tone={it.kind === 'regular' ? 'neutral' : 'warning'}>{it.kind}</Badge>
                                                            <Badge tone="accent">S{it.semester} · {it.branch}</Badge>
                                                        </span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        )}
        </Panel>
    );
}

function DtuInner() {
    const inbox = useAdminQuery(() => pipeline.dtuInbox(), []);
    const todo = useAdminQuery(() => pipeline.dtuTodo(), []);

    return (
        <div className="space-y-5">
            <PageHeader title="DTU inbox" description="DTU results are dropped in by hand. Upload PDFs here and track which official files are still missing." />
            <div className="grid gap-5 xl:grid-cols-2 items-start">
                <Dropzone onUploaded={res => { inbox.setData(res.inbox); todo.reload(); }} />
                <TodoList todo={todo} onRefresh={todo.reload} />
            </div>
            <Panel
                title="Inbox"
                subtitle={inbox.data ? `${inbox.data.length} file${inbox.data.length === 1 ? '' : 's'}` : undefined}
                actions={<Button size="sm" onClick={inbox.reload} aria-label="Refresh inbox" loading={inbox.loading && !!inbox.data}><RefreshCw size={12} /></Button>}
            >
                {inbox.error ? <ErrorBox error={inbox.error} onRetry={inbox.reload} />
                    : !inbox.data ? <Spinner />
                        : inbox.data.length === 0 ? <Empty>The inbox is empty.</Empty>
                            : (
                                <Table compact>
                                    <thead>
                                        <tr>
                                            <th className="text-left">File</th>
                                            <th className="text-left">Program</th>
                                            <th className="text-right">Sem</th>
                                            <th className="text-left">Branch</th>
                                            <th className="text-left">Kind</th>
                                            <th className="text-left">Session</th>
                                            <th className="text-left">Batches</th>
                                            <th className="text-left">State</th>
                                            <th className="text-left">Note</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {inbox.data.map(f => (
                                            <tr key={f.sha + f.file}>
                                                <td><span className="mono text-xs" title={`sha ${f.sha}`}>{f.file}</span></td>
                                                <td>{f.program}</td>
                                                <td className="text-right">{f.semester ?? '—'}</td>
                                                <td>{f.branch ?? '—'}</td>
                                                <td>{f.kind}</td>
                                                <td className="whitespace-nowrap">{f.exam_session ?? '—'}</td>
                                                <td>{f.batches.length ? f.batches.join(', ') : '—'}</td>
                                                <td><Badge tone={statusTone(f.state)}>{f.state}</Badge></td>
                                                <td className="text-xs max-w-[220px] truncate" title={f.ignored_reason ?? undefined} style={{ color: 'var(--text-muted)' }}>
                                                    {f.ignored_reason ?? ''}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </Table>
                            )}
            </Panel>
        </div>
    );
}

export function DtuInboxPanel(props: PanelProps) {
    return (
        <PipelineGate pipeline={props.pipeline} title="DTU inbox">
            <DtuInner />
        </PipelineGate>
    );
}
