import { describe, expect, it } from 'vitest';
import {
  searchConfigToSearchParams,
  searchParamsToSavedConfig,
  taskListConfigToSearchParams,
  taskListStateToConfig,
} from '@/features/saved-views/saved-view-query';

describe('saved view query helpers', () => {
  it('snapshots task list state without page and round-trips config to URL params', () => {
    const config = taskListStateToConfig('proj1', {
      page: 3,
      q: '  bug  ',
      statusId: 's1',
      assigneeId: 'UNASSIGNED',
      priority: 'HIGH',
      labelId: 'l1',
      milestoneId: '',
      due: 'OVERDUE',
      archived: 'ALL',
      sort: 'dueDate',
      direction: 'asc',
    });
    expect(config).toEqual({
      schemaVersion: 1,
      projectId: 'proj1',
      q: 'bug',
      statusId: 's1',
      assigneeId: 'UNASSIGNED',
      priority: 'HIGH',
      labelId: 'l1',
      due: 'OVERDUE',
      archived: 'ALL',
      sort: 'dueDate',
      direction: 'asc',
    });

    const params = taskListConfigToSearchParams(config, 'ws1');
    expect(params.get('workspaceId')).toBe('ws1');
    expect(params.get('page')).toBeNull();
    expect(params.get('q')).toBe('bug');
    expect(params.get('due')).toBe('OVERDUE');
  });

  it('round-trips search config and resets pages by omission', () => {
    const input = new URLSearchParams({
      q: 'hello',
      projectId: 'p1',
      statusId: 'st1',
      taskState: 'ACTIVE',
      taskPage: '3',
      projectPage: '2',
    });
    const config = searchParamsToSavedConfig(input);
    expect(config).toMatchObject({
      schemaVersion: 1,
      q: 'hello',
      projectId: 'p1',
      statusId: 'st1',
      taskState: 'ACTIVE',
    });
    const out = searchConfigToSearchParams(config);
    expect(out.get('taskPage')).toBeNull();
    expect(out.get('projectPage')).toBeNull();
    expect(out.get('q')).toBe('hello');
  });
});
