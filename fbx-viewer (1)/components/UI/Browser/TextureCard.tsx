
import React, { useState } from 'react';
import { ExpandIcon, PaletteIcon, TrashIcon } from '../Icons';
import { TextureData } from '../../../types';

interface TextureCardProps {
    texture: TextureData;
    onDelete: () => void;
    /** Replaces the name label while the asset is being renamed. */
    nameEditor?: React.ReactNode;
    onRenameRequest?: () => void;
}

export const TextureCard: React.FC<TextureCardProps> = ({ texture, onDelete, nameEditor, onRenameRequest }) => {
    const [showPreview, setShowPreview] = useState(false);
    return (
        <div className="group relative flex flex-col gap-1 cursor-pointer">
            <div className="texture-preview-surface aspect-square bg-gray-800 rounded-md border border-gray-700 overflow-hidden group-hover:border-white transition-all shadow-sm relative">
                
                {/* Texture Image */}
                <div className="texture-preview-surface w-full h-full">
                    <img
                        src={texture.url}
                        alt={texture.name}
                        className="w-full h-full object-contain"
                    />
                </div>

                {/* Type Badge */}
                <div className="absolute top-1 right-1 p-1 bg-gray-900/80 rounded text-gray-400">
                    <PaletteIcon size={10} />
                </div>

                {/* Resolution Badge */}
                <div className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/60 rounded text-2xs text-gray-300 font-mono">
                    {texture.dimensions.width}x{texture.dimensions.height}
                </div>

                {/* Actions Overlay */}
                <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
                    <button
                        type="button"
                        aria-label={`Preview ${texture.name}`}
                        onClick={(e) => { e.stopPropagation(); setShowPreview(true); }}
                        className="p-2 bg-gray-700 hover:bg-gray-600 text-white rounded-full transition-colors"
                        title="View Full Size"
                    >
                        <ExpandIcon size={14} />
                    </button>
                    <button
                        type="button"
                        aria-label={`Delete ${texture.name}`}
                        onClick={(e) => { e.stopPropagation(); onDelete(); }}
                        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white p-2 bg-red-600 hover:bg-red-500 text-white rounded-full transition-colors"
                        title="Delete Texture"
                    >
                        <TrashIcon size={14} />
                    </button>
                </div>
            </div>
            {nameEditor ?? (
                <span onDoubleClick={onRenameRequest} title={texture.name} className="text-2xs truncate px-0.5 text-center text-gray-400 group-hover:text-white">
                    {texture.name}
                </span>
            )}
            {showPreview && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-8" role="dialog" aria-label={`${texture.name} preview`} onClick={() => setShowPreview(false)}>
                    <div className="texture-preview-surface relative max-w-3xl max-h-full rounded border border-gray-600 p-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
                        <button type="button" aria-label="Close preview" className="absolute right-2 top-2 rounded bg-gray-900/90 px-2 py-1 text-xs text-white" onClick={() => setShowPreview(false)}>Close</button>
                        <img src={texture.url} alt={texture.name} className="max-h-[75vh] max-w-[80vw] object-contain" />
                    </div>
                </div>
            )}
        </div>
    );
};
