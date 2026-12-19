
import React from 'react';
import { ComponentsIcon, EyeIcon, FilmIcon, ImageIcon, SwordsIcon, UserIcon } from '../Icons';
import { LoadedModelData, AssetCategory } from '../../../types';

interface ModelCardProps {
    model: LoadedModelData;
    onSelect: () => void;
    onPlaceInScene: () => void;
    /** Takes the model out of the Scene viewer. */
    onRemoveFromScene?: () => void;
    onHoverStart: (model: LoadedModelData) => void;
    onHoverEnd: () => void;
    /** Replaces the name label while the asset is being renamed. */
    nameEditor?: React.ReactNode;
    onRenameRequest?: () => void;
}

export const ModelCard: React.FC<ModelCardProps> = ({
    model,
    onSelect,
    onPlaceInScene,
    onRemoveFromScene,
    onHoverStart,
    onHoverEnd,
    nameEditor,
    onRenameRequest
}) => {
    // Helper to render correct icon
    const getIcon = (category: AssetCategory) => {
        switch (category) {
            case 'Character': return <UserIcon size={10} />;
            case 'Prop': return <ComponentsIcon size={10} />;
            case 'Environment': return <ImageIcon size={10} />;
            case 'Weapon': return <SwordsIcon size={10} />;
            case 'Animation': return <FilmIcon size={10} />;
            default: return <ComponentsIcon size={10} />;
        }
    };

    return (
        <div
            onMouseEnter={() => onHoverStart(model)}
            onMouseLeave={onHoverEnd}
            className="group relative flex flex-col gap-1 cursor-default"
        >
            <div className={`
                aspect-square bg-gray-800 rounded-md border overflow-hidden transition-all shadow-sm relative
                ${model.isPlacedInScene ? 'border-blue-500/50' : 'border-gray-700 group-hover:border-white'}
            `}>
                {model.thumbnail ? (
                    <img
                        src={model.thumbnail}
                        alt={model.name}
                        className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity grayscale"
                    />
                ) : (
                    <div className="w-full h-full flex items-center justify-center text-gray-600 group-hover:text-gray-500 transition-colors">
                        {model.category === 'Animation' ? <FilmIcon size={32} /> : <ComponentsIcon size={32} />}
                    </div>
                )}

                {/* Type Badge */}
                <div className="absolute top-1 right-1 p-1 bg-gray-900/80 rounded text-gray-400">
                    {getIcon(model.category)}
                </div>

                {/* In the viewer: the eye takes it out again */}
                {model.isPlacedInScene && (
                    <button
                        type="button"
                        aria-label={`Hide ${model.name} from the viewer`}
                        title="Shown in the viewer. Click to hide it."
                        onClick={(e) => { e.stopPropagation(); onRemoveFromScene?.(); }}
                        className="absolute top-1 left-1 z-10 p-1 bg-blue-900/80 rounded text-blue-400 border border-blue-800 hover:bg-blue-800 hover:text-white"
                    >
                        <EyeIcon size={10} />
                    </button>
                )}

                {/* Add To Scene Overlay (Hidden for Animations) */}
                {model.category !== 'Animation' && (
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
                        {!model.isPlacedInScene ? (
                            <button
                                type="button"
                                aria-label={`Add ${model.name} to the scene`}
                                onClick={(e) => { e.stopPropagation(); onPlaceInScene(); }}
                                className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 px-3 py-1.5 bg-white hover:bg-blue-500 hover:text-white text-black text-2xs font-bold rounded shadow-lg transition-all transform hover:scale-105"
                            >
                                Add to Scene
                            </button>
                        ) : (
                            <button
                                type="button"
                                aria-label={`Select ${model.name}`}
                                onClick={(e) => { e.stopPropagation(); onSelect(); }}
                                className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-accent-ink text-2xs font-bold rounded shadow-lg transition-all"
                            >
                                Select
                            </button>
                        )}
                    </div>
                )}
            </div>
            {nameEditor ?? (
                <span
                    onDoubleClick={onRenameRequest}
                    title={model.name}
                    className={`text-2xs truncate px-0.5 text-center ${model.isPlacedInScene ? 'text-blue-400 font-medium' : 'text-gray-400 group-hover:text-white'}`}
                >
                    {model.name}
                </span>
            )}
        </div>
    );
};
