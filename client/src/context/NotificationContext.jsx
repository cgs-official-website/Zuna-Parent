import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { notificationsService } from '../services/notificationsService.js';

const NotificationContext = createContext(null);

// Notification types that belong to the Tickets page
const TICKET_TYPES = ['NEW_TICKET', 'TICKET_REPLY', 'SLA_WARNING'];

/**
 * One shared notification store for the whole dashboard, so the bell badge,
 * the dropdown and the sidebar "Tickets" badge always agree.
 */
export const NotificationProvider = ({ children }) => {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = useCallback(async () => {
    try {
      const data = await notificationsService.listNotifications();
      setNotifications(Array.isArray(data) ? data : data?.notifications || []);
    } catch {
      // keep whatever we already have
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();

    // Realtime: SocketContext re-dispatches socket "notification:new" as a window event
    const handleNew = (e) => {
      const incoming = e.detail;
      if (!incoming?.id) return;
      setNotifications((prev) =>
        prev.some((n) => n.id === incoming.id) ? prev : [incoming, ...prev]
      );
    };
    window.addEventListener('socket:notification:new', handleNew);

    // Safety net if the socket is down: refresh on tab focus + every 60s
    const onFocus = () => document.visibilityState === 'visible' && fetchNotifications();
    window.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    const poll = setInterval(onFocus, 60000);

    return () => {
      window.removeEventListener('socket:notification:new', handleNew);
      window.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
      clearInterval(poll);
    };
  }, [fetchNotifications]);

  const markAsRead = useCallback(async (id) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true, unread: false } : n)));
    try {
      await notificationsService.markAsRead(id);
    } catch {
      fetchNotifications();
    }
  }, [fetchNotifications]);

  const markAllAsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, unread: false })));
    try {
      await notificationsService.markAllAsRead();
    } catch {
      fetchNotifications();
    }
  }, [fetchNotifications]);

  /** Called when an admin opens a ticket: clears every unread alert about it */
  const markTicketRead = useCallback(async (ticketId) => {
    if (!ticketId) return;
    setNotifications((prev) =>
      prev.map((n) => (n.relatedTicketId === ticketId ? { ...n, isRead: true, unread: false } : n))
    );
    try {
      await notificationsService.markTicketAsRead(ticketId);
    } catch {
      fetchNotifications();
    }
  }, [fetchNotifications]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.isRead).length, [notifications]);
  const unreadTicketCount = useMemo(
    () => notifications.filter((n) => !n.isRead && TICKET_TYPES.includes(n.type)).length,
    [notifications]
  );

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      unreadTicketCount,
      loading,
      refetch: fetchNotifications,
      markAsRead,
      markAllAsRead,
      markTicketRead
    }),
    [notifications, unreadCount, unreadTicketCount, loading, fetchNotifications, markAsRead, markAllAsRead, markTicketRead]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotifications = () => {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within a NotificationProvider');
  return ctx;
};
