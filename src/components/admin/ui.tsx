'use client';

import { useEffect, useId, useRef, useState, createContext, useContext, useCallback } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle, WifiOff, RefreshCw, Copy } from 'lucide-react';
import { AdminApiError, Job, errMsg, fmtAgo, useJobTail } from './api';

// ── layout primitives ──────────────────────────────────────

export function Panel({ title, subtitle, actions, children, className = '' }: {
    title?: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
    return (
        <section className={`card ${className}`}>
            {(title || actions) && (
                <header className="flex flex-wrap items-start justify-between gap-3 px-4 sm:px-5 pt-4">
                    <div className="min-w-0">
                        {title && <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>}
                        {subtitle && <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
                    </div>
                    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
                </header>
            )}
            <div className="p-4 sm:p-5">{children}</div>
        </section>
    );
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
    return (
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
            <div>
                <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>{title}</h1>
                {description && <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>{description}</p>}
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
    );
}

type BtnVariant = 'primary' | 'ghost' | 'danger' | 'success';
export function Button({ variant = 'ghost', loading, children, className = '', size = 'md', ...rest }:
    React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; loading?: boolean; size?: 'sm' | 'md' }) {
    const styles: Record<BtnVariant, React.CSSProperties> = {
        primary: { backgroundColor: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)' },
        ghost: { backgroundColor: 'var(--surface)', color: 'var(--text-primary)', border: '1px solid var(--border)' },
        danger: { backgroundColor: 'var(--danger)', color: '#fff', border: '1px solid var(--danger)' },
        success: { backgroundColor: 'var(--success)', color: '#fff', border: '1px solid var(--success)' },
    };
    return (
        <button
            {...rest}
            disabled={rest.disabled || loading}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-opacity disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 ${size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm'} ${className}`}
            style={{ ...styles[variant], ...rest.style }}
        >
            {loading && <Loader2 size={14} className="animate-spin" />}
            {children}
        </button>
    );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
    return (
        <label className="block">
            <span className="section-label block mb-1.5">{label}</span>
            {children}
            {hint && <span className="block text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
        </label>
    );
}

export function Select({ value, onChange, options, className = '', ariaLabel }: {
    value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string; ariaLabel?: string;
}) {
    return (
        <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)} className={`input !w-auto pr-8 ${className}`}>
            {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
    );
}

// ── status / feedback ──────────────────────────────────────

type Tone = 'success' | 'warning' | 'danger' | 'accent' | 'neutral';
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
    return <span className={`badge badge-${tone} whitespace-nowrap`}>{children}</span>;
}

export const statusTone = (s: string): Tone => {
    switch (s) {
        case 'done': case 'promoted': case 'approved': case 'ok': case 'ingested': return 'success';
        case 'running': case 'staged': case 'queued': case 'pending': return 'accent';
        case 'warn': case 'partial': case 'ignored': return 'warning';
        case 'failed': case 'rejected': case 'critical': case 'error': return 'danger';
        default: return 'neutral';
    }
};

export function Spinner({ label }: { label?: string }) {
    return (
        <div className="flex items-center justify-center gap-2 py-10 text-sm" style={{ color: 'var(--text-muted)' }}>
            <Loader2 size={16} className="animate-spin" /> {label ?? 'Loading…'}
        </div>
    );
}

export function Empty({ children }: { children: React.ReactNode }) {
    return <div className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>{children}</div>;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
    const e = error as AdminApiError;
    const msg = e instanceof AdminApiError && e.notConfigured
        ? 'Admin API is not configured on the server (ADMIN_TOKEN unset).'
        : errMsg(error);
    return (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-sm"
            style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)' }}>
            <span className="flex items-center gap-2"><XCircle size={16} className="shrink-0" />{msg}</span>
            {onRetry && <Button size="sm" onClick={onRetry}><RefreshCw size={12} /> Retry</Button>}
        </div>
    );
}

export function Callout({ tone, title, children, icon }: { tone: 'warning' | 'danger' | 'accent' | 'success'; title?: React.ReactNode; children?: React.ReactNode; icon?: React.ReactNode }) {
    const fg = `var(--${tone === 'accent' ? 'accent' : tone})`;
    const bg = tone === 'accent' ? 'var(--accent-light)' : `var(--${tone}-bg)`;
    return (
        <div className="rounded-lg p-3 sm:p-4 text-sm flex gap-3" style={{ backgroundColor: bg, border: `1px solid color-mix(in srgb, ${fg} 35%, transparent)` }}>
            <span className="shrink-0 mt-0.5" style={{ color: fg }}>{icon ?? (tone === 'accent' ? <Info size={16} /> : tone === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />)}</span>
            <div className="min-w-0" style={{ color: 'var(--text-primary)' }}>
                {title && <p className="font-semibold" style={{ color: fg }}>{title}</p>}
                {children && <div className={title ? 'mt-1' : ''} style={{ color: 'var(--text-secondary)' }}>{children}</div>}
            </div>
        </div>
    );
}

/** Shown in place of pipeline panels when GET /health fails. */
export function PipelineOffline({ onRecheck, checking }: { onRecheck: () => void; checking?: boolean }) {
    return (
        <Callout tone="warning" icon={<WifiOff size={16} />} title="Pipeline offline">
            <p>
                Run <code className="mono px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--surface)' }}>python -m resultpipe serve</code> on the pipeline machine,
                then recheck. The dashboard must be opened on that same Mac. On the deployed site this needs Chrome (allow the
                &ldquo;local network access&rdquo; prompt); Safari blocks https → 127.0.0.1. The pipeline URL can be changed in Settings.
            </p>
            <div className="mt-3"><Button size="sm" onClick={onRecheck} loading={checking}><RefreshCw size={12} /> Recheck</Button></div>
        </Callout>
    );
}

// ── toasts ─────────────────────────────────────────────────

interface Toast { id: number; tone: 'success' | 'danger'; text: string }
const ToastCtx = createContext<(tone: Toast['tone'], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const push = useCallback((tone: Toast['tone'], text: string) => {
        const id = Date.now() + Math.random();
        setToasts(t => [...t, { id, tone, text }]);
        setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 5000);
    }, []);
    return (
        <ToastCtx.Provider value={push}>
            {children}
            <div className="fixed bottom-4 right-4 z-[200] flex flex-col gap-2 max-w-sm" aria-live="polite">
                {toasts.map(t => (
                    <div key={t.id} className="card shadow-lg px-4 py-3 text-sm flex items-start gap-2 animate-in fade-in slide-in-from-bottom-2"
                        style={{ borderColor: `color-mix(in srgb, var(--${t.tone}) 40%, var(--border))` }}>
                        {t.tone === 'success' ? <CheckCircle2 size={16} style={{ color: 'var(--success)' }} className="shrink-0 mt-0.5" />
                            : <XCircle size={16} style={{ color: 'var(--danger)' }} className="shrink-0 mt-0.5" />}
                        <span style={{ color: 'var(--text-primary)' }}>{t.text}</span>
                    </div>
                ))}
            </div>
        </ToastCtx.Provider>
    );
}

// ── overlays ───────────────────────────────────────────────

function useEscape(onClose: () => void, active = true) {
    useEffect(() => {
        if (!active) return;
        const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', h);
        return () => document.removeEventListener('keydown', h);
    }, [onClose, active]);
}

/**
 * Confirmation for anything that writes. `production` adds the red "writes to PRODUCTION" banner;
 * `typeToConfirm` makes the user type a word (e.g. the college) before the button enables.
 */
type ConfirmDialogProps = {
    open: boolean; title: string; children?: React.ReactNode; confirmLabel?: string; tone?: 'primary' | 'danger' | 'success';
    production?: boolean; typeToConfirm?: string; /** Extra gate, e.g. a required reason is still empty. */ confirmDisabled?: boolean;
    loading?: boolean; onConfirm: () => void; onClose: () => void;
};

// Inner part is mounted only while open, so the typed confirmation resets on every open —
// a previous confirm can never leave the next dangerous action pre-confirmed.
export function ConfirmDialog(props: ConfirmDialogProps) {
    return props.open ? <ConfirmDialogBody {...props} /> : null;
}

function ConfirmDialogBody({ title, children, confirmLabel = 'Confirm', tone = 'primary', production, typeToConfirm, confirmDisabled, loading, onConfirm, onClose }: ConfirmDialogProps) {
    const [typed, setTyped] = useState('');
    const titleId = useId();
    const close = useCallback(() => { if (!loading) onClose(); }, [loading, onClose]);
    useEscape(close, true);
    const blocked = !!confirmDisabled || (!!typeToConfirm && typed.trim().toLowerCase() !== typeToConfirm.toLowerCase());
    return (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <div className="absolute inset-0" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }} onClick={close} />
            <div className="relative card w-full max-w-md shadow-xl animate-in fade-in zoom-in-95 duration-150">
                {production && (
                    <div className="px-5 py-2.5 text-xs font-bold uppercase tracking-wider flex items-center gap-2 rounded-t-[var(--radius)]"
                        style={{ backgroundColor: 'var(--danger)', color: '#fff' }}>
                        <AlertTriangle size={14} /> Writes to PRODUCTION
                    </div>
                )}
                <div className="p-5 space-y-3">
                    <h3 id={titleId} className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
                    {children && <div className="text-sm space-y-2" style={{ color: 'var(--text-secondary)' }}>{children}</div>}
                    {typeToConfirm && (
                        <Field label={`Type "${typeToConfirm}" to confirm`}>
                            <input autoFocus className="input mono" value={typed} onChange={e => setTyped(e.target.value)} />
                        </Field>
                    )}
                    <div className="flex justify-end gap-2 pt-2">
                        <Button onClick={close} disabled={loading}>Cancel</Button>
                        <Button variant={tone} onClick={onConfirm} disabled={blocked} loading={loading}>{confirmLabel}</Button>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** Right-hand drawer (full-screen on mobile). */
export function Drawer({ open, title, subtitle, onClose, children, footer, width = 'max-w-3xl' }: {
    open: boolean; title: React.ReactNode; subtitle?: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: string;
}) {
    useEscape(onClose, open);
    if (!open) return null;
    return (
        <div className="fixed inset-0 z-[120] flex justify-end" role="dialog" aria-modal="true">
            <div className="absolute inset-0" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }} onClick={onClose} />
            <div className={`relative h-full w-full ${width} flex flex-col shadow-2xl animate-in slide-in-from-right duration-200`} style={{ backgroundColor: 'var(--background)' }}>
                <div className="flex items-start justify-between gap-3 px-5 py-4 border-b" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>
                    <div className="min-w-0">
                        <div className="font-bold truncate" style={{ color: 'var(--text-primary)' }}>{title}</div>
                        {subtitle && <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{subtitle}</div>}
                    </div>
                    <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg shrink-0" style={{ color: 'var(--text-muted)' }}><X size={18} /></button>
                </div>
                <div className="flex-1 overflow-y-auto p-5 space-y-5">{children}</div>
                {footer && <div className="border-t px-5 py-3 flex flex-wrap justify-end gap-2" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>{footer}</div>}
            </div>
        </div>
    );
}

// ── job log ────────────────────────────────────────────────

/** Live log for a pipeline job; auto-scrolls while you're at the bottom. */
export function JobLog({ jobId, onFinish, compact }: { jobId: string; onFinish?: (job: Job) => void; compact?: boolean }) {
    const { job, lines, error } = useJobTail(jobId, onFinish);
    const boxRef = useRef<HTMLPreElement>(null);
    const stickRef = useRef(true);

    useEffect(() => {
        const el = boxRef.current;
        if (el && stickRef.current) el.scrollTop = el.scrollHeight;
    }, [lines.length]);

    const status = job?.status ?? 'queued';
    const pct = job?.progress && job.progress.total > 0 ? Math.round((job.progress.done / job.progress.total) * 100) : null;
    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge tone={statusTone(status)}>
                    {(status === 'running' || status === 'queued') && <Loader2 size={10} className="animate-spin mr-1" />}
                    {status}
                </Badge>
                <span className="mono" style={{ color: 'var(--text-muted)' }}>{job?.type ?? 'job'} · {jobId}</span>
                {job?.started_at && <span style={{ color: 'var(--text-muted)' }}>started {fmtAgo(job.started_at)}</span>}
                <button className="ml-auto inline-flex items-center gap-1" style={{ color: 'var(--text-muted)' }}
                    onClick={() => navigator.clipboard.writeText(lines.join('\n'))} aria-label="Copy log"><Copy size={12} /> copy</button>
            </div>
            {pct !== null && (
                <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border)' }}>
                    <div className="h-full transition-all" style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }} />
                </div>
            )}
            <pre
                ref={boxRef}
                onScroll={e => { const el = e.currentTarget; stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
                className={`mono text-[12px] leading-relaxed rounded-lg p-3 overflow-auto whitespace-pre-wrap break-words ${compact ? 'max-h-48' : 'max-h-[50vh] min-h-32'}`}
                style={{ backgroundColor: '#0b0f14', color: '#d1d5db', border: '1px solid var(--border)' }}
            >
                {lines.length ? lines.join('\n') : (status === 'queued' ? 'Waiting for the pipeline lock…' : '…')}
            </pre>
            {status === 'failed' && job?.error && <ErrorBox error={new Error(job.error)} />}
            {error && <p className="text-xs" style={{ color: 'var(--warning)' }}>Lost contact with the pipeline ({errMsg(error)}); retrying…</p>}
        </div>
    );
}

// ── tables ─────────────────────────────────────────────────

export function Pager({ page, totalPages, total, onPage }: { page: number; totalPages: number; total?: number; onPage: (p: number) => void }) {
    if (totalPages <= 1 && !total) return null;
    return (
        <div className="flex items-center justify-between gap-2 pt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>{total != null ? `${total.toLocaleString('en-IN')} total` : ''}</span>
            <div className="flex items-center gap-2">
                <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Prev</Button>
                <span>Page {page} / {Math.max(1, totalPages)}</span>
                <Button size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next</Button>
            </div>
        </div>
    );
}

/** Horizontally scrollable table wrapper using the site's .data-table styles. */
export function Table({ children, compact }: { children: React.ReactNode; compact?: boolean }) {
    return (
        <div className="overflow-x-auto -mx-4 sm:-mx-5">
            <table className={`w-full data-table ${compact ? 'data-table-compact' : ''}`}>{children}</table>
        </div>
    );
}
