
import React, { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from 'react';
import { frontendDiagnostics } from '../diagnostics/runtime';

export type NotificationType = 'info' | 'success' | 'error' | 'loading';

export interface Notification {
  id: string;
  message: string;
  type: NotificationType;
  duration?: number; // ms. Loading and error notifications stay until they change or are dismissed.
  progress?: number; // 0-100. If present, renders a determinate progress bar.
}

interface NotificationContextType {
  notifications: Notification[];
  addNotification: (notification: Omit<Notification, 'id'> & { id?: string }) => string;
  updateNotification: (id: string, updates: Partial<Omit<Notification, 'id'>>) => void;
  removeNotification: (id: string) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

/** How long a routine message stays when it does not say. */
export const NOTIFICATION_DURATION = 4000;
/** At most this many are kept: the oldest routine ones go first, then the oldest errors. */
export const MAX_NOTIFICATIONS = 12;

/** An error stays until it is read and dismissed; so does work still under way. */
const expires = (notification: Notification) => notification.type !== 'loading' && notification.type !== 'error';

const bounded = (list: Notification[]): Notification[] => {
  const kept = [...list];
  const drop = (keep: (notification: Notification) => boolean) => {
    while (kept.length > MAX_NOTIFICATIONS) {
      const index = kept.findIndex((notification) => !keep(notification));
      if (index < 0) return;
      kept.splice(index, 1);
    }
  };
  drop((notification) => !expires(notification));
  drop((notification) => notification.type === 'loading');
  return kept;
};

export const useNotification = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotification must be used within a NotificationProvider');
  }
  return context;
};

export const NotificationProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const timers = useRef(new Map<string, { type: NotificationType; duration?: number; timer: ReturnType<typeof setTimeout> }>());

  const removeNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  // A routine message goes after its time, counted from when it took its current kind: work that
  // finishes starts its own count then, and one that turns into an error stays.
  useEffect(() => {
    const live = new Set(notifications.map((notification) => notification.id));
    for (const [id, entry] of timers.current) {
      const now = notifications.find((notification) => notification.id === id);
      if (!live.has(id) || !now || !expires(now) || now.type !== entry.type || now.duration !== entry.duration) {
        clearTimeout(entry.timer);
        timers.current.delete(id);
      }
    }
    for (const notification of notifications) {
      if (!expires(notification) || timers.current.has(notification.id)) continue;
      const timer = setTimeout(() => {
        timers.current.delete(notification.id);
        removeNotification(notification.id);
      }, notification.duration || NOTIFICATION_DURATION);
      timers.current.set(notification.id, { type: notification.type, duration: notification.duration, timer });
    }
  }, [notifications, removeNotification]);

  useEffect(() => () => {
    for (const entry of timers.current.values()) clearTimeout(entry.timer);
    timers.current.clear();
  }, []);

  const updateNotification = useCallback((id: string, updates: Partial<Omit<Notification, 'id'>>) => {
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, ...updates } : n));
  }, []);

  const addNotification = useCallback((notif: Omit<Notification, 'id'> & { id?: string }) => {
    // Generate ID with fallback for non-secure contexts where crypto.randomUUID is unavailable
    let id = notif.id;
    if (!id) {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            id = crypto.randomUUID();
        } else {
            // Simple fallback for unique ID
            id = Date.now().toString(36) + Math.random().toString(36).substring(2);
        }
    }
    
    const newNotification: Notification = { ...notif, id: id! };

    // The same id again replaces the old message, and its time starts over.
    const previous = timers.current.get(newNotification.id);
    if (previous) {
      clearTimeout(previous.timer);
      timers.current.delete(newNotification.id);
    }
    setNotifications(prev => bounded([...prev.filter(n => n.id !== newNotification.id), newNotification]));

    return id!;
  }, []);

  return (
    <NotificationContext.Provider value={frontendDiagnostics.traceActions(
      'notifications', { notifications, addNotification, updateNotification, removeNotification }, [],
    )}>
      {children}
    </NotificationContext.Provider>
  );
};
