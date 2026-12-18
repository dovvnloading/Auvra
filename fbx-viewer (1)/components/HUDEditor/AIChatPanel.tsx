import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SendIcon, SparklesIcon, WarningIcon } from '../UI/Icons';
import { HUDElement } from './types';
import { hostProviderService, CommandProposal, describeProviderFailure } from '../../services/HostProviderService';
import { AiRouteBar } from '../Settings/AiRouteBar';
import { Button, IconButton, Spinner, TextArea } from '../UI/kit';
import { Select } from '../UI/Select';

/** A proposal's effect on the HUD, to show on the canvas before anything is applied. */
export interface HUDProposalPreview {
    changed: HUDElement[];
    removed: string[];
}

interface AIChatPanelProps {
    /** The owning HUD has not been read successfully; do not submit or mutate it. */
    disabled?: boolean;
    elements: HUDElement[];
    selectedElementId: string | null;
    onUpdateElement: (id: string, updates: Partial<HUDElement>) => void;
    onAgentCreate: (type: string, overrides: Partial<HUDElement>) => void;
    onSelectElement: (id: string | null) => void;
    onRefresh: () => void;
    /** What the proposal under review would do, or null with none. */
    onPreviewChange?: (preview: HUDProposalPreview | null) => void;
    /**
     * The conversation, kept by the owner so it outlives this panel (switching
     * to Properties unmounts it). Without one the panel keeps its own.
     */
    conversation?: HUDAIConversation;
    onConversationChange?: HUDAIConversationUpdate;
}

interface ChatMessage {
    role: 'user' | 'assistant';
    text: string;
}

interface ProposalState { proposal: CommandProposal; jobId: string; }

const INTRODUCTION = 'Describe what you want on the HUD. You will see it on the canvas before anything changes.';

/**
 * What the AI Coder keeps between visits: the chat, a proposal still waiting
 * for Apply or Reject, and the Undo for the last applied change.
 */
export interface HUDAIConversation {
    input: string;
    messages: ChatMessage[];
    proposalState: ProposalState | null;
    approvedTransactionId: string | null;
    working: boolean;
    proposalError: string | null;
}

export type HUDAIConversationUpdate = (change: (current: HUDAIConversation) => HUDAIConversation) => void;

export const createHUDAIConversation = (): HUDAIConversation => ({
    input: '',
    messages: [{ role: 'assistant', text: INTRODUCTION }],
    proposalState: null,
    approvedTransactionId: null,
    working: false,
    proposalError: null,
});

/**
 * One conversation per `key` (the project and HUD document). A request still
 * running when the key changes cannot write into the new conversation: its
 * updates are dropped, so a reply never lands in another project.
 */
export const useHUDAIConversation = (key: string): [HUDAIConversation, HUDAIConversationUpdate] => {
    const [state, setState] = useState(() => ({ key, value: createHUDAIConversation() }));
    const keyRef = useRef(key);
    keyRef.current = key;
    const fresh = useMemo(() => createHUDAIConversation(), [key]);
    const update = useCallback<HUDAIConversationUpdate>((change) => setState((previous) => {
        if (keyRef.current !== key) return previous;
        return { key, value: change(previous.key === key ? previous.value : createHUDAIConversation()) };
    }), [key]);
    return [state.key === key ? state.value : fresh, update];
};

const CHANGE_WORDS: Record<string, string> = { create: 'Add', update: 'Change', delete: 'Remove' };

/** The host's line about one change, as a person would say it. */
export const describeHudChange = (summary: string): string => {
    const match = /^(create|update|delete) HUD element (.+)$/.exec(summary);
    return match ? `${CHANGE_WORDS[match[1]]} ${match[2]}` : summary;
};

const proposalPreview = (proposal: CommandProposal): HUDProposalPreview | null => {
    const preview = proposal.preview as { changed?: unknown; removed?: unknown } | undefined;
    if (!preview || !Array.isArray(preview.changed) || !Array.isArray(preview.removed)) return null;
    return { changed: preview.changed as HUDElement[], removed: preview.removed as string[] };
};

const proposalLines = (proposal: CommandProposal): string[] => (Array.isArray(proposal.diff) ? proposal.diff : [])
    .map((item) => (item && typeof (item as { summary?: unknown }).summary === 'string' ? describeHudChange((item as { summary: string }).summary) : ''))
    .filter(Boolean);

export const AIChatPanel: React.FC<AIChatPanelProps> = ({
    disabled = false,
    elements,
    selectedElementId,
    onSelectElement,
    onRefresh,
    onPreviewChange,
    conversation: ownedConversation,
    onConversationChange,
}) => {
    const [localConversation, updateLocalConversation] = useHUDAIConversation('local');
    const conversation = ownedConversation ?? localConversation;
    const update = onConversationChange ?? updateLocalConversation;
    const { input, messages, proposalState, approvedTransactionId, working, proposalError } = conversation;
    const patch = (values: Partial<HUDAIConversation>) => update((current) => ({ ...current, ...values }));
    const [activeContextId, setActiveContextId] = useState<string>('create');
    const messagesEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setActiveContextId(selectedElementId || 'create');
    }, [selectedElementId]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, working]);

    useEffect(() => {
        onPreviewChange?.(proposalState ? proposalPreview(proposalState.proposal) : null);
    }, [onPreviewChange, proposalState]);
    useEffect(() => () => onPreviewChange?.(null), [onPreviewChange]);

    const say = (text: string) => update((current) => ({ ...current, messages: [...current.messages, { role: 'assistant', text }] }));

    const submit = async () => {
        const request = input.trim();
        // A proposal waiting for review is never dropped by a new request: it
        // has to be applied or rejected first. The Undo for the last applied
        // change stays until a newer change is applied or it is used.
        if (disabled || !request || working || proposalState) return;

        update((current) => ({
            ...current,
            working: true,
            proposalError: null,
            input: '',
            messages: [...current.messages, { role: 'user', text: request }],
        }));
        try {
            const job = await hostProviderService.submitInference({
                capability: 'commands',
                input: request,
                ...(activeContextId === 'create' ? {} : { targetElementId: activeContextId }),
                consent: 'explicit',
            });
            const completed = await hostProviderService.waitForJob(job);
            if (completed.status !== 'succeeded') throw new Error(completed.error?.message || 'The model could not work this out.');
            const proposal = await hostProviderService.previewCommand({ jobId: completed.jobId });
            patch({ proposalState: { proposal, jobId: completed.jobId } });
            say(proposal.summary || 'Here it is, for you to look over. Nothing has changed yet.');
        } catch (cause) {
            patch({ proposalError: describeProviderFailure(cause instanceof Error ? cause.message : undefined) || 'The model could not work this out.' });
            say('Nothing was changed.');
        } finally { patch({ working: false }); }
    };

    const approveProposal = async () => {
        if (disabled || !proposalState || working) return;
        patch({ working: true, proposalError: null });
        try {
            const result = await hostProviderService.approveCommand({ proposalId: proposalState.proposal.proposalId });
            const transactionId = result && typeof result === 'object' && typeof (result as { transactionId?: unknown }).transactionId === 'string' ? (result as { transactionId: string }).transactionId : null;
            say('Applied.');
            patch({ approvedTransactionId: transactionId, proposalState: null });
            onRefresh();
        } catch (cause) { patch({ proposalError: cause instanceof Error ? cause.message : 'This could not be applied.' }); }
        finally { patch({ working: false }); }
    };

    const rejectProposal = () => {
        patch({ proposalState: null, proposalError: null });
        say('Left as it was.');
    };

    const undoApprovedProposal = async () => {
        if (disabled || !approvedTransactionId || working) return;
        patch({ working: true, proposalError: null });
        try {
            await hostProviderService.undoCommand({ transactionId: approvedTransactionId });
            say('Undone.');
            patch({ approvedTransactionId: null });
            onRefresh();
        } catch (cause) { patch({ proposalError: cause instanceof Error ? cause.message : 'This can no longer be undone.' }); }
        finally { patch({ working: false }); }
    };

    const lines = proposalState ? proposalLines(proposalState.proposal) : [];
    const contextOptions = [
        { value: 'create', label: 'Something new' },
        ...elements.map((element) => ({ value: element.id, label: element.name })),
    ];

    return (
        <div className="flex h-full flex-col bg-panel">
            <div className="shrink-0 space-y-1.5 border-b border-line p-2">
                <AiRouteBar capability="commands" label="HUD model" />
                <div className="flex items-center gap-2">
                    <span className="shrink-0 text-2xs text-ink-3">Working on</span>
                    <Select
                        className="min-w-0 flex-1"
                        placeholder="What the change is about"
                        value={activeContextId}
                        options={contextOptions}
                        onChange={(value: string) => {
                            setActiveContextId(value);
                            onSelectElement(value === 'create' ? null : value);
                        }}
                    />
                </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                {messages.map((message, index) => (
                    message.role === 'user' ? (
                        <div key={index} className="selectable ml-6 rounded bg-raised px-2 py-1.5 text-xs leading-[18px] text-ink">{message.text}</div>
                    ) : (
                        <div key={index} className="selectable flex gap-2 text-xs leading-[18px] text-ink-2">
                            <SparklesIcon size={12} className="mt-[3px] shrink-0 text-ink-3" />
                            <span className="min-w-0">{message.text}</span>
                        </div>
                    )
                ))}
                {working && !proposalState && <div className="flex items-center gap-2 text-xs text-ink-3"><Spinner className="text-accent" /> Working it out</div>}
                <div ref={messagesEndRef} />
            </div>

            {proposalState && (
                <div className="shrink-0 space-y-1.5 border-t border-line p-2">
                    <div className="text-2xs text-ink-3">
                        {proposalPreview(proposalState.proposal) ? 'Dashed on the canvas. Nothing has changed yet.' : 'Nothing has changed yet.'}
                    </div>
                    <div className="text-2xs text-ink-3">Apply or reject it before asking for something else.</div>
                    {lines.length > 0 && (
                        <ul className="selectable max-h-24 space-y-0.5 overflow-y-auto text-xs text-ink">
                            {lines.map((line, index) => <li key={index}>{line}</li>)}
                        </ul>
                    )}
                    <div className="flex justify-end gap-1.5 pt-0.5">
                        <Button variant="ghost" disabled={working} onClick={rejectProposal}>Reject</Button>
                        <Button variant="primary" disabled={disabled || working} onClick={() => void approveProposal()}>Apply</Button>
                    </div>
                </div>
            )}
            {approvedTransactionId && !proposalState && (
                <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-3 py-1.5">
                    <span className="text-2xs text-ink-3">Applied to the HUD.</span>
                    <Button size="sm" disabled={disabled || working} onClick={() => void undoApprovedProposal()}>Undo</Button>
                </div>
            )}
            {proposalError && (
                <div role="alert" className="flex shrink-0 items-start gap-2 border-t border-line bg-bad/10 px-3 py-1.5 text-2xs text-ink">
                    <WarningIcon size={13} className="mt-px shrink-0 text-bad" />
                    <span className="selectable min-w-0">{proposalError}</span>
                </div>
            )}

            <form
                onSubmit={(event) => { event.preventDefault(); void submit(); }}
                className="flex shrink-0 items-end gap-1.5 border-t border-line p-2"
            >
                <TextArea
                    value={input}
                    disabled={disabled}
                    onChange={(event) => patch({ input: event.target.value })}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submit(); }
                    }}
                    aria-label="Describe the change"
                    placeholder={activeContextId === 'create' ? 'What should be added?' : 'What should change?'}
                    className="h-[52px] flex-1"
                />
                <IconButton type="submit" label="Send" size="md" disabled={disabled || !input.trim() || working || Boolean(proposalState)} className="!text-accent disabled:!text-ink-3"><SendIcon size={14} /></IconButton>
            </form>
        </div>
    );
};
