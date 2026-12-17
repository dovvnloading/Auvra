import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDownIcon, ChevronRightIcon, DriveIcon, FolderIcon, FolderOpenIcon, TrashIcon } from '../Icons';
import {
    ROOT_FOLDER,
    ROOT_FOLDER_LABEL,
    childFolderPaths,
    folderAncestors,
    folderLeafName,
    hasAssetDrag,
    parentFolderPath,
} from './browserFolders';
import { InlineNameInput, type InlineNameCommitSource } from './InlineNameInput';

interface FolderTreeProps {
    folders: string[];
    currentFolder: string;
    onNavigate: (path: string) => void;
    /** Called with the target folder when an asset card is dropped on a row. */
    onDropAsset: (event: React.DragEvent, folder: string) => void;
    /** Parent folder of the inline "new folder" input, or null when not creating. */
    creatingIn: string | null;
    createError: string | null;
    onCreateCommit: (name: string, source: InlineNameCommitSource) => boolean;
    onCreateCancel: () => void;
    canRemoveFolder: (path: string) => boolean;
    onRemoveFolder: (path: string) => void;
}

export const FolderTree: React.FC<FolderTreeProps> = ({
    folders,
    currentFolder,
    onNavigate,
    onDropAsset,
    creatingIn,
    createError,
    onCreateCommit,
    onCreateCancel,
    canRemoveFolder,
    onRemoveFolder,
}) => {
    const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
    const [dropTarget, setDropTarget] = useState<string | null>(null);
    const navigationButtons = useRef(new Map<string, HTMLButtonElement>());

    // Reveal the open folder, and the parent of a folder being created, when
    // either changes; the user may collapse them again afterwards.
    useEffect(() => {
        const reveal = [
            ...(currentFolder === ROOT_FOLDER ? [] : [ROOT_FOLDER, ...folderAncestors(currentFolder).slice(0, -1)]),
            ...(creatingIn === null ? [] : [ROOT_FOLDER, ...folderAncestors(creatingIn)]),
        ];
        setCollapsed((previous) => {
            if (!reveal.some((path) => previous.has(path))) return previous;
            const next = new Set(previous);
            reveal.forEach((path) => next.delete(path));
            return next;
        });
    }, [creatingIn, currentFolder]);

    const childrenOf = useMemo(() => {
        const map = new Map<string, string[]>();
        map.set(ROOT_FOLDER, childFolderPaths(folders, ROOT_FOLDER));
        folders.forEach((path) => map.set(path, childFolderPaths(folders, path)));
        return map;
    }, [folders]);

    const toggle = (path: string) => setCollapsed((previous) => {
        const next = new Set(previous);
        if (next.has(path)) next.delete(path); else next.add(path);
        return next;
    });

    const dropHandlers = (path: string) => ({
        onDragOver: (event: React.DragEvent) => {
            if (!hasAssetDrag(event.dataTransfer.types)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            if (dropTarget !== path) setDropTarget(path);
        },
        onDragLeave: (event: React.DragEvent) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            setDropTarget((current) => (current === path ? null : current));
        },
        onDrop: (event: React.DragEvent) => {
            setDropTarget(null);
            if (!hasAssetDrag(event.dataTransfer.types)) return;
            event.preventDefault();
            onDropAsset(event, path);
        },
    });

    const renderRow = (path: string, depth: number): React.ReactNode => {
        const children = childrenOf.get(path) || [];
        const isRoot = path === ROOT_FOLDER;
        const isOpen = !collapsed.has(path);
        const isCurrent = path === currentFolder;
        const isDropTarget = dropTarget === path;
        const removable = !isRoot && canRemoveFolder(path);
        const hasChildren = children.length > 0 || creatingIn === path;
        return (
            <li key={path || '<root>'}>
                <div
                    {...dropHandlers(path)}
                    title={isRoot ? ROOT_FOLDER_LABEL : path}
                    className={`group flex items-center gap-1 pr-1 h-6 rounded text-2xs select-none transition-colors ${
                        isDropTarget ? 'bg-blue-600/40 text-white ring-1 ring-blue-400'
                            : isCurrent ? 'bg-gray-700 text-white' : 'text-gray-400 hover:bg-gray-800 hover:text-gray-200'
                    }`}
                    style={{ paddingLeft: 4 + depth * 12 }}
                >
                    <button
                        type="button"
                        aria-label={isOpen ? `Collapse ${folderLeafName(path)}` : `Expand ${folderLeafName(path)}`}
                        aria-expanded={hasChildren ? isOpen : undefined}
                        disabled={!hasChildren}
                        onClick={(event) => {
                            if (isOpen) event.currentTarget.focus();
                            toggle(path);
                        }}
                        className={`w-3.5 h-3.5 flex items-center justify-center shrink-0 text-ink-2 hover:text-white focus-visible:ring-1 focus-visible:ring-blue-400 ${hasChildren ? '' : 'invisible'}`}
                    >
                        {isOpen ? <ChevronDownIcon size={10} /> : <ChevronRightIcon size={10} />}
                    </button>
                    <button
                        type="button"
                        ref={(element) => {
                            if (element) navigationButtons.current.set(path, element);
                            else navigationButtons.current.delete(path);
                        }}
                        aria-label={isRoot ? ROOT_FOLDER_LABEL : path}
                        aria-current={isCurrent ? 'location' : undefined}
                        onClick={() => onNavigate(path)}
                        className="flex flex-1 min-w-0 items-center gap-1 self-stretch text-left rounded focus-visible:ring-1 focus-visible:ring-blue-400"
                    >
                        {isRoot
                            ? <DriveIcon size={12} className="shrink-0" />
                            : isCurrent ? <FolderOpenIcon size={12} className="shrink-0 text-amber-300/80" /> : <FolderIcon size={12} className="shrink-0 text-amber-300/60" />}
                        <span className="truncate flex-1">{isRoot ? ROOT_FOLDER_LABEL : folderLeafName(path)}</span>
                    </button>
                    {removable && (
                        <button
                            type="button"
                            aria-label={`Delete empty folder ${folderLeafName(path)}`}
                            title="Delete empty folder"
                            onClick={() => {
                                // The empty subtree will unmount; its visible parent survives.
                                navigationButtons.current.get(parentFolderPath(path))?.focus();
                                onRemoveFolder(path);
                            }}
                            className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-blue-400 p-0.5 rounded text-ink-2 hover:text-red-400 transition-opacity"
                        >
                            <TrashIcon size={10} />
                        </button>
                    )}
                </div>
                {isOpen && hasChildren && (
                    <ul>
                        {children.map((child) => renderRow(child, depth + 1))}
                        {creatingIn === path && (
                            <li className="py-0.5" style={{ paddingLeft: 4 + (depth + 1) * 12 + 18 }}>
                                <InlineNameInput ariaLabel="New folder name" placeholder="New Folder" error={createError} onCommit={onCreateCommit} onCancel={onCreateCancel} />
                            </li>
                        )}
                    </ul>
                )}
            </li>
        );
    };

    return (
        <nav aria-label="Content folders" className="w-44 shrink-0 border-r border-white/10 overflow-y-auto custom-scrollbar py-1 px-1 bg-gray-950/30">
            <ul>{renderRow(ROOT_FOLDER, 0)}</ul>
        </nav>
    );
};
