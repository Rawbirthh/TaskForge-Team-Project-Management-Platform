import { describe, expect, it } from 'vitest';
import { buildTaskMetadataWhere, escapeLikePattern } from '../src/services/task.service.js';
import { todayInTimeZone } from '../src/lib/calendar-date.js';
import { boardQuerySchema } from '../src/schemas/board.schemas.js';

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

describe('task list helpers (Feature 16)', () => {
  it('escapes LIKE metacharacters without changing plain text', () => {
    expect(escapeLikePattern('plain text')).toBe('plain text');
    expect(escapeLikePattern('100%')).toBe('100\\%');
    expect(escapeLikePattern('a_b')).toBe('a\\_b');
    expect(escapeLikePattern('a\\b')).toBe('a\\\\b');
    expect(escapeLikePattern('%_\\')).toBe('\\%\\_\\\\');
  });

  it('derives the calendar date in the given time zone', () => {
    const instant = new Date('2026-06-01T12:00:00.000Z');
    expect(todayInTimeZone('UTC', instant)).toBe('2026-06-01');
    // UTC+14 is already the next calendar day.
    expect(todayInTimeZone('Pacific/Kiritimati', instant)).toBe('2026-06-02');
    // UTC-11 is still the previous calendar day.
    expect(todayInTimeZone('Pacific/Midway', instant)).toBe('2026-06-01');
    expect(todayInTimeZone('Pacific/Midway', new Date('2026-06-01T02:00:00.000Z'))).toBe(
      '2026-05-31',
    );
  });

  it('falls back to UTC for an invalid time zone', () => {
    const instant = new Date('2026-06-01T12:00:00.000Z');
    expect(todayInTimeZone('Not/AZone', instant)).toBe('2026-06-01');
  });
});

describe('boardQuerySchema (Feature 17)', () => {
  it('applies defaults and bounds', () => {
    expect(boardQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(boardQuerySchema.parse({ limit: '50' })).toEqual({ limit: 50 });
  });

  it('accepts supported filters', () => {
    expect(
      boardQuerySchema.parse({
        limit: 10,
        assigneeId: 'UNASSIGNED',
        priority: 'HIGH',
        labelId: 'lbl_1',
        due: 'OVERDUE',
      }),
    ).toEqual({
      limit: 10,
      assigneeId: 'UNASSIGNED',
      priority: 'HIGH',
      labelId: 'lbl_1',
      due: 'OVERDUE',
    });
  });

  it('rejects invalid values', () => {
    expect(() => boardQuerySchema.parse({ limit: 0 })).toThrow();
    expect(() => boardQuerySchema.parse({ limit: 51 })).toThrow();
    expect(() => boardQuerySchema.parse({ priority: 'NOPE' })).toThrow();
    expect(() => boardQuerySchema.parse({ due: 'TOMORROW' })).toThrow();
    expect(() => boardQuerySchema.parse({ assigneeId: '' })).toThrow();
  });
});
