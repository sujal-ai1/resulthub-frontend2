'use client';

import { KeyRound } from 'lucide-react';
import { COLLEGES } from '../api';
import { Callout, PageHeader, PipelineOffline, Select, Spinner } from '../ui';
import type { PanelProps } from './types';

/** Renders the token / offline notice instead of `children` when the pipeline can't be used. */
export function PipelineGate({ pipeline, title, children }: { pipeline: PanelProps['pipeline']; title: string; children: React.ReactNode }) {
    if (!pipeline.hasToken) {
        return (
            <div><PageHeader title={title} /><Callout tone="warning" icon={<KeyRound size={16} />} title="No pipeline token">
                You signed in without a pipeline token. Sign out and back in with the token printed by{' '}
                <code className="mono">python -m resultpipe serve</code> to use this section.
            </Callout></div>
        );
    }
    // First health check still in flight: don't flash the offline notice.
    if (!pipeline.online && pipeline.checking && !pipeline.health) {
        return <div><PageHeader title={title} /><Spinner label="Connecting to pipeline…" /></div>;
    }
    if (!pipeline.online) {
        return <div><PageHeader title={title} /><PipelineOffline onRecheck={pipeline.recheck} checking={pipeline.checking} /></div>;
    }
    return <>{children}</>;
}

export const collegeOptions = [{ value: 'all', label: 'All colleges' }, ...COLLEGES.map(c => ({ value: c, label: c.toUpperCase() }))];

export function CollegeFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    return <Select ariaLabel="College" value={value} onChange={onChange} options={collegeOptions} />;
}

/** `all` → undefined for API query params. */
export const orAll = (v: string) => (v === 'all' ? undefined : v);

/** One-line JSON for params/summary cells. */
export function compactJson(v: unknown): string {
    if (v == null) return '—';
    try {
        const s = JSON.stringify(v);
        return s === '{}' ? '—' : s.replace(/[{}"]/g, '').replace(/,/g, ', ').replace(/:/g, ': ');
    } catch {
        return String(v);
    }
}

/** key: value chips for small result/summary objects. */
// Real run summaries embed large arrays (e.g. 500 source items) — summarise instead of stringifying.
function chipValue(v: unknown): { text: string; title?: string } {
    if (Array.isArray(v)) return { text: `${v.length} item${v.length === 1 ? '' : 's'}` };
    if (v && typeof v === 'object') {
        const json = JSON.stringify(v);
        return json.length <= 40 ? { text: json } : { text: '{…}', title: json.slice(0, 500) };
    }
    const str = String(v);
    return str.length <= 48 ? { text: str } : { text: `${str.slice(0, 45)}…`, title: str };
}

export function KvChips({ value, omit = [] }: { value: unknown; omit?: string[] }) {
    if (!value || typeof value !== 'object') return <span style={{ color: 'var(--text-muted)' }}>{value == null ? '—' : String(value)}</span>;
    const entries = Object.entries(value as Record<string, unknown>).filter(([k]) => !omit.includes(k));
    if (!entries.length) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
    return (
        <div className="flex flex-wrap gap-1">
            {entries.map(([k, v]) => (
                <span key={k} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] whitespace-nowrap"
                    style={{ backgroundColor: 'var(--background)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
                    <span style={{ color: 'var(--text-muted)' }}>{k}</span>
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }} title={chipValue(v).title}>{chipValue(v).text}</span>
                </span>
            ))}
        </div>
    );
}

export const BUSY_HINT = 'The pipeline is busy; new jobs will queue behind the current one.';

/** Checkbox styled to match the site's inputs. */
export function Check({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode; disabled?: boolean }) {
    return (
        <label className={`inline-flex items-center gap-2 text-sm select-none ${disabled ? 'opacity-50' : 'cursor-pointer'}`} style={{ color: 'var(--text-secondary)' }}>
            <input type="checkbox" className="w-4 h-4 accent-[var(--accent)]" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
            {label}
        </label>
    );
}
