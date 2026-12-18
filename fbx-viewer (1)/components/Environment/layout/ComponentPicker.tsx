import React, { useId, useMemo, useRef, useState } from 'react';
import { PlusIcon, SearchIcon } from '../../UI/Icons';
import { COMPONENT_GROUPS } from '../../../runtime/components/registry';
import type { ComponentDefinition } from '../../../runtime/components/types';

interface Result {
    group: string;
    definition: ComponentDefinition;
}

/** Components whose name, description, type or group holds every word typed, in the registry's order. */
export const searchComponents = (query: string): Result[] => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const results: Result[] = [];
    for (const group of COMPONENT_GROUPS) {
        for (const definition of group.definitions) {
            const text = `${definition.label} ${definition.description} ${definition.type} ${group.label}`.toLowerCase();
            if (words.every(word => text.includes(word))) results.push({ group: group.label, definition });
        }
    }
    // Names that start with what was typed come first, keeping their groups together otherwise.
    if (words.length) {
        const first = words[0];
        const named = (result: Result) => (result.definition.label.toLowerCase().startsWith(first) ? 0 : 1);
        results.sort((a, b) => named(a) - named(b));
    }
    return results;
};

/**
 * Add Component: a search over the registry with its groups, in a list of bounded height. Up and
 * Down move through the results, Enter adds one, Escape closes and puts focus back on the button.
 */
export const ComponentPicker: React.FC<{ onAdd: (type: string) => void }> = ({ onAdd }) => {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const trigger = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const id = useId().replaceAll(':', '');
    const results = useMemo(() => searchComponents(query), [query]);
    const current = Math.min(active, results.length - 1);

    const close = (returnFocus: boolean) => {
        setOpen(false);
        setQuery('');
        setActive(0);
        if (returnFocus) trigger.current?.focus();
    };
    const choose = (result: Result | undefined) => {
        if (!result) return;
        close(true);
        onAdd(result.definition.type);
    };
    const highlight = (index: number) => {
        setActive(index);
        list.current?.querySelector(`#${id}-option-${index}`)?.scrollIntoView?.({ block: 'nearest' });
    };

    const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        const last = results.length - 1;
        if (event.key === 'ArrowDown') highlight(current >= last ? 0 : current + 1);
        else if (event.key === 'ArrowUp') highlight(current <= 0 ? last : current - 1);
        else if (event.key === 'Home' && event.ctrlKey) highlight(0);
        else if (event.key === 'End' && event.ctrlKey) highlight(last);
        else if (event.key === 'Enter') choose(results[current]);
        else if (event.key === 'Escape') close(true);
        else return;
        event.preventDefault();
        event.stopPropagation();
    };

    let previousGroup = '';
    return (
        <div
            className="relative"
            onBlur={(event) => {
                // Closes when focus leaves the picker for something else.
                if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) close(false);
            }}
        >
            <button
                ref={trigger}
                type="button"
                onClick={() => (open ? close(false) : setOpen(true))}
                className="w-full py-2 text-xs bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded text-gray-300 flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-400"
                aria-expanded={open}
                aria-controls={open ? `${id}-panel` : undefined}
            >
                <PlusIcon size={12} /> Add Component
            </button>
            {open && (
                <div id={`${id}-panel`} className="mt-1 rounded border border-gray-700 bg-gray-950 shadow-xl">
                    <div className="flex items-center gap-1.5 border-b border-gray-800 px-2">
                        <SearchIcon size={12} className="shrink-0 text-gray-500" />
                        <input
                            autoFocus
                            role="combobox"
                            aria-label="Search components"
                            aria-expanded="true"
                            aria-controls={`${id}-list`}
                            aria-autocomplete="list"
                            aria-activedescendant={results.length ? `${id}-option-${current}` : undefined}
                            value={query}
                            onChange={(event) => { setQuery(event.target.value); setActive(0); }}
                            onKeyDown={onKeyDown}
                            placeholder="Search by name or what it does"
                            className="h-8 min-w-0 flex-1 bg-transparent text-xs text-gray-200 placeholder:text-gray-600 focus:outline-none"
                        />
                    </div>
                    <div ref={list} id={`${id}-list`} role="listbox" aria-label="Components" className="max-h-72 overflow-y-auto overscroll-contain py-1">
                        {results.map((result, index) => {
                            const heading = !query.trim() && result.group !== previousGroup ? result.group : null;
                            previousGroup = result.group;
                            return (
                                <React.Fragment key={result.definition.type}>
                                    {heading && <div role="presentation" className="px-3 pb-0.5 pt-2 text-2xs font-semibold uppercase tracking-wide text-gray-500">{heading}</div>}
                                    <div
                                        id={`${id}-option-${index}`}
                                        role="option"
                                        aria-selected={index === current}
                                        onMouseDown={(event) => event.preventDefault()}
                                        onMouseMove={() => { if (index !== current) setActive(index); }}
                                        onClick={() => choose(result)}
                                        className={`cursor-pointer px-3 py-1.5 ${index === current ? 'bg-blue-900/40' : ''}`}
                                    >
                                        <div className="flex items-baseline justify-between gap-2">
                                            <span className="text-xs font-bold text-gray-200">{result.definition.label}</span>
                                            {query.trim() && <span className="shrink-0 text-2xs text-gray-500">{result.group}</span>}
                                        </div>
                                        <div className="text-2xs leading-snug text-gray-500">{result.definition.description}</div>
                                    </div>
                                </React.Fragment>
                            );
                        })}
                        {results.length === 0 && (
                            <div role="status" className="px-3 py-2 text-2xs text-gray-400">
                                No component matches "{query.trim()}".{' '}
                                <button type="button" className="text-blue-400 underline hover:text-blue-300" onMouseDown={(event) => event.preventDefault()} onClick={() => setQuery('')}>
                                    Show all
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
