import React from 'react';
import { ComponentsIcon, EyeOffIcon, FilmIcon, ImageIcon, LayersIcon, PaperclipIcon, UnlinkIcon, UserIcon } from '../Icons';
import { useScene } from '../../../context/SceneContext';
import { viewerModel } from '../../../utils/viewerModel';

const actionClass = 'shrink-0 rounded p-1 text-gray-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue-400 hover:text-white';

export const HierarchyPanel: React.FC = () => {
    const { models, attachments, selectedModelId, selectModel, removeFromScene, removeAttachment } = useScene();

    // The viewer shows one placed model; the hierarchy lists that one and its attachments.
    const shown = viewerModel(models, selectedModelId);
    const modelAttachments = shown ? attachments.filter(attachment => attachment.parentModelId === shown.id) : [];

    return (
        <div className="min-w-0 p-2 space-y-1">
            <div className="flex items-center gap-1 text-xs text-gray-500 font-mono px-2 py-1">
                <LayersIcon size={12} />
                <span>Scene Root</span>
            </div>

            {!shown ? (
                <div className="text-center py-10 opacity-50">
                    <p className="text-xs text-gray-500">Scene is empty.</p>
                    <p className="text-2xs text-gray-600 mt-2">Add assets from the Library below.</p>
                </div>
            ) : (
                <div key={shown.id} className="min-w-0 select-none">
                    {/* Attachments are always listed; do not imply an expand/collapse action. */}
                    <div className={`group flex min-w-0 items-center gap-1 rounded pr-2 transition-colors
                        ${selectedModelId === shown.id ? 'bg-gray-800 text-white' : 'text-gray-400 hover:bg-gray-800 hover:text-gray-200'}`}>
                        <button
                            type="button"
                            aria-label={`Select ${shown.name}`}
                            aria-pressed={selectedModelId === shown.id}
                            onClick={() => selectModel(shown.id)}
                            className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue-400"
                            title={shown.name}
                        >
                            <span className="shrink-0 text-gray-500" aria-hidden="true">
                                {shown.category === 'Character' ? <UserIcon size={14} /> :
                                    shown.category === 'Environment' ? <ImageIcon size={14} /> :
                                    shown.category === 'Animation' ? <FilmIcon size={14} /> :
                                    <ComponentsIcon size={14} />}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-xs">{shown.name}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => removeFromScene(shown.id)}
                            className={actionClass}
                            aria-label={`Remove ${shown.name} from Scene (Keep in Library)`}
                            title={`Remove ${shown.name} from Scene (Keep in Library)`}
                        >
                            <EyeOffIcon size={12} />
                        </button>
                    </div>

                    {modelAttachments.length > 0 && (
                        <ul aria-label={`Attachments of ${shown.name}`} className="min-w-0 border-l border-gray-800 ml-3 mt-1 pl-3 space-y-0.5">
                            {modelAttachments.map(att => (
                                <li key={att.id} className="group flex min-w-0 items-center gap-2 rounded px-2 py-1 text-gray-500 hover:bg-gray-800/50 hover:text-gray-300">
                                    <span className="shrink-0" aria-hidden="true"><PaperclipIcon size={10} className="-scale-y-100" /></span>
                                    <span className="min-w-0 flex-1 truncate text-2xs" title={att.name}>{att.name}</span>
                                    <span className="min-w-0 max-w-[40%] truncate rounded bg-gray-900 px-1 text-2xs text-gray-400" title={att.boneName}>{att.boneName}</span>
                                    <button
                                        type="button"
                                        onClick={() => removeAttachment(att.id)}
                                        className={actionClass}
                                        aria-label={`Detach ${att.name} from ${shown.name}`}
                                        title={`Detach ${att.name} from ${shown.name}`}
                                    >
                                        <UnlinkIcon size={12} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
};
