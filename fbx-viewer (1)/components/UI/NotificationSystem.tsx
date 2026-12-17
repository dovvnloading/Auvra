
import React from 'react';
import { CheckIcon, CrossIcon, InfoIcon, SpinnerIcon, WarningIcon } from './Icons';
import { useNotification, Notification, NotificationType } from '../../context/NotificationContext';

const NOTIFICATION_COLORS: Record<NotificationType, string> = {
    info: 'bg-blue-600',
    success: 'bg-green-600',
    error: 'bg-red-600',
    loading: 'bg-blue-500'
};

const NOTIFICATION_ICONS: Record<NotificationType, React.ReactNode> = {
    info: <InfoIcon size={16} className="text-gray-300" />,
    success: <CheckIcon size={16} className="text-gray-300" />,
    error: <WarningIcon size={16} className="text-gray-300" />,
    loading: <SpinnerIcon size={16} className="text-blue-400 animate-spin" />
};

const TYPE_WORDS: Record<NotificationType, string> = {
    info: 'Info',
    success: 'Done',
    error: 'Error',
    loading: 'Working',
};

const Toast: React.FC<{ notification: Notification; onDismiss: (id: string) => void }> = ({ notification, onDismiss }) => {
    const progress = typeof notification.progress === 'number' ? Math.max(0, Math.min(100, notification.progress)) : null;
    return (
        // An error is said at once; anything else waits its turn. Progress moving is not said.
        <div
            role={notification.type === 'error' ? 'alert' : 'status'}
            aria-atomic="true"
            className="relative group w-80 animate-in slide-in-from-right-10 fade-in duration-300"
        >
            {/* Main Card */}
            <div className="flex bg-panel border border-[#050505] shadow-xl overflow-hidden min-h-[50px]">
                
                {/* Status Strip (Left) */}
                <div className={`w-1 shrink-0 ${NOTIFICATION_COLORS[notification.type]}`} />
                
                {/* Content */}
                <div className="flex-1 p-3 flex flex-col justify-center min-w-0">
                    <div className="flex items-start gap-3">
                        <div className="mt-0.5 shrink-0">
                            {NOTIFICATION_ICONS[notification.type]}
                        </div>
                        <div className="flex-1 min-w-0">
                            {/* Title / Type Label */}
                            <div className="text-2xs font-bold text-gray-500 mb-0.5">
                                {TYPE_WORDS[notification.type]}
                            </div>
                            {/* Message */}
                            <div className="selectable text-xs text-gray-200 font-medium leading-relaxed break-words">
                                {notification.message}
                            </div>
                        </div>
                    </div>

                    {/* Loading Progress Bar */}
                    {notification.type === 'loading' && (
                        <div
                            role="progressbar"
                            aria-label="Progress"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={progress ?? undefined}
                            className="mt-3 h-0.5 w-full bg-gray-800 rounded-full overflow-hidden"
                        >
                            {progress !== null ? (
                                <div
                                    className="h-full bg-blue-500 transition-all duration-300 ease-out"
                                    style={{ width: `${progress}%` }}
                                />
                            ) : (
                                <div className="h-full bg-blue-500 animate-progress-indeterminate"></div>
                            )}
                        </div>
                    )}
                </div>

                {/* Dismiss Button */}
                <button
                    type="button"
                    aria-label="Dismiss"
                    title="Dismiss"
                    onClick={() => onDismiss(notification.id)}
                    className="w-8 shrink-0 flex items-start justify-center pt-2 text-gray-600 hover:text-white transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-accent focus-visible:text-white"
                >
                    <CrossIcon size={14} />
                </button>
            </div>
        </div>
    );
};

export const NotificationContainer: React.FC = () => {
    const { notifications, removeNotification } = useNotification();
    const settled = notifications.filter(n => n.type !== 'loading');

    return (
        <section aria-label="Notifications" className="fixed bottom-0 right-0 z-[100] p-6 flex flex-col gap-2 pointer-events-none items-end max-h-screen">
            {settled.length > 2 && (
                <button
                    type="button"
                    onClick={() => settled.forEach(n => removeNotification(n.id))}
                    className="pointer-events-auto rounded bg-panel px-2 py-0.5 text-2xs text-ink-3 shadow hover:text-ink focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
                >
                    Dismiss all
                </button>
            )}
            {/* Too many to fit scroll here rather than slide off the window. */}
            <div className="flex min-h-0 flex-col gap-2 pointer-events-auto items-end overflow-y-auto overscroll-contain">
                {notifications.map(n => (
                    <Toast key={n.id} notification={n} onDismiss={removeNotification} />
                ))}
            </div>
            
            {/* Tailwind Custom Animation Injection for the Progress Bar */}
            <style>{`
                @keyframes progress-indeterminate {
                    0% { width: 0%; margin-left: 0%; }
                    50% { width: 50%; margin-left: 25%; }
                    100% { width: 0%; margin-left: 100%; }
                }
                .animate-progress-indeterminate {
                    animation: progress-indeterminate 1.5s ease-in-out infinite;
                }
            `}</style>
        </section>
    );
};
