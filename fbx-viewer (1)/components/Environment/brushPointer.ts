/** A normal release completes a gesture; interruption finalizes edits already made but must not
 * perform release-only actions (such as copying a terrain rectangle). */
export type BrushStrokeEnd = 'released' | 'interrupted';

/** One pointer owns a continuous viewport brush stroke. No capture is taken here: R3F and the
 * browser may use their own capture. Listen in capture phase so a release outside the canvas or a
 * cancellation consumed by another control still ends the stroke. */
export const trackBrushPointer = (onEnd: (reason: BrushStrokeEnd) => void, target: Window = window) => {
    let owner: number | null = null;
    let disposed = false;
    const finish = (reason: BrushStrokeEnd) => {
        if (owner === null) return;
        // Release ownership before committing: subsequent terminal events are harmless.
        owner = null;
        onEnd(reason);
    };
    const owns = (pointerId: number) => owner !== null && owner === pointerId;
    const release = (event: PointerEvent) => { if (owns(event.pointerId)) finish('released'); };
    const interrupt = (event: PointerEvent) => { if (owns(event.pointerId)) finish('interrupted'); };
    const blur = () => finish('interrupted');

    target.addEventListener('pointerup', release, true);
    target.addEventListener('pointercancel', interrupt, true);
    target.addEventListener('lostpointercapture', interrupt, true);
    target.addEventListener('blur', blur);
    return {
        get active() { return owner !== null; },
        owns,
        begin(pointerId: number): boolean {
            if (disposed || owner !== null) return false;
            owner = pointerId;
            return true;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            target.removeEventListener('pointerup', release, true);
            target.removeEventListener('pointercancel', interrupt, true);
            target.removeEventListener('lostpointercapture', interrupt, true);
            target.removeEventListener('blur', blur);
            finish('interrupted');
        },
    };
};
