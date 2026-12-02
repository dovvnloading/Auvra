import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AUDIO_BUSES, type AudioBus } from '../runtime/audioMixer';
import { applyBindingOverrides, DEFAULT_INPUT_MAP, describeBinding, type InputBinding } from '../runtime/input';
import { usePlayerOptions, type PlayerOptionsStore } from '../runtime/playerOptions';
import { uiActionLabelKey, useLocale, useTranslation, useUiText, type BuiltinUiKey } from '../runtime/localization';

const BUS_LABEL_KEYS: Record<AudioBus, BuiltinUiKey> = {
    master: 'ui.options.volume.master',
    music: 'ui.options.volume.music',
    sfx: 'ui.options.volume.sfx',
    ui: 'ui.options.volume.ui',
};

/** Player-facing options: look, audio buses and key rebinding. Changes save immediately. */
export const OptionsMenu: React.FC<{ store: PlayerOptionsStore; onClose: () => void }> = ({ store, onClose }) => {
    const options = usePlayerOptions(store);
    const { locale, locales, setLocale } = useLocale();
    const text = useUiText();
    const translate = useTranslation();
    const [listening, setListening] = useState<string | null>(null);
    const captureId = useId();
    const captureRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const actions = applyBindingOverrides(DEFAULT_INPUT_MAP, options.bindings);

    const finishCapture = useCallback(() => {
        setListening(null);
        triggerRef.current?.focus();
    }, []);

    // Only an accepted input writes the store. Read the latest options at acceptance so
    // other settings or existing overrides are not lost while the capture area is open.
    const assign = useCallback((binding: InputBinding) => {
        if (!listening) return;
        const { bindings } = store.get();
        const action = applyBindingOverrides(DEFAULT_INPUT_MAP, bindings).find(item => item.name === listening);
        if (!action) return;
        const keep = action.bindings.filter(item => item.device === 'gamepad' || item.device === 'gamepadAxis');
        store.update({ bindings: { ...bindings, [listening]: [binding, ...keep] } });
        finishCapture();
    }, [listening, store, finishCapture]);

    useEffect(() => {
        if (listening) captureRef.current?.focus();
    }, [listening]);

    useEffect(() => {
        if (!listening) return;
        const onKey = (event: KeyboardEvent) => {
            const cancel = event.code === 'Escape' || event.key === 'Escape';
            // Escape cancels even after moving focus elsewhere. All other keys belong
            // to the focused control, and Tab must remain available for navigation.
            if (!cancel && (event.target !== captureRef.current || event.code === 'Tab' || event.key === 'Tab')) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (cancel) { finishCapture(); return; }
            if (!event.repeat && event.code && event.code !== 'Unidentified') {
                assign({ device: 'keyboard', code: event.code });
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [listening, assign, finishCapture]);

    // Keep the capture surface mounted for the full mouse gesture; commit on click
    // (primary) or auxclick (other buttons), not on press. Cancel and other controls
    // are outside this surface, so interacting with them never captures a mouse button.
    const consumeMouse = (event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
    };
    const acceptMouse = (event: React.MouseEvent) => {
        consumeMouse(event);
        assign({ device: 'mouse', button: event.button });
    };

    return (
        <div className="absolute inset-0 z-[70] flex items-center justify-center bg-black/85 text-white">
            <div className="w-[min(560px,92vw)] max-h-[88vh] overflow-y-auto rounded-lg bg-neutral-900 p-6 space-y-6">
                <div className="flex items-center justify-between">
                    <h2 className="text-2xl font-bold">{text('ui.options')}</h2>
                    <button onClick={() => { setListening(null); onClose(); }} className="px-4 py-1.5 rounded bg-white/10 hover:bg-white/20 text-sm">{text('ui.options.back')}</button>
                </div>

                <section className="space-y-3">
                    <h3 className="text-xs uppercase tracking-wider text-white/50">{text('ui.options.look')}</h3>
                    <label className="flex items-center justify-between gap-4 text-sm">
                        {text('ui.options.mouseSensitivity')}
                        <input type="range" min={0.0005} max={0.01} step={0.0005} value={options.mouseSensitivity}
                            onChange={event => store.update({ mouseSensitivity: Number(event.target.value) })} className="w-48" />
                    </label>
                    <label className="flex items-center justify-between gap-4 text-sm">
                        {text('ui.options.invertY')}
                        <input type="checkbox" checked={options.invertY} onChange={event => store.update({ invertY: event.target.checked })} />
                    </label>
                </section>

                {locales.length > 1 && (
                    <section className="space-y-3">
                        <h3 className="text-xs uppercase tracking-wider text-white/50">{text('ui.options.language')}</h3>
                        <label className="flex items-center justify-between gap-4 text-sm">
                            {text('ui.options.textLanguage')}
                            <select value={locale} onChange={event => setLocale(event.target.value)} className="w-48 rounded bg-white/10 px-2 py-1">
                                {locales.map(code => <option key={code} value={code} className="bg-gray-900">{code}</option>)}
                            </select>
                        </label>
                    </section>
                )}

                <section className="space-y-3">
                    <h3 className="text-xs uppercase tracking-wider text-white/50">{text('ui.options.audio')}</h3>
                    {AUDIO_BUSES.map(bus => (
                        <label key={bus} className="flex items-center justify-between gap-4 text-sm">
                            {text(BUS_LABEL_KEYS[bus])}
                            <span className="flex items-center gap-3">
                                <input type="range" min={0} max={1} step={0.05} value={options.volumes[bus]}
                                    onChange={event => store.update({ volumes: { ...options.volumes, [bus]: Number(event.target.value) } })} className="w-48" />
                                <span className="w-10 text-right text-white/60">{Math.round(options.volumes[bus] * 100)}%</span>
                            </span>
                        </label>
                    ))}
                </section>

                <section className="space-y-2">
                    <h3 className="text-xs uppercase tracking-wider text-white/50">{text('ui.options.controls')}</h3>
                    {actions.map(action => {
                        const label = translate(uiActionLabelKey(action.name), undefined, action.label);
                        const active = listening === action.name;
                        return (
                            <div key={action.name} className="space-y-2">
                                <div className="flex items-center justify-between gap-4 text-sm">
                                    <span>{label}</span>
                                    <span className="flex items-center gap-2">
                                        <span className="text-white/60">{action.bindings.map(describeBinding).join(', ')}</span>
                                        <button
                                            type="button"
                                            aria-label={text('ui.options.rebindAction', { action: label })}
                                            aria-expanded={active}
                                            aria-controls={active ? captureId : undefined}
                                            onClick={event => {
                                                if (active) { finishCapture(); return; }
                                                triggerRef.current = event.currentTarget;
                                                setListening(action.name);
                                            }}
                                            className="px-3 py-1 rounded bg-white/10 hover:bg-white/20 text-xs min-w-24">
                                            {text('ui.options.rebind')}
                                        </button>
                                    </span>
                                </div>
                                {active && (
                                    <div id={captureId} className="rounded border border-white/30 bg-white/5 p-3 space-y-2">
                                        <div
                                            ref={captureRef}
                                            role="group"
                                            aria-label={text('ui.options.captureAction', { action: label })}
                                            aria-describedby={captureId + '-instructions'}
                                            tabIndex={0}
                                            onMouseDown={consumeMouse}
                                            onMouseUp={consumeMouse}
                                            onClick={acceptMouse}
                                            onAuxClick={acceptMouse}
                                            onContextMenu={consumeMouse}
                                            className="cursor-crosshair rounded border border-dashed border-white/40 p-3 text-sm text-white outline-none hover:bg-white/10 focus:ring-2 focus:ring-white/80">
                                            <span id={captureId + '-instructions'}>{text('ui.options.captureInstructions')}</span>
                                        </div>
                                        <button type="button" onClick={finishCapture}
                                            className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/20 text-sm focus-visible:ring-2 focus-visible:ring-white/80">
                                            {text('ui.options.cancelRebind')}
                                        </button>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    <button onClick={() => { setListening(null); store.update({ bindings: {} }); }} className="mt-2 text-xs text-white/60 hover:text-white">{text('ui.options.resetControls')}</button>
                </section>
            </div>
        </div>
    );
};
