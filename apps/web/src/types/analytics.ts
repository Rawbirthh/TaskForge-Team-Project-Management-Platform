export interface AnalyticsRange {
  from: string;
  to: string;
  timezone: string;
  days: number;
}

export interface ProjectAnalytics {
  workspaceId: string;
  projectId: string;
  range: AnalyticsRange;
  definitions: {
    statusDistribution: string;
    createdVsCompleted: string;
    overdue: string;
    workload: string;
  };
  statusDistribution: {
    totalTasks: number;
    statuses: Array<{
      statusId: string;
      key: string;
      name: string;
      category: 'TODO' | 'IN_PROGRESS' | 'DONE';
      color: string | null;
      position: number;
      count: number;
    }>;
  };
  createdVsCompleted: {
    basis: 'status_history';
    historyAvailable: boolean;
    series: Array<{ date: string; createdCount: number; completedCount: number }>;
  };
  overdue: { count: number; asOfDate: string };
  dueDateTrend: {
    series: Array<{ date: string; dueCount: number; openCount: number; doneCount: number }>;
  };
  workload: {
    assignees: Array<{
      assignee: { id: string; displayName: string };
      activeTaskCount: number;
      estimatedTaskCount: number;
      estimateTotal: number;
    }>;
    unassigned: { activeTaskCount: number; estimateTotal: number };
    estimateUnit: 'POINTS';
  };
  cycleTime: {
    leadTimeDaysAvg: number | null;
    cycleTimeDaysAvg: number | null;
    completedSampleCount: number;
    cycleSampleCount: number;
  };
}

export interface WorkspaceAnalyticsSummary {
  workspaceId: string;
  range: AnalyticsRange;
  totals: {
    accessibleProjectCount: number;
    activeTaskCount: number;
    overdueTaskCount: number;
    completedInRangeCount: number;
    createdInRangeCount: number;
  };
  items: Array<{
    project: { id: string; key: string; name: string; status: string };
    activeTaskCount: number;
    overdueTaskCount: number;
    completedInRangeCount: number;
    createdInRangeCount: number;
  }>;
  page: number;
  limit: number;
  total: number;
}
