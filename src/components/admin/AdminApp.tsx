'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
    LayoutDashboard, GitPullRequestArrow, Inbox, Activity, Users, BookOpen, DatabaseZap, Settings,
    LogOut, KeyRound, Loader2, ShieldCheck,
} from 'lucide-react';
import {
    AdminApiError, COLLEGES, College, DEFAULT_PIPELINE_BASE, backend, errMsg, onUnauthorized, pipeline,
    store, usePipelineHealth,
} from './api';
import { Button, Callout, ErrorBox, Field, PageHeader, Panel, ToastProvider, useToast } from './ui';
import type { PanelProps, TabId } from './panels/types';
import { OverviewPanel } from './panels/OverviewPanel';
import { PipelinePanel } from './panels/PipelinePanel';
import { DtuInboxPanel } from './panels/DtuInboxPanel';
import { JobsPanel } from './panels/JobsPanel';
import { StudentsPanel } from './panels/StudentsPanel';
import { SubjectsPanel } from './panels/SubjectsPanel';
import { CachesPanel } from './panels/CachesPanel';
import { ThemeToggle } from '../ThemeToggle';

const TABS: { id: TabId; label: string; icon: React.ElementType; pipeline?: boolean }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'pipeline', label: 'Pipeline', icon: GitPullRequestArrow, pipeline: true },
    { id: 'dtu', label: 'DTU inbox', icon: Inbox, pipeline: true },
    { id: 'jobs', label: 'Jobs & runs', icon: Activity, pipeline: true },
    { id: 'students', label: 'Students', icon: Users },
    { id: 'subjects', label: 'Subjects', icon: BookOpen },
    { id: 'caches', label: 'Caches & stats', icon: DatabaseZap },
    { id: 'settings', label: 'Settings', icon: Settings },
];
const isTab = (s: string): s is TabId => TABS.some(t => t.id === s);

const COLLEGE_COLOR: Record<College, string> = { nsut: '#0EA5E9', dtu: '#6366F1', igdtuw: '#10B981' };
const K_COLLEGE = 'rh_admin_college';

// Hash-based tab state (#pipeline) so reloads and back/forward keep your place.
function subscribeHash(cb: () => void) {
    window.addEventListener('hashchange', cb);
    return () => window.removeEventListener('hashchange', cb);
}
function useHashTab(): [TabId, (t: TabId) => void] {
    const hash = useSyncExternalStore(subscribeHash, () => window.location.hash.slice(1), () => '');
    const tab = isTab(hash) ? hash : 'overview';
    const set = useCallback((t: TabId) => { window.location.hash = t; }, []);
    return [tab, set];
}

// ── login ──────────────────────────────────────────────────

function Login({ onDone, reason }: { onDone: (hasPipelineToken: boolean) => void; reason: string | null }) {
    const [backendToken, setBackendToken] = useState('');
    const [pipelineToken, setPipelineToken] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true); setError(null); setNote(null);
        try {
            await backend.session(backendToken.trim());
        } catch (err) {
            const ae = err as AdminApiError;
            setError(ae.unauthorized ? 'Backend admin token rejected.'
                : ae.notConfigured ? 'Admin API is not configured on the server (ADMIN_TOKEN unset).'
                    : `Backend: ${errMsg(err)}`);
            setBusy(false);
            return;
        }
        // Pipeline token: verify when the pipeline is up; accept unverified when it's offline.
        if (pipelineToken.trim()) {
            try {
                await pipeline.checkToken(pipelineToken.trim());
            } catch (err) {
                const ae = err as AdminApiError;
                if (ae.unauthorized) { setError('Pipeline token rejected.'); setBusy(false); return; }
                if (!ae.unreachable) { setError(`Pipeline: ${errMsg(err)}`); setBusy(false); return; }
                setNote('Pipeline is offline, so its token was saved without checking.');
            }
        }
        store.setTokens(backendToken, pipelineToken);
        setBusy(false);
        onDone(!!pipelineToken.trim());
    };

    return (
        <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: 'var(--background)' }}>
            <form onSubmit={submit} className="card w-full max-w-sm p-6 space-y-5 shadow-sm">
                <div>
                    <div className="text-lg leading-none" style={{ fontFamily: 'var(--font-bungee), Bungee, sans-serif', color: 'var(--text-primary)' }}>
                        RESULTHUB<span style={{ color: 'var(--accent)' }}>ADMIN</span>
                    </div>
                    <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>Tokens stay in this tab only (sessionStorage).</p>
                </div>
                {reason && <Callout tone="warning">{reason}</Callout>}
                <Field label="Backend admin token">
                    <input className="input mono" type="password" autoComplete="off" autoFocus required value={backendToken} onChange={e => setBackendToken(e.target.value)} />
                </Field>
                <Field label="Pipeline token" hint={<>Optional. Printed by <code className="mono">python -m resultpipe serve</code>.</>}>
                    <input className="input mono" type="password" autoComplete="off" value={pipelineToken} onChange={e => setPipelineToken(e.target.value)} />
                </Field>
                {error && <ErrorBox error={new Error(error)} />}
                {note && <p className="text-xs" style={{ color: 'var(--warning)' }}>{note}</p>}
                <Button type="submit" variant="primary" className="w-full" loading={busy}><KeyRound size={14} /> Sign in</Button>
            </form>
        </div>
    );
}

// ── settings tab (owned by the shell) ──────────────────────

function SettingsPanel({ pipelineState, onLogout }: { pipelineState: PanelProps['pipeline']; onLogout: () => void }) {
    const toast = useToast();
    const [base, setBase] = useState(() => store.pipelineBase());
    const [testing, setTesting] = useState(false);
    const [result, setResult] = useState<string | null>(null);

    const test = async () => {
        setTesting(true); setResult(null);
        try {
            const h = await pipeline.health(base.replace(/\/+$/, ''));
            setResult(`Reachable · v${h.version} · staging ${h.staging_uri}${h.busy ? ` · busy (${h.current_job})` : ''}`);
        } catch (e) {
            setResult(`Not reachable: ${errMsg(e)}`);
        } finally { setTesting(false); }
    };

    return (
        <div className="space-y-5 max-w-2xl">
            <PageHeader title="Settings" />
            <Panel title="Pipeline API" subtitle="Where the dashboard looks for python -m resultpipe serve.">
                <div className="space-y-3">
                    <Field label="Base URL" hint={`Default ${DEFAULT_PIPELINE_BASE}`}>
                        <input className="input mono" value={base} onChange={e => setBase(e.target.value)} />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                        <Button variant="primary" onClick={() => { store.setPipelineBase(base); pipelineState.recheck(); toast('success', 'Pipeline URL saved'); }}>Save</Button>
                        <Button onClick={test} loading={testing}>Test connection</Button>
                        <Button onClick={() => setBase(DEFAULT_PIPELINE_BASE)}>Reset to default</Button>
                    </div>
                    {result && <p className="text-xs mono" style={{ color: result.startsWith('Reachable') ? 'var(--success)' : 'var(--danger)' }}>{result}</p>}
                </div>
            </Panel>
            <Panel title="Session">
                <div className="flex flex-wrap items-center justify-between gap-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
                    <span>Pipeline token: {pipelineState.hasToken ? 'set' : 'not set'}. Signing out clears both tokens from this tab.</span>
                    <Button variant="danger" onClick={onLogout}><LogOut size={14} /> Sign out</Button>
                </div>
            </Panel>
        </div>
    );
}

// ── shell ──────────────────────────────────────────────────

function Dashboard({ onLogout, hasPipelineToken }: { onLogout: () => void; hasPipelineToken: boolean }) {
    const [tab, setTab] = useHashTab();
    const [college, setCollegeState] = useState<College>(() => {
        try { const c = localStorage.getItem(K_COLLEGE) as College | null; return c && COLLEGES.includes(c) ? c : 'nsut'; } catch { return 'nsut'; }
    });
    const setCollege = (c: College) => { setCollegeState(c); try { localStorage.setItem(K_COLLEGE, c); } catch { /* ignore */ } };
    const health = usePipelineHealth();

    const pipelineState: PanelProps['pipeline'] = {
        online: health.online, checking: health.checking, health: health.health, recheck: health.recheck, hasToken: hasPipelineToken,
    };
    const props: PanelProps = { college, pipeline: pipelineState, goTo: setTab };

    return (
        <div className="min-h-screen lg:flex" style={{ backgroundColor: 'var(--background)' }}>
            {/* Sidebar (desktop) / tab strip (mobile) */}
            <aside className="lg:w-56 lg:shrink-0 lg:h-screen lg:sticky lg:top-0 border-b lg:border-b-0 lg:border-r flex lg:flex-col"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>
                <div className="hidden lg:flex items-center gap-2 px-5 h-14 border-b" style={{ borderColor: 'var(--border)' }}>
                    <ShieldCheck size={16} style={{ color: 'var(--accent)' }} />
                    <span className="text-sm leading-none" style={{ fontFamily: 'var(--font-bungee), Bungee, sans-serif', color: 'var(--text-primary)' }}>
                        RH<span style={{ color: 'var(--accent)' }}>ADMIN</span>
                    </span>
                </div>
                <nav aria-label="Admin sections" className="flex lg:flex-col gap-0.5 p-2 overflow-x-auto lg:overflow-visible flex-1">
                    {TABS.map(t => {
                        const active = t.id === tab;
                        const Icon = t.icon;
                        return (
                            <button key={t.id} onClick={() => setTab(t.id)} aria-current={active ? 'page' : undefined}
                                className="flex items-center gap-2.5 px-3 h-9 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
                                style={active ? { backgroundColor: 'var(--accent-light)', color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-secondary)' }}>
                                <Icon size={16} />
                                {t.label}
                                {t.pipeline && (
                                    <span className="w-1.5 h-1.5 rounded-full ml-auto" title={health.online ? 'Pipeline online' : 'Pipeline offline'}
                                        style={{ backgroundColor: health.online ? 'var(--success)' : 'var(--text-muted)' }} />
                                )}
                            </button>
                        );
                    })}
                </nav>
            </aside>

            <div className="flex-1 min-w-0">
                {/* Top bar */}
                <div className="sticky top-0 lg:top-0 z-40 h-14 flex items-center gap-3 px-4 sm:px-6 border-b backdrop-blur-md"
                    style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 90%, transparent)', borderColor: 'var(--border)' }}>
                    <div role="radiogroup" aria-label="College" className="flex items-center gap-1 p-0.5 rounded-lg border" style={{ borderColor: 'var(--border)' }}>
                        {COLLEGES.map(c => (
                            <button key={c} role="radio" aria-checked={college === c} onClick={() => setCollege(c)}
                                className="flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-bold uppercase"
                                style={college === c ? { backgroundColor: 'var(--accent-light)', color: 'var(--accent)' } : { color: 'var(--text-secondary)' }}>
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: COLLEGE_COLOR[c] }} />{c}
                            </button>
                        ))}
                    </div>
                    <div className="ml-auto flex items-center gap-2">
                        <span className="hidden sm:inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                            {health.checking ? <Loader2 size={12} className="animate-spin" />
                                : <span className="w-2 h-2 rounded-full" style={{ backgroundColor: health.online ? 'var(--success)' : 'var(--danger)' }} />}
                            Pipeline {health.online ? (health.health?.busy ? 'busy' : 'online') : 'offline'}
                        </span>
                        <ThemeToggle />
                        <Button size="sm" onClick={onLogout} aria-label="Sign out"><LogOut size={14} /></Button>
                    </div>
                </div>

                <main className="p-4 sm:p-6 max-w-[1400px]">
                    {tab === 'overview' && <OverviewPanel {...props} />}
                    {tab === 'pipeline' && <PipelinePanel {...props} />}
                    {tab === 'dtu' && <DtuInboxPanel {...props} />}
                    {tab === 'jobs' && <JobsPanel {...props} />}
                    {tab === 'students' && <StudentsPanel {...props} />}
                    {tab === 'subjects' && <SubjectsPanel {...props} />}
                    {tab === 'caches' && <CachesPanel {...props} />}
                    {tab === 'settings' && <SettingsPanel pipelineState={pipelineState} onLogout={onLogout} />}
                </main>
            </div>
        </div>
    );
}

type AuthState = { status: 'checking' } | { status: 'out'; reason: string | null } | { status: 'in'; hasPipelineToken: boolean };

export function AdminApp() {
    const [auth, setAuth] = useState<AuthState>({ status: 'checking' });

    // Restore a session from this tab's sessionStorage (validated lazily: any 401 logs out).
    useEffect(() => {
        const t = setTimeout(() => {
            setAuth(store.backendToken() ? { status: 'in', hasPipelineToken: !!store.pipelineToken() } : { status: 'out', reason: null });
        }, 0);
        return () => clearTimeout(t);
    }, []);

    useEffect(() => onUnauthorized(target => {
        store.clear();
        setAuth({ status: 'out', reason: `The ${target} rejected your token (401). Sign in again.` });
    }), []);

    const logout = useCallback(() => { store.clear(); setAuth({ status: 'out', reason: null }); }, []);

    return (
        <ToastProvider>
            {auth.status === 'checking' && <div className="min-h-screen" />}
            {auth.status === 'out' && <Login reason={auth.reason} onDone={hasPipelineToken => setAuth({ status: 'in', hasPipelineToken })} />}
            {auth.status === 'in' && <Dashboard onLogout={logout} hasPipelineToken={auth.hasPipelineToken} />}
        </ToastProvider>
    );
}
