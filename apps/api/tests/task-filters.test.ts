import { describe, expect, it } from 'vitest';
import { buildTaskMetadataWhere } from '../src/services/task.service.js';

describe('buildTaskMetadataWhere (Feature 15 shared filter logic)', () => {
  it('T23: ignores unknown keys and empty values', () => {
    expect(buildTaskMetadataWhere({})).toEqual({});
    expect(
      buildTaskMetadataWhere({
        random: 'ignored',
        priority: [],
        labelId: '',
      } as never),
    ).toEqual({});
  });

  it('T23: maps assignee filters including the unassigned case', () => {
    expect(buildTaskMetadataWhere({ assigneeId: 'user-1' })).toEqual({ assigneeId: 'user-1' });
    expect(buildTaskMetadataWhere({ assigneeId: null })).toEqual({ assigneeId: null });
  });

  it('T23: maps priority and label filters with allowlisted values only', () => {
    expect(buildTaskMetadataWhere({ priority: ['HIGH', 'URGENT'] })).toEqual({
      priority: { in: ['HIGH', 'URGENT'] },
    });
    expect(buildTaskMetadataWhere({ labelId: 'label-1' }, { projectId: 'project-1' })).toEqual({
      labels: { some: { labelId: 'label-1', projectId: 'project-1' } },
    });
  });

  it('T23: maps due-date states against a supplied reference date', () => {
    const referenceDate = '2026-06-01';
    const reference = new Date('2026-06-01T00:00:00.000Z');

    expect(buildTaskMetadataWhere({ due: 'OVERDUE' }, { referenceDate })).toEqual({
      dueDate: { lt: reference },
    });
    expect(buildTaskMetadataWhere({ due: 'UPCOMING' }, { referenceDate })).toEqual({
      dueDate: { gte: reference },
    });
    expect(buildTaskMetadataWhere({ due: 'NONE' }, { referenceDate })).toEqual({ dueDate: null });
    // Without a reference date the due filter is deliberately not applied.
    expect(buildTaskMetadataWhere({ due: 'OVERDUE' })).toEqual({});
  });

  it('T23: combines all supported filters', () => {
    expect(
      buildTaskMetadataWhere(
        { assigneeId: 'user-1', priority: ['LOW'], labelId: 'label-1', due: 'NONE' },
        { referenceDate: '2026-06-01', projectId: 'project-1' },
      ),
    ).toEqual({
      assigneeId: 'user-1',
      priority: { in: ['LOW'] },
      labels: { some: { labelId: 'label-1', projectId: 'project-1' } },
      dueDate: null,
    });
  });
});
