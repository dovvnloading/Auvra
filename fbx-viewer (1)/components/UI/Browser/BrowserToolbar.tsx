
import React, { useEffect, useId, useRef, useState } from 'react';
import { BlueprintIcon, ComponentsIcon, FilmIcon, FolderPlusIcon, ImageIcon, MusicIcon, PaletteIcon, PlusIcon, SearchIcon, ShieldIcon, SkullIcon, SwordsIcon, UserIcon } from '../Icons';
import { AssetCategory } from '../../../types';
import { MODEL_FILE_ACCEPT } from './browserFolders';
import { TEXTURE_FILE_ACCEPT } from '../../../texturing/textureDecode';

/** File picker filter per import entry; animation clips are still bound through the FBX path. */
const acceptFor = (category: AssetCategory): string => {
    // Deep pictures too (16-bit PNG, TIFF, EXR, HDR, TGA, PSD), which the browser does not call images.
    if (category === 'Texture') return TEXTURE_FILE_ACCEPT;
    if (category === 'Audio') return 'audio/*';
    if (category === 'Animation') return '.fbx';
    return MODEL_FILE_ACCEPT;
};

const IMPORT_CATEGORIES: readonly AssetCategory[] = ['Character', 'Prop', 'Environment', 'Weapon', 'Animation', 'Texture', 'Audio'];

interface BrowserToolbarProps {
    activeTab: 'models' | 'blueprints';
    onTabChange: (tab: 'models' | 'blueprints') => void;
    filter: AssetCategory | 'All';
    onFilterChange: (filter: AssetCategory | 'All') => void;
    searchQuery: string;
    onSearchChange: (query: string) => void;
    searchInputRef: React.RefObject<HTMLInputElement | null>;
    onImport: (files: File[], category: AssetCategory) => void;
    onImportTexture: (files: File[]) => void;
    onImportAudio: (files: File[]) => void;
    onAddBlueprint: (type: 'Player Character' | 'Enemy Controller') => void;
    /** Starts an inline "new folder" entry under the open folder. */
    onCreateFolder: () => void;
    isLoading: boolean;
    hasPlayerCharacter: boolean;
    isCreatingPlayerBlueprint: boolean;
    animationTargetName?: string;
}

export const BrowserToolbar: React.FC<BrowserToolbarProps> = ({
    activeTab,
    onTabChange,
    filter,
    onFilterChange,
    searchQuery,
    onSearchChange,
    searchInputRef,
    onImport,
    onImportTexture,
    onImportAudio,
    onAddBlueprint,
    onCreateFolder,
    isLoading,
    hasPlayerCharacter,
    isCreatingPlayerBlueprint,
    animationTargetName
}) => {
    const [isImportOpen, setIsImportOpen] = useState(false);
    const importId = useId();
    // A disclosure containing native buttons: Tab/Shift+Tab retain their normal behavior.
    const importRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const actionsRef = useRef<HTMLDivElement>(null);
    const inputs = useRef<Partial<Record<AssetCategory, HTMLInputElement>>>({});

    useEffect(() => {
        if (!isImportOpen) return;
        actionsRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
        const outside = (event: PointerEvent) => {
            if (!importRef.current?.contains(event.target as Node)) setIsImportOpen(false);
        };
        document.addEventListener('pointerdown', outside, true);
        return () => document.removeEventListener('pointerdown', outside, true);
    }, [isImportOpen]);

    const closeImport = () => {
        setIsImportOpen(false);
        triggerRef.current?.focus();
    };

    const chooseCategory = (category: AssetCategory) => {
        const input = inputs.current[category];
        if (!input || input.disabled) return;
        // Keep the input mounted when the action panel closes, including while
        // the native picker is open. Invoke it synchronously in the user gesture.
        closeImport();
        input.click();
    };

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>, category: AssetCategory) => {
        if (e.target.files && e.target.files.length > 0) {
            const files = Array.from(e.target.files);
            if (category === 'Texture') {
                onImportTexture(files);
            } else if (category === 'Audio') {
                onImportAudio(files);
            } else {
                onImport(files, category);
            }
        }
        e.target.value = '';
    };

    return (
        <div className="h-10 border-b border-white/10 flex items-center px-2 bg-gray-850/50 justify-between shrink-0">
            <div className="flex items-center gap-2 flex-1 min-w-0">
                {/* Tab Switcher */}
                <div className="flex bg-gray-900 rounded p-0.5 border border-gray-700 mr-2 shrink-0">
                    <button
                        onClick={() => { setIsImportOpen(false); onTabChange('models'); }}
                        className={`flex items-center gap-1 px-3 py-1 text-2xs rounded font-bold transition-colors ${activeTab === 'models' ? 'bg-gray-700 text-white shadow-sm' : 'text-gray-400 hover:text-gray-200'}`}
                    >
                        <ComponentsIcon size={12} /> Library
                    </button>
                    <button
                        onClick={() => { setIsImportOpen(false); onTabChange('blueprints'); }}
                        className={`flex items-center gap-1 px-3 py-1 text-2xs rounded font-bold transition-colors ${activeTab === 'blueprints' ? 'bg-gray-700 text-white shadow-sm' : 'text-gray-400 hover:text-gray-200'}`}
                    >
                        <BlueprintIcon size={12} /> Blueprints
                    </button>
                </div>

                <div className="w-px h-6 bg-gray-700 mx-1 shrink-0"></div>

                {/* Contextual Actions */}
                {activeTab === 'models' && (
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                        <div
                            ref={importRef}
                            className="relative shrink-0"
                            onBlur={(event) => {
                                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsImportOpen(false);
                            }}
                            onKeyDown={(event) => {
                                if (isImportOpen && event.key === 'Escape') {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    closeImport();
                                }
                            }}
                        >
                            <button
                                ref={triggerRef}
                                type="button"
                                aria-expanded={isImportOpen}
                                aria-controls={isImportOpen ? importId : undefined}
                                onClick={() => setIsImportOpen(open => !open)}
                                disabled={isLoading}
                                className={`
                                    flex items-center gap-2 px-3 py-1.5 rounded text-xs font-bold transition-all
                                    ${isImportOpen ? 'bg-gray-700 text-white' : 'bg-white hover:bg-gray-200 text-black shadow-lg shadow-white/10'}
                                    ${isLoading ? 'opacity-50 cursor-not-allowed' : ''}
                                `}
                            >
                                <PlusIcon size={14} /> Import
                            </button>
                            
                            {isImportOpen && (
                                <div
                                    ref={actionsRef}
                                    id={importId}
                                    role="group"
                                    aria-label="Import asset type"
                                    className="absolute bottom-full left-0 mb-2 w-52 bg-gray-800 border border-gray-700 rounded-lg shadow-xl z-50 max-h-[50vh] overflow-y-auto py-1"
                                >
                                        <div className="px-3 py-2 text-2xs text-ink-2 font-bold border-b border-gray-700/50 mb-1">Asset Type</div>
                                        {IMPORT_CATEGORIES.map(cat => {
                                            const animationUnavailable = cat === 'Animation' && !animationTargetName;
                                            return (
                                                <button
                                                    key={cat}
                                                    type="button"
                                                    disabled={isLoading || animationUnavailable}
                                                    onClick={() => chooseCategory(cat)}
                                                    title={animationUnavailable ? 'Select a skeletal model before importing animation clips.' : undefined}
                                                    className={`w-full text-left flex items-center gap-3 px-3 py-2 group transition-colors focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue-400 focus-visible:bg-gray-700 ${isLoading || animationUnavailable ? 'cursor-not-allowed' : 'hover:bg-gray-700 hover:text-white cursor-pointer'}`}
                                                >
                                                {cat === 'Character' && <UserIcon size={14} className="text-gray-500 group-hover:text-white" />}
                                                {cat === 'Prop' && <ComponentsIcon size={14} className="text-gray-500 group-hover:text-white" />}
                                                {cat === 'Environment' && <ImageIcon size={14} className="text-gray-500 group-hover:text-white" />}
                                                {cat === 'Weapon' && <SwordsIcon size={14} className="text-gray-500 group-hover:text-white" />}
                                                {cat === 'Animation' && <FilmIcon size={14} className="text-gray-500 group-hover:text-white" />}
                                                {cat === 'Texture' && <PaletteIcon size={14} className="text-gray-500 group-hover:text-white" />}
                                                {cat === 'Audio' && <MusicIcon size={14} className="text-gray-500 group-hover:text-white" />}
                                                <span className={`text-sm flex-1 ${isLoading || animationUnavailable ? 'text-ink-2' : 'text-gray-300 group-hover:text-white'}`}>{cat}</span>
                                                {cat === 'Animation' && (
                                                    <span className="max-w-24 text-right break-words text-2xs text-ink-2">
                                                        {animationTargetName ? `→ ${animationTargetName}` : 'Select skeletal model'}
                                                    </span>
                                                )}
                                                </button>
                                            );
                                        })}
                                </div>
                            )}
                            {IMPORT_CATEGORIES.map(cat => (
                                <input
                                    key={cat}
                                    ref={(element) => {
                                        if (element) inputs.current[cat] = element;
                                        else delete inputs.current[cat];
                                    }}
                                    type="file"
                                    accept={acceptFor(cat)}
                                    multiple
                                    className="hidden"
                                    aria-hidden="true"
                                    tabIndex={-1}
                                    onChange={(event) => handleFileSelect(event, cat)}
                                    disabled={isLoading || (cat === 'Animation' && !animationTargetName)}
                                />
                            ))}
                        </div>

                        <button
                            type="button"
                            onClick={onCreateFolder}
                            title="New folder in the open folder"
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-bold bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 transition-colors shrink-0"
                        >
                            <FolderPlusIcon size={14} /> Folder
                        </button>

                        <div className="flex bg-gray-900 rounded p-0.5 border border-gray-700 overflow-x-auto custom-scrollbar">
                            {(['All', 'Character', 'Prop', 'Environment', 'Weapon', 'Animation', 'Texture', 'Audio'] as const).map(f => (
                                <button
                                    key={f}
                                    aria-pressed={filter === f}
                                    onClick={() => onFilterChange(f)}
                                    className={`px-3 py-1 text-2xs rounded font-medium transition-colors whitespace-nowrap ${filter === f ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-gray-200'}`}
                                >
                                    {f}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {activeTab === 'blueprints' && (
                    <div className="flex items-center gap-2">
                        {!hasPlayerCharacter && (
                            <button
                                onClick={() => onAddBlueprint('Player Character')}
                                disabled={isCreatingPlayerBlueprint}
                                className="flex items-center gap-2 px-3 py-1.5 rounded text-xs font-bold bg-blue-600 hover:bg-blue-500 text-accent-ink shadow transition-all"
                            >
                                <ShieldIcon size={14} /> New Character
                            </button>
                        )}
                        <button
                            onClick={() => onAddBlueprint('Enemy Controller')}
                            className="flex items-center gap-2 px-3 py-1.5 rounded text-xs font-bold bg-red-600 hover:bg-red-500 text-white shadow transition-all"
                        >
                            <SkullIcon size={14} /> New Enemy
                        </button>
                    </div>
                )}
            </div>

            {/* Search Bar */}
            <div className="relative shrink-0 ml-4">
                <SearchIcon size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                    ref={searchInputRef}
                    type="text"
                    aria-label={activeTab === 'models' ? 'Search library' : 'Search blueprints'}
                    placeholder="Search..."
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    className="bg-gray-950/50 border border-gray-700 rounded-full py-1 pl-8 pr-8 text-xs text-gray-300 placeholder-ink-2 focus:outline-none focus:border-blue-400 w-48 transition-all focus:w-64"
                />
                {searchQuery !== '' && (
                    <button
                        type="button"
                        aria-label="Clear search field"
                        title="Clear search"
                        onClick={() => { onSearchChange(''); searchInputRef.current?.focus(); }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 px-1 rounded text-ink-2 hover:text-white focus-visible:ring-1 focus-visible:ring-blue-400"
                    >
                        ×
                    </button>
                )}
            </div>
        </div>
    );
};
