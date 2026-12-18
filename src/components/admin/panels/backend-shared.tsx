'use client';

import { useEffect, useState } from 'react';
import { Badge } from '../ui';

/** Colour-coded credits_source: printed (from the result sheet) is the most trusted. */
export function SourceBadge({ source }: { source: string }) {
    const tone = source === 'printed' ? 'success' : source === 'inferred' ? 'warning' : source === 'catalog' ? 'accent' : 'neutral';
    return <Badge tone={tone}>{source}</Badge>;
}

/** Debounced copy of a value — keeps typing from firing a request per keystroke. */
export function useDebounced<T>(value: T, ms = 300) {
    const [v, setV] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => setV(value), ms);
        return () => clearTimeout(t);
    }, [value, ms]);
    return v;
}

/**
 * Page state that snaps back to 1 whenever `filterKey` changes — derived, so no effect needed.
 * Returns [page, setPage].
 */
export function usePageForFilters(filterKey: string): [number, (p: number) => void] {
    const [state, setState] = useState({ key: filterKey, page: 1 });
    const page = state.key === filterKey ? state.page : 1;
    return [page, (p: number) => setState({ key: filterKey, page: p })];
}
