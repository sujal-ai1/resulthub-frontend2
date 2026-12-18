import type { College, PipelineHealth } from '../api';

/** Props every dashboard panel receives from the shell. */
export interface PanelProps {
    /** College selected in the top bar (panels that are cross-college may ignore it). */
    college: College;
    pipeline: {
        online: boolean;
        checking: boolean;
        health: PipelineHealth | null;
        recheck: () => void;
        /** False when the user skipped the pipeline token at login. */
        hasToken: boolean;
    };
    /** Navigate to another tab, e.g. from the overview grid to the pipeline. */
    goTo: (tab: TabId) => void;
}

export type TabId = 'overview' | 'pipeline' | 'dtu' | 'jobs' | 'students' | 'subjects' | 'caches' | 'settings';
