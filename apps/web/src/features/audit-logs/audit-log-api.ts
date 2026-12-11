import { apiRequest } from '@/lib/api-client';
import type { AuditLogListResponse } from '@/types/audit-log';

export type AuditLogListParams = {
  page?: number;
  limit?: number;
  action?: string;
  actorUserId?: string;
  targetType?: string;
  targetId?: string;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
};

export function listWorkspaceAuditLogs(
  workspaceId: string,
  params: AuditLogListParams = {},
): Promise<AuditLogListResponse> {
  const search = new URLSearchParams();
  if (params.page) search.set('page', String(params.page));
  if (params.limit) search.set('limit', String(params.limit));
  if (params.action) search.set('action', params.action);
  if (params.actorUserId) search.set('actorUserId', params.actorUserId);
  if (params.targetType) search.set('targetType', params.targetType);
  if (params.targetId) search.set('targetId', params.targetId);
  if (params.dateFrom) search.set('dateFrom', params.dateFrom);
  if (params.dateTo) search.set('dateTo', params.dateTo);
  if (params.q) search.set('q', params.q);
  const qs = search.toString();
  return apiRequest<AuditLogListResponse>(
    `/workspaces/${workspaceId}/audit-logs${qs ? `?${qs}` : ''}`,
  );
}
