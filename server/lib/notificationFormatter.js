/**
 * Turns a raw Notification row into the shape the admin UI renders.
 * Used by both the REST list endpoint and the realtime socket emitter so the
 * bell dropdown shows identical items whichever way they arrive.
 */
export function formatNotification(n) {
    const payload = typeof n.payload === 'object' && n.payload !== null ? n.payload : {};
    let title = payload.title;
    let text = payload.text;
    let icon = payload.icon || 'Bell';
    let path = payload.path || '/admin/dashboard/tickets';

    if (!title) {
        switch (n.type) {
            case 'NEW_TICKET':
                title = 'New Support Ticket';
                text = `${payload.clientName || 'A customer'} raised ticket: "${payload.subject || 'Support issue'}"`;
                icon = 'AlertCircle';
                break;
            case 'TICKET_REPLY':
                title = 'New Ticket Reply';
                text = `${payload.authorName || 'Customer'} replied on "${payload.subject || 'a ticket'}"`;
                icon = 'MessageSquare';
                break;
            case 'NEW_DEMO_REQUEST':
                title = 'New Demo Request';
                text = `${payload.contactName || 'Lead'} (${payload.companyName || 'Company'}) requested a demo`;
                icon = 'Calendar';
                path = '/admin/dashboard/demo-requests';
                break;
            case 'SLA_WARNING':
                title = 'SLA Warning';
                text = payload.message || 'Ticket is approaching SLA breach threshold';
                icon = 'Clock';
                break;
            default:
                title = 'System Notification';
                text = payload.message || '';
        }
    }

    return {
        id: n.id,
        type: n.type,
        title,
        text,
        message: text,
        icon,
        path,
        unread: !n.isRead,
        isRead: !!n.isRead,
        payload,
        relatedTicketId: n.relatedTicketId ?? null,
        relatedDemoRequestId: n.relatedDemoRequestId ?? null,
        createdAt: n.createdAt
    };
}
