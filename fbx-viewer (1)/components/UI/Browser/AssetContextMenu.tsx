import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, ChevronLeftIcon, DriveIcon, FolderIcon, FolderMoveIcon, PencilIcon, RefreshIcon, ScaleIcon } from '../Icons';
import { ROOT_FOLDER, ROOT_FOLDER_LABEL, depthFirstFolderOrder, folderDepth, folderLeafName, normalizeFolderPath } from './browserFolders';

export interface AssetMenuAction {
    available: boolean;
    /** Shown as the item tooltip when the action is unavailable. */
    unavailableReason?: string;
}

interface AssetContextMenuProps {
    position: { x: number; y: number };
    assetName: string;
    assetFolder: string;
    folders: string[];
    rename: AssetMenuAction;
    move: AssetMenuAction;
    /** Omitted for assets that cannot be reimported (textures, audio). */
    reimport?: AssetMenuAction;
    /** Changing an imported model's size; omitted for other assets. */
    importSize?: AssetMenuAction;
    /** A texture's settings (compression, size limit, wrap...); omitted for other assets. */
    textureSettings?: AssetMenuAction;
    onTextureSettings?: () => void;
    onRename: () => void;
    onMove: (folder: string) => void;
    onReimport: () => void;
    onImportSize?: () => void;
    onClose: () => void;
}

const MENU_WIDTH = 208;

export const AssetContextMenu: React.FC<AssetContextMenuProps> = ({
    position,
    assetName,
    assetFolder,
    folders,
    rename,
    move,
    reimport,
    importSize,
    onRename,
    onMove,
    onReimport,
    onImportSize,
    textureSettings,
    onTextureSettings,
    onClose,
}) => {
    const [mode, setMode] = useState<'main' | 'move'>('main');
    const current = normalizeFolderPath(assetFolder);
    const menuRef = useRef<HTMLDivElement>(null);
    const reasonId = useId();
    // Coming back from the folder list puts focus on Move to Folder again.
    const returnToMove = useRef(false);

    const items = () => [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    useLayoutEffect(() => {
        const enabled = items();
        const target = returnToMove.current ? menuRef.current?.querySelector<HTMLButtonElement>('[data-menu-move]') : null;
        returnToMove.current = false;
        (target && !target.disabled ? target : enabled[0] ?? menuRef.current)?.focus();
    }, [mode]);

    const backToMain = () => {
        returnToMove.current = true;
        setMode('main');
    };

    const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        const enabled = items();
        const at = enabled.indexOf(document.activeElement as HTMLButtonElement);
        const focusAt = (index: number) => enabled[(index + enabled.length) % enabled.length]?.focus();
        if (event.key === 'ArrowDown') focusAt(at + 1);
        else if (event.key === 'ArrowUp') focusAt(at < 0 ? -1 : at - 1);
        else if (event.key === 'Home') focusAt(0);
        else if (event.key === 'End') focusAt(-1);
        else if (event.key === 'Escape' || ((event.key === 'ArrowLeft' || event.key === 'Backspace') && mode === 'move')) {
            if (mode === 'move') backToMain();
            else onClose();
        } else if (event.key === 'ArrowRight' && mode === 'main' && (document.activeElement as HTMLElement | null)?.hasAttribute('data-menu-move')) {
            setMode('move');
        } else if (event.key === 'Tab') {
            onClose();
            return;
        } else return;
        event.preventDefault();
        event.stopPropagation();
    };

    useEffect(() => {
        const handleKey = (event: KeyboardEvent) => {
            // Keys inside the menu are answered there; this catches Escape aimed anywhere else.
            if (event.key === 'Escape' && !menuRef.current?.contains(event.target as Node)) onClose();
        };
        window.addEventListener('keydown', handleKey);
        window.addEventListener('blur', onClose);
        return () => {
            window.removeEventListener('keydown', handleKey);
            window.removeEventListener('blur', onClose);
        };
    }, [onClose]);

    // The browser docks at the bottom of the window, so open upward from low clicks.
    const opensUp = position.y > window.innerHeight / 2;
    const style: React.CSSProperties = {
        left: Math.max(4, Math.min(position.x, window.innerWidth - MENU_WIDTH - 4)),
        width: MENU_WIDTH,
        ...(opensUp ? { bottom: Math.max(4, window.innerHeight - position.y) } : { top: position.y }),
    };

    const item = (label: string, icon: React.ReactNode, action: AssetMenuAction, onClick: () => void, extra: Record<string, string> = {}) => {
        // Unavailable actions say why, in words anyone can read, not only in a tooltip.
        const reason = !action.available && action.unavailableReason ? action.unavailableReason : null;
        const describedBy = reason ? `${reasonId}-${label.replace(/\W+/g, '')}` : undefined;
        return (
            <button
                type="button"
                role="menuitem"
                aria-label={label}
                aria-describedby={describedBy}
                disabled={!action.available}
                title={reason ?? undefined}
                onClick={onClick}
                {...extra}
                className="w-full flex flex-col px-3 py-1.5 text-left text-xs text-gray-300 hover:bg-gray-700 hover:text-white focus-visible:bg-gray-700 focus-visible:text-white focus-visible:outline-none disabled:hover:bg-transparent disabled:cursor-not-allowed"
            >
                <span className={`flex w-full items-center gap-2 ${reason || !action.available ? 'opacity-40' : ''}`}>
                    {icon}
                    <span className="flex-1">{label}</span>
                </span>
                {reason && <span id={describedBy} className="pl-5 text-2xs leading-snug text-gray-500">{reason}</span>}
            </button>
        );
    };

    return createPortal(
        <>
            <div className="fixed inset-0 z-[9990]" onClick={onClose} onContextMenu={(event) => { event.preventDefault(); onClose(); }} />
            <div
                ref={menuRef}
                role="menu"
                tabIndex={-1}
                aria-label={mode === 'move' ? `Move ${assetName} to` : `${assetName} actions`}
                className="fixed z-[9991] bg-gray-800 border border-gray-700 rounded-lg shadow-xl overflow-hidden py-1 outline-none"
                style={style}
                onKeyDown={onKeyDown}
                onContextMenu={(event) => event.preventDefault()}
            >
                <div className="px-3 py-1.5 text-2xs text-gray-500 font-bold border-b border-gray-700/50 mb-1 truncate" title={assetName}>
                    {assetName}
                </div>
                {mode === 'main' ? (
                    <>
                        {item('Rename', <PencilIcon size={12} />, rename, onRename)}
                        {item('Move to Folder', <FolderMoveIcon size={12} />, move, () => setMode('move'), { 'data-menu-move': '', 'aria-haspopup': 'menu' })}
                        {reimport && item('Reimport...', <RefreshIcon size={12} />, reimport, onReimport)}
                        {importSize && onImportSize && item('Import Settings...', <ScaleIcon size={12} />, importSize, onImportSize)}
                        {textureSettings && onTextureSettings && item('Texture Settings...', <ScaleIcon size={12} />, textureSettings, onTextureSettings)}
                    </>
                ) : (
                    <>
                        <button
                            type="button"
                            role="menuitem"
                            aria-label="Back to actions"
                            onClick={backToMain}
                            className="w-full flex items-center gap-1 px-2 py-1 text-2xs text-gray-400 hover:text-white focus-visible:bg-gray-700 focus-visible:text-white focus-visible:outline-none"
                        >
                            <ChevronLeftIcon size={12} /> Back
                        </button>
                        <div className="max-h-48 overflow-y-auto custom-scrollbar">
                            {[ROOT_FOLDER, ...depthFirstFolderOrder(folders)].map((folder) => {
                                const isCurrent = folder === current;
                                return (
                                    <button
                                        key={folder || '<root>'}
                                        type="button"
                                        role="menuitem"
                                        disabled={isCurrent}
                                        onClick={() => onMove(folder)}
                                        title={folder || ROOT_FOLDER_LABEL}
                                        aria-label={isCurrent ? `${folderLeafName(folder)} (where it is now)` : folderLeafName(folder)}
                                        className="w-full flex items-center gap-2 pr-3 py-1 text-left text-xs text-gray-300 hover:bg-gray-700 hover:text-white focus-visible:bg-gray-700 focus-visible:text-white focus-visible:outline-none disabled:text-gray-500 disabled:hover:bg-transparent"
                                        style={{ paddingLeft: 12 + folderDepth(folder) * 10 }}
                                    >
                                        {folder === ROOT_FOLDER ? <DriveIcon size={11} /> : <FolderIcon size={11} className="text-amber-300/60" />}
                                        <span className="truncate flex-1">{folderLeafName(folder)}</span>
                                        {isCurrent && <CheckIcon size={11} />}
                                    </button>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>
        </>,
        document.body,
    );
};
