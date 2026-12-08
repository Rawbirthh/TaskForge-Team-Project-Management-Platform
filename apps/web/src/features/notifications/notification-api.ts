import { apiRequest } from '@/lib/api-client';
import type {
  MarkAllNotificationsReadResponse,
  MarkNotificationReadResponse,
  NotificationListResponse,
  NotificationUnreadCountResponse,
} from '@/types/notification';

export function listNotifications(
  params: {
    cursor?: string;
    limit?: number;
    unreadOnly?: boolean;
  } = {},
): Promise<NotificationListResponse> {
  const search = new URLSearchParams({
    limit: String(params.limit ?? 20),
    unreadOnly: String(params.unreadOnly ?? false),
  });
  if (params.cursor) search.set('cursor', params.cursor);
  return apiRequest<NotificationListResponse>(`/notifications?${search.toString()}`);
}

export function getUnreadNotificationCount(): Promise<NotificationUnreadCountResponse> {
  return apiRequest<NotificationUnreadCountResponse>('/notifications/unread-count');
}

export function markNotificationRead(
  notificationId: string,
): Promise<MarkNotificationReadResponse> {
  return apiRequest<MarkNotificationReadResponse>(`/notifications/${notificationId}/read`, {
    method: 'PATCH',
    body: {},
  });
}

export function markAllNotificationsRead(): Promise<MarkAllNotificationsReadResponse> {
  return apiRequest<MarkAllNotificationsReadResponse>('/notifications/read-all', {
    method: 'POST',
    body: {},
  });
}
