import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CrossIcon, SearchIcon } from '../UI/Icons';
import { scoreEntry } from './finder';

/**
 * Find in graph (Ctrl+F): nodes by their title, own name or kind, and frames by their title. Enter
 * goes to the chosen match (again for the next), arrows choose, Escape closes.
 */

export interface FindTarget {
    id: string;
    kind: 'node' | 'frame';
    title: string;
    /** What it is (its kind of node), shown beside the title. */
    detail: string;
    /** Other words it is found by. */
    words: readonly string[];
}

export const FindBar: React.FC<{
    targets: readonly FindTarget[];
    onGo: (target: FindTarget) => void;
    onClose: () => void;
}> = ({ targets, onGo, onClose }) => {
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    /** The match last gone to (by identity, so it survives the graph changing), so Enter again goes on to the next. */
    const went = useRef<string | null>(null);
    const id = useId().replaceAll(':', '');
    useEffect(() => { input.current?.focus(); }, []);

    // Every match, however many: the list scrolls within its own height rather than cutting any off.
    const matches = useMemo(() => {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (!words.length) return [];
        return targets
            .map((target) => ({ target, score: scoreEntry({ id: target.id, label: target.title, category: target.detail, keywords: target.words }, words) }))
            .filter((item) => item.score > 0)
            .sort((a, b) => b.score - a.score || a.target.title.localeCompare(b.target.title))
            .map((item) => item.target);
    }, [query, targets]);
    useEffect(() => { setActive(0); went.current = null; }, [query]);
    // Matches can change under an open search (nodes added or removed): the choice stays in range.
    const current = matches.length ? Math.min(Math.max(active, 0), matches.length - 1) : -1;
    const keyOf = (target: FindTarget) => `${target.kind}:${target.id}`;
    const optionId = (index: number) => `${id}-match-${index}`;

    // The chosen match is always in sight in the list.
    useEffect(() => {
        if (current < 0) return;
        list.current?.querySelector(`#${id}-match-${current}`)?.scrollIntoView?.({ block: 'nearest' });
    }, [current, id]);

    const go = (index: number) => {
        const target = matches[index];
        if (!target) return;
        went.current = keyOf(target);
        setActive(index);
        onGo(target);
    };
    const wrap = (index: number) => (index + matches.length) % matches.length;

    return (
        <div
            data-overlay
            className="absolute left-1/2 top-2 z-30 w-80 -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-panel shadow-[0_12px_32px_rgb(0_0_0/0.55)]"
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <div className="flex items-center gap-2 px-2.5 py-1.5">
                <SearchIcon size={13} className="shrink-0 text-ink-3" />
                <input
                    ref={input}
                    role="combobox"
                    aria-label="Find in graph"
                    aria-expanded={matches.length > 0}
                    aria-controls={`${id}-matches`}
                    aria-autocomplete="list"
                    aria-activedescendant={current >= 0 ? optionId(current) : undefined}
                    aria-describedby={`${id}-count`}
                    placeholder="Find a node or frame by name or kind…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === 'Escape') { event.preventDefault(); onClose(); }
                        else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); event.currentTarget.select(); }
                        else if (event.key === 'ArrowDown') { event.preventDefault(); if (matches.length) setActive(wrap(current + 1)); }
                        else if (event.key === 'ArrowUp') { event.preventDefault(); if (matches.length) setActive(wrap(current - 1)); }
                        else if (event.key === 'Enter' && matches.length) {
                            // The first Enter goes to the chosen match, each one after to the next (Shift: the one before).
                            event.preventDefault();
                            const again = went.current !== null && went.current === keyOf(matches[current]);
                            go(again ? wrap(current + (event.shiftKey ? -1 : 1)) : current);
                        }
                    }}
                    className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-3"
                />
                <span id={`${id}-count`} aria-live="polite" className="shrink-0 text-2xs text-ink-3">
                    {query.trim() ? (matches.length ? `${current + 1} of ${matches.length}` : 'None') : ''}
                </span>
                <button type="button" aria-label="Close find" title="Close (Esc)" onClick={onClose} className="shrink-0 rounded p-0.5 text-ink-3 hover:bg-white/5 hover:text-ink"><CrossIcon size={12} /></button>
            </div>
            {matches.length > 0 && (
                <div ref={list} id={`${id}-matches`} role="listbox" aria-label="Matches" className="max-h-64 overflow-y-auto overscroll-contain border-t border-line py-1">
                    {matches.map((target, index) => (
                        <div
                            key={keyOf(target)}
                            id={optionId(index)}
                            role="option"
                            aria-selected={index === current}
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseEnter={() => setActive(index)}
                            onClick={() => go(index)}
                            className={`flex h-7 w-full cursor-pointer items-center gap-2 px-2.5 text-left text-xs ${index === current ? 'bg-accent/15 text-ink' : 'text-ink-2 hover:bg-white/5'}`}
                        >
                            <span className="min-w-0 flex-1 truncate">{target.title}</span>
                            <span className="shrink-0 truncate text-2xs text-ink-3">{target.kind === 'frame' ? 'Frame' : target.detail}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};
