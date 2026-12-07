import { apiClient } from './apiClient.js';

export const notificationsService = {
  async listNotifications() {
    const response = await apiClient.get('/admin/notifications', { params: { limit: 100 } });
    return response.data?.data || response.data;
  },

  async markAsRead(id) {
    const response = await apiClient.patch(`/admin/notifications/${id}/read`);
    return response.data?.data || response.data;
  },

  async markAllAsRead() {
    const response = await apiClient.patch('/admin/notifications/read-all');
    return response.data?.data || response.data;
  },

  async markTicketAsRead(ticketId) {
    const response = await apiClient.patch(`/admin/notifications/ticket/${ticketId}/read`);
    return response.data?.data || response.data;
  }
};
