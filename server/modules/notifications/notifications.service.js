import { prisma } from '../../lib/prisma.js';
import { formatNotification } from '../../lib/notificationFormatter.js';

export class NotificationsService {
  /**
   * List notifications for an admin (targeted + global broadcasts)
   */
  static async listNotifications(adminId, { unreadOnly = false, limit = 50 }) {
    const where = {
      OR: [{ adminId }, { adminId: null }]
    };

    if (unreadOnly) {
      where.isRead = false;
    }

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        take: limit,
        orderBy: { createdAt: 'desc' }
      }),
      prisma.notification.count({
        where: {
          OR: [{ adminId }, { adminId: null }],
          isRead: false
        }
      })
    ]);

    const formatted = notifications.map(formatNotification);

    return {
      data: formatted,
      unreadCount
    };
  }

  /**
   * Mark single notification as read
   */
  static async markAsRead(id, adminId) {
    const notification = await prisma.notification.findUnique({
      where: { id }
    });

    if (!notification) {
      const error = new Error(`Notification with ID ${id} not found.`);
      error.statusCode = 404;
      throw error;
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead: true }
    });

    return {
      id: updated.id,
      isRead: true,
      unread: false
    };
  }

  /**
   * Mark all visible notifications as read for the authenticated admin
   */
  static async markAllAsRead(adminId) {
    const result = await prisma.notification.updateMany({
      where: {
        OR: [{ adminId }, { adminId: null }],
        isRead: false
      },
      data: { isRead: true }
    });

    return {
      updatedCount: result.count
    };
  }

  /**
   * Mark every unread notification about one ticket as read (called when an
   * admin opens that ticket, so the sidebar/bell badges drop immediately).
   */
  static async markTicketAsRead(ticketId, adminId) {
    const result = await prisma.notification.updateMany({
      where: {
        relatedTicketId: ticketId,
        isRead: false,
        OR: [{ adminId }, { adminId: null }]
      },
      data: { isRead: true }
    });

    return { ticketId, updatedCount: result.count };
  }

  /**
   * Delete notification
   */
  static async deleteNotification(id) {
    const notification = await prisma.notification.findUnique({
      where: { id }
    });

    if (!notification) {
      const error = new Error(`Notification with ID ${id} not found.`);
      error.statusCode = 404;
      throw error;
    }

    await prisma.notification.delete({
      where: { id }
    });

    return { id, deleted: true };
  }
}
