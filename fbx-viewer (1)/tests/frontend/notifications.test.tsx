import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_NOTIFICATIONS, NOTIFICATION_DURATION, NotificationProvider, useNotification } from '../../context/NotificationContext';
import { NotificationContainer } from '../../components/UI/NotificationSystem';

let api: ReturnType<typeof useNotification>;
const Capture = () => {
    api = useNotification();
    return null;
};

const mount = () => render(
    <NotificationProvider>
        <Capture />
        <NotificationContainer />
    </NotificationProvider>,
);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('notifications', () => {
    it('lets routine messages go after their time but keeps an error until it is dismissed', () => {
        mount();
        act(() => {
            api.addNotification({ type: 'success', message: 'Saved the level.' });
            api.addNotification({ type: 'error', message: 'The model could not be imported: bad header.' });
        });
        act(() => { vi.advanceTimersByTime(NOTIFICATION_DURATION + 1); });
        expect(screen.queryByText('Saved the level.')).toBeNull();
        expect(screen.getByText('The model could not be imported: bad header.')).toBeInTheDocument();
        act(() => { vi.advanceTimersByTime(60_000); });
        expect(screen.getByText('The model could not be imported: bad header.')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
        expect(screen.queryByText('The model could not be imported: bad header.')).toBeNull();
    });

    it('says an error at once and other messages politely, and names its dismiss buttons', () => {
        mount();
        act(() => {
            api.addNotification({ type: 'info', message: 'Rebuilding lighting.' });
            api.addNotification({ type: 'error', message: 'Saving failed.' });
        });
        expect(screen.getByRole('alert')).toHaveTextContent('Saving failed.');
        expect(screen.getByRole('status')).toHaveTextContent('Rebuilding lighting.');
        expect(screen.getAllByRole('button', { name: 'Dismiss' })).toHaveLength(2);
        expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument();
    });

    it('keeps work under way, then counts down from when it finishes; work that fails stays', () => {
        mount();
        let done = '';
        let failed = '';
        act(() => {
            done = api.addNotification({ type: 'loading', message: 'Importing…', progress: 10 });
            failed = api.addNotification({ type: 'loading', message: 'Baking…' });
        });
        expect(screen.getAllByRole('progressbar')[0]).toHaveAttribute('aria-valuenow', '10');
        act(() => { vi.advanceTimersByTime(NOTIFICATION_DURATION * 3); });
        expect(screen.getByText('Importing…')).toBeInTheDocument();

        act(() => {
            api.updateNotification(done, { type: 'success', message: 'Imported.' });
            api.updateNotification(failed, { type: 'error', message: 'Baking failed.' });
        });
        act(() => { vi.advanceTimersByTime(NOTIFICATION_DURATION - 100); });
        expect(screen.getByText('Imported.')).toBeInTheDocument();
        act(() => { vi.advanceTimersByTime(200); });
        expect(screen.queryByText('Imported.')).toBeNull();
        act(() => { vi.advanceTimersByTime(60_000); });
        expect(screen.getByText('Baking failed.')).toBeInTheDocument();
    });

    it('keeps no more than its limit, dropping routine messages before errors', () => {
        mount();
        act(() => {
            api.addNotification({ type: 'error', message: 'First error.' });
            for (let index = 0; index < MAX_NOTIFICATIONS + 5; index += 1) {
                api.addNotification({ type: 'info', message: `Note ${index}`, duration: 600_000 });
            }
        });
        expect(screen.getAllByRole('button', { name: 'Dismiss' })).toHaveLength(MAX_NOTIFICATIONS);
        expect(screen.getByText('First error.')).toBeInTheDocument();
        expect(screen.queryByText('Note 0')).toBeNull();
        expect(screen.getByText(`Note ${MAX_NOTIFICATIONS + 4}`)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Dismiss all' }));
        expect(screen.queryAllByRole('button', { name: 'Dismiss' })).toHaveLength(0);
    });

    it('starts the time over when a message with the same id is sent again', () => {
        mount();
        act(() => { api.addNotification({ id: 'save', type: 'info', message: 'Saving…' }); });
        act(() => { vi.advanceTimersByTime(NOTIFICATION_DURATION - 500); });
        act(() => { api.addNotification({ id: 'save', type: 'info', message: 'Still saving…' }); });
        act(() => { vi.advanceTimersByTime(1000); });
        expect(screen.getByText('Still saving…')).toBeInTheDocument();
        expect(screen.queryByText('Saving…')).toBeNull();
    });
});
