import { apiRequest } from '@/lib/api-client';
import type { CalendarFilters, CalendarResponse } from '@/types/calendar';

function buildCalendarParams(filters: CalendarFilters): URLSearchParams {
  const params = new URLSearchParams({
    from: filters.from,
    to: filters.to,
    archived: filters.archived ?? 'ACTIVE',
  });

  if (filters.assigneeId) params.set('assigneeId', filters.assigneeId);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.statusCategory) params.set('statusCategory', filters.statusCategory);
  if (filters.statusId) params.set('statusId', filters.statusId);
  if (filters.milestoneId) params.set('milestoneId', filters.milestoneId);
  if (filters.projectId) params.set('projectId', filters.projectId);
  return params;
}

export function getProjectCalendar(
  workspaceId: string,
  projectId: string,
  filters: CalendarFilters,
): Promise<{ calendar: CalendarResponse }> {
  const params = buildCalendarParams(filters);
  return apiRequest<{ calendar: CalendarResponse }>(
    `/workspaces/${workspaceId}/projects/${projectId}/calendar?${params.toString()}`,
  );
}

export function getWorkspaceCalendar(
  workspaceId: string,
  filters: CalendarFilters,
): Promise<{ calendar: CalendarResponse }> {
  const params = buildCalendarParams(filters);
  return apiRequest<{ calendar: CalendarResponse }>(
    `/workspaces/${workspaceId}/calendar?${params.toString()}`,
  );
}
