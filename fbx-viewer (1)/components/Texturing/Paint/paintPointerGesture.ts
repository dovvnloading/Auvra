/** One pointer owns a paint gesture, including its continuing particle frame, for the whole set. */
interface CapturedGesture {
    element: HTMLElement;
    pointerId: number;
    finish: (commit: boolean) => void;
    frame: number | null;
    stroke: boolean;
}

/**
 * Shared by both viewports of a Paint session. The owner is cleared before releasing capture
 * or invoking completion: lostpointercapture may follow pointerup, or be dispatched reentrantly.
 */
export class PaintPointerGesture {
    private active: CapturedGesture | null = null;
    private closed = false;
    private finishing = false;

    get hasStroke(): boolean { return this.active?.stroke === true; }

    begin(element: HTMLElement, pointerId: number, finish: (commit: boolean) => void, start: () => void): void {
        if (this.closed || this.finishing || this.active) return;
        // Without capture there is no guarantee of seeing the gesture's end outside this view.
        try { element.setPointerCapture(pointerId); } catch { return; }
        this.active = { element, pointerId, finish, frame: null, stroke: false };
        try {
            start();
        } catch (error) {
            this.cancel(element);
            throw error;
        }
    }

    owns(element: HTMLElement, pointerId: number): boolean {
        return this.active?.element === element && this.active.pointerId === pointerId;
    }

    markStroke(element: HTMLElement): void {
        if (this.active?.element === element) this.active.stroke = true;
    }

    animate(element: HTMLElement, advance: () => void): void {
        const active = this.active;
        if (!active || active.element !== element || active.frame !== null) return;
        const tick = () => {
            // Even a callback already queued before cancellation cannot stamp another stroke.
            if (this.active !== active) return;
            active.frame = null;
            try {
                advance();
            } catch (error) {
                if (this.active === active) this.cancel(element);
                throw error;
            }
            if (this.active === active) active.frame = requestAnimationFrame(tick);
        };
        active.frame = requestAnimationFrame(tick);
    }

    end(element: HTMLElement, pointerId: number, commit: boolean): void {
        const active = this.active;
        if (active?.element === element && active.pointerId === pointerId) this.complete(active, commit);
    }

    cancel(element?: HTMLElement): void {
        const active = this.active;
        if (active && (!element || active.element === element)) this.complete(active, false);
    }

    cancelStroke(): void {
        if (this.hasStroke) this.cancel();
    }

    dispose(): void {
        this.closed = true;
        this.cancel();
    }

    private complete(active: CapturedGesture, commit: boolean): void {
        this.active = null;
        this.finishing = true;
        if (active.frame !== null) cancelAnimationFrame(active.frame);
        try {
            active.finish(commit);
        } finally {
            // Capture can already have been lost; releasing it again is harmless if the OS
            // has canceled the pointer, but must not prevent the gesture's cleanup.
            try {
                if (active.element.hasPointerCapture(active.pointerId)) active.element.releasePointerCapture(active.pointerId);
            } catch { /* pointer no longer active */ }
            this.finishing = false;
        }
    }
}
