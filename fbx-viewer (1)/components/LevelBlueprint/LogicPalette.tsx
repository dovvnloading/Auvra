import React, { useId, useRef, useState } from 'react';
import { SearchIcon } from '../UI/Icons';
import { rankEntries, type FinderEntry } from '../NodeGraph/finder';

export interface LogicPaletteEntry extends FinderEntry {
    icon?: React.ReactNode;
    context?: string;
    add: () => void;
}

/** Native buttons keep Tab/Shift+Tab and Enter/Space available in both grouped and filtered views. */
export function LogicPalette({ entries }: { entries: LogicPaletteEntry[] }) {
    const [query, setQuery] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const listId = useId();
    const filtered = query.trim() !== '';
    const byId = new Map(entries.map(entry => [entry.id, entry]));
    const shown = rankEntries(entries, query, { favourites: [], recent: [] }).map(entry => byId.get(entry.id)!);
    const buttons = () => Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button[data-palette-entry]') ?? []);
    const clear = () => { setQuery(''); input.current?.focus(); };
    const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Escape' && query) {
            event.preventDefault();
            event.stopPropagation();
            clear();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const items = buttons();
            if (!items.length) return;
            event.preventDefault();
            event.stopPropagation();
            items[event.key === 'ArrowDown' ? 0 : items.length - 1]?.focus();
        } else if (event.key === 'Enter' && filtered && shown.length) {
            event.preventDefault();
            event.stopPropagation();
            shown[0].add();
        }
    };
    const onListKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
        const items = buttons();
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if (index < 0) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            clear();
            return;
        }
        const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 :
            event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : null;
        if (next === null) return;
        event.preventDefault();
        event.stopPropagation();
        if (next < 0) input.current?.focus();
        else items[Math.min(items.length - 1, next)]?.focus();
    };

    return (
        <>
            <div className="p-3 border-b border-gray-800 bg-gray-950 shrink-0">
                <div className="text-xs font-bold text-gray-200 tracking-wider mb-2">Logic palette</div>
                <div className="flex items-center gap-2 rounded border border-gray-700 bg-gray-900 px-2 focus-within:border-sky-500">
                    <SearchIcon size={13} className="text-gray-400 shrink-0" />
                    <input ref={input} type="search" aria-label="Find logic nodes" aria-controls={listId}
                        placeholder="Find a node…" value={query}
                        onChange={event => setQuery(event.target.value)} onKeyDown={onSearchKey}
                        className="min-w-0 flex-1 bg-transparent py-1.5 text-xs text-gray-100 outline-none placeholder:text-gray-400" />
                    {query && <button type="button" onClick={clear} aria-label="Clear node search"
                        className="text-xs text-gray-300 hover:text-white focus-visible:ring-2 focus-visible:ring-sky-400 rounded">Clear</button>}
                </div>
            </div>
            <div ref={list} id={listId} aria-label="Logic nodes" role="group" onKeyDown={onListKey}
                className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1">
                {filtered && <div role="status" className="px-2 py-1 text-2xs text-gray-400">
                    {shown.length ? shown.length + (shown.length === 1 ? ' match' : ' matches') : 'No nodes match. Try another term or clear search.'}
                </div>}
                {shown.map((entry, index) => (
                    <React.Fragment key={entry.id}>
                        {!filtered && (index === 0 || shown[index - 1].category !== entry.category) &&
                            <div className="px-2 pt-2 pb-1 text-2xs font-bold text-gray-400">{entry.category}</div>}
                        <button type="button" data-palette-entry={entry.id} onClick={entry.add}
                            title={entry.description}
                            className="w-full text-left px-3 py-1.5 rounded hover:bg-gray-800 focus-visible:bg-gray-800 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400 text-xs text-gray-300 flex items-center gap-2 [&>svg]:w-3 [&>svg]:h-3 [&>svg]:shrink-0">
                            {entry.icon}
                            <span className="min-w-0 flex-1">
                                <span className="block break-words">{entry.label}</span>
                                {(filtered || entry.context) && <span className="block text-2xs text-gray-400 break-words">
                                    {filtered ? entry.category + (entry.context ? ' · ' + entry.context : '') : entry.context}
                                </span>}
                            </span>
                        </button>
                    </React.Fragment>
                ))}
            </div>
        </>
    );
}
