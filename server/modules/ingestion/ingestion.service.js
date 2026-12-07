import { prisma } from '../../lib/prisma.js';
import { emitTicketCreated, emitTicketUpdated, emitTicketMessage, emitNotification } from '../../lib/socket.js';
import { checkSlidingWindowRateLimit } from '../../lib/redis.js';
import { logger } from '../../lib/logger.js';

export class IngestionService {
  /**
   * Ingest ticket from external SaaS products via signed API Key
   */
  static async createExternalTicket(product, data) {
    const result = await prisma.$transaction(async (tx) => {
      // 1. Create Ticket record
      const ticket = await tx.ticket.create({
        data: {
          productId: product.id,
          productNameSnapshot: product.title,
          clientName: data.clientName,
          clientEmail: data.clientEmail,
          subject: data.subject,
          description: data.description,
          priority: data.priority,
          status: 'OPEN',
          source: 'EXTERNAL_API'
        },
        include: {
          product: {
            select: { id: true, title: true, category: true, badgeColor: true }
          },
          assignedAdmin: true,
          _count: {
            select: { messages: true }
          }
        }
      });

      // 2. Create Initial Ticket Message
      const initialMessage = await tx.ticketMessage.create({
        data: {
          ticketId: ticket.id,
          sender: 'CLIENT',
          authorName: data.clientName,
          text: data.description
        }
      });

      // 3. Create Notification for staff
      const notification = await tx.notification.create({
        data: {
          adminId: null, // Broadcast to all admins
          type: 'NEW_TICKET',
          payload: {
            ticketId: ticket.id,
            subject: ticket.subject,
            clientName: ticket.clientName,
            productName: product.title,
            priority: ticket.priority,
            source: 'EXTERNAL_API'
          },
          relatedTicketId: ticket.id
        }
      });

      return { ticket, initialMessage, notification };
    });

    // Fire Socket.io events after successful database commit
    emitTicketCreated(result.ticket);
    emitNotification(result.notification);

    logger.info(
      { ticketId: result.ticket.id, productId: product.id, source: 'EXTERNAL_API' },
      'Ingested ticket from external SaaS product'
    );

    return { ticketId: result.ticket.id };
  }

  /**
   * Ingest ticket from public web landing page form
   */
  static async createWebFormTicket(data, clientIp = '127.0.0.1') {
    // 1. Honeypot check: If the hidden honeypot field is filled by a spam bot, silently discard
    if (data._hp && data._hp.trim() !== '') {
      logger.warn({ clientIp }, 'Spam bot caught via honeypot field.');
      return { ticketId: 'bot-discarded' };
    }

    // 2. IP rate limiting: 15 tickets per 10 minutes per IP
    const rateLimit = await checkSlidingWindowRateLimit(`rl:ip:webform:${clientIp}`, 15, 600);
    if (!rateLimit.allowed) {
      const error = new Error('Too many requests. Please wait a few minutes before submitting again.');
      error.statusCode = 429;
      throw error;
    }

    let product = null;
    if (data.productId) {
      product = await prisma.product.findUnique({
        where: { id: data.productId }
      });
    }

    const productName = product?.title || data.productNameSnapshot || 'General Support';

    const result = await prisma.$transaction(async (tx) => {
      // 1. Create Ticket record
      const ticket = await tx.ticket.create({
        data: {
          productId: product ? product.id : null,
          productNameSnapshot: productName,
          clientName: data.clientName,
          clientEmail: data.clientEmail,
          subject: data.subject,
          description: data.description,
          priority: data.priority,
          status: 'OPEN',
          source: 'PUBLIC_FORM'
        },
        include: {
          product: {
            select: { id: true, title: true, category: true, badgeColor: true }
          },
          assignedAdmin: true,
          _count: {
            select: { messages: true }
          }
        }
      });

      // 2. Create Initial Ticket Message
      const initialMessage = await tx.ticketMessage.create({
        data: {
          ticketId: ticket.id,
          sender: 'CLIENT',
          authorName: data.clientName,
          text: data.description
        }
      });

      // 3. Create Notification for staff
      const notification = await tx.notification.create({
        data: {
          adminId: null, // Broadcast
          type: 'NEW_TICKET',
          payload: {
            ticketId: ticket.id,
            subject: ticket.subject,
            clientName: ticket.clientName,
            productName,
            priority: ticket.priority,
            source: 'PUBLIC_FORM'
          },
          relatedTicketId: ticket.id
        }
      });

      return { ticket, initialMessage, notification };
    });

    // Fire Socket.io events after successful database commit
    emitTicketCreated(result.ticket);
    emitNotification(result.notification);

    logger.info(
      { ticketId: result.ticket.id, source: 'PUBLIC_FORM' },
      'Ingested ticket from public web form'
    );

    return { ticketId: result.ticket.id };
  }

  // ---------------------------------------------------------------------------
  // External product read / reply API (scoped to the product that owns the key)
  // ---------------------------------------------------------------------------

  /** Shape sent back to external products. Never exposes internal admin data. */
  static toExternalTicketDto(ticket, messages) {
    return {
      id: ticket.id,
      subject: ticket.subject,
      description: ticket.description,
      priority: ticket.priority,
      status: ticket.status,
      clientName: ticket.clientName,
      clientEmail: ticket.clientEmail,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      // When Zuna support last replied. Lets the product show an "unread reply" badge.
      lastAdminReplyAt: ticket.lastAdminReplyAt ?? null,
      ...(messages
        ? {
          messages: messages.map((m) => ({
            id: m.id,
            sender: m.sender, // CLIENT | ADMIN
            authorName: m.sender === 'ADMIN' ? 'Zuna Support' : m.authorName,
            text: m.text,
            createdAt: m.createdAt
          }))
        }
        : {})
    };
  }

  static notFound(id) {
    const error = new Error(`Ticket ${id} not found`);
    error.statusCode = 404;
    return error;
  }

  static async listExternalTickets(product, { clientEmail, status, page, limit }) {
    const where = {
      productId: product.id,
      ...(clientEmail ? { clientEmail } : {}),
      ...(status ? { status } : {})
    };

    const [tickets, total] = await Promise.all([
      prisma.ticket.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          messages: {
            where: { sender: 'ADMIN' },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { createdAt: true }
          }
        }
      }),
      prisma.ticket.count({ where })
    ]);

    return {
      data: tickets.map((t) =>
        this.toExternalTicketDto({ ...t, lastAdminReplyAt: t.messages[0]?.createdAt ?? null })
      ),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 }
    };
  }

  static async getExternalTicket(product, id, clientEmail) {
    const ticket = await prisma.ticket.findFirst({
      where: {
        id,
        productId: product.id,
        ...(clientEmail ? { clientEmail } : {})
      },
      include: { messages: { orderBy: { createdAt: 'asc' } } }
    });

    if (!ticket) throw this.notFound(id);
    const lastAdmin = [...ticket.messages].reverse().find((m) => m.sender === 'ADMIN');
    return this.toExternalTicketDto(
      { ...ticket, lastAdminReplyAt: lastAdmin?.createdAt ?? null },
      ticket.messages
    );
  }

  static async addExternalMessage(product, id, { authorName, text, clientEmail }) {
    const ticket = await prisma.ticket.findFirst({
      where: {
        id,
        productId: product.id,
        ...(clientEmail ? { clientEmail } : {})
      }
    });

    if (!ticket) throw this.notFound(id);

    if (ticket.status === 'CLOSED') {
      const error = new Error('This ticket is closed. Please raise a new ticket.');
      error.statusCode = 409;
      throw error;
    }

    const result = await prisma.$transaction(async (tx) => {
      const message = await tx.ticketMessage.create({
        data: { ticketId: ticket.id, sender: 'CLIENT', authorName, text }
      });

      // A customer reply on a resolved ticket re-opens it
      const updatedTicket = await tx.ticket.update({
        where: { id: ticket.id },
        data: ticket.status === 'RESOLVED' ? { status: 'OPEN' } : { updatedAt: new Date() },
        include: {
          product: { select: { id: true, title: true, category: true, badgeColor: true } },
          assignedAdmin: true,
          _count: { select: { messages: true } }
        }
      });

      const notification = await tx.notification.create({
        data: {
          adminId: null,
          type: 'TICKET_REPLY',
          payload: {
            ticketId: ticket.id,
            subject: ticket.subject,
            authorName,
            productName: product.title,
            source: 'EXTERNAL_API'
          },
          relatedTicketId: ticket.id
        }
      });

      return { message, updatedTicket, notification };
    });

    emitTicketMessage(ticket.id, result.message);
    emitTicketUpdated(result.updatedTicket);
    emitNotification(result.notification);

    logger.info(
      { ticketId: ticket.id, productId: product.id },
      'Ingested client reply from external SaaS product'
    );

    return {
      id: result.message.id,
      sender: result.message.sender,
      authorName: result.message.authorName,
      text: result.message.text,
      createdAt: result.message.createdAt,
      ticketStatus: result.updatedTicket.status
    };
  }
}
