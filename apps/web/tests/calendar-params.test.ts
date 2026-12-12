import { describe, expect, it } from 'vitest';
import {
  buildCalendarSearchParams,
  clampRangeToMaxDays,
  getDefaultCalendarRange,
  parseCalendarParams,
  shiftRange,
} from '../src/features/calendar/calendar-params';

describe('calendar params', () => {
  it('uses safe defaults for month view', () => {
    const parsed = parseCalendarParams(new URLSearchParams(), new Date('2026-12-15T10:00:00Z'));
    expect(parsed.view).toBe('month');
    expect(parsed.from).toBe('2026-12-01');
    expect(parsed.to).toBe('2026-12-31');
    expect(parsed.archived).toBe('ACTIVE');
    expect(parsed.priority).toBe('');
    expect(parsed.statusCategory).toBe('');
  });

  it('parses and preserves filters', () => {
    const parsed = parseCalendarParams(
      new URLSearchParams(
        'from=2026-12-01&to=2026-12-07&view=week&priority=HIGH&statusCategory=TODO&archived=ALL&projectId=p1&assigneeId=UNASSIGNED',
      ),
      new Date('2026-12-15T10:00:00Z'),
    );
    expect(parsed.view).toBe('week');
    expect(parsed.priority).toBe('HIGH');
    expect(parsed.statusCategory).toBe('TODO');
    expect(parsed.archived).toBe('ALL');
    expect(parsed.projectId).toBe('p1');
    expect(parsed.assigneeId).toBe('UNASSIGNED');

    const params = buildCalendarSearchParams(parsed);
    expect(params.get('view')).toBe('week');
    expect(params.get('priority')).toBe('HIGH');
    expect(params.get('statusCategory')).toBe('TODO');
    expect(params.get('projectId')).toBe('p1');
  });

  it('clamps invalid/reversed ranges and max days', () => {
    expect(clampRangeToMaxDays('2026-12-10', '2026-12-01', 62)).toEqual({
      from: '2026-12-10',
      to: '2026-12-10',
    });
    expect(clampRangeToMaxDays('2026-01-01', '2026-04-30', 62)).toEqual({
      from: '2026-01-01',
      to: '2026-03-03',
    });
  });

  it('shifts month and week ranges', () => {
    expect(
      shiftRange(
        {
          from: '2026-12-01',
          to: '2026-12-31',
          view: 'month',
          assigneeId: '',
          priority: '',
          statusCategory: '',
          statusId: '',
          milestoneId: '',
          archived: 'ACTIVE',
          projectId: '',
        },
        1,
      ),
    ).toEqual({ from: '2027-01-01', to: '2027-01-31' });

    expect(getDefaultCalendarRange('week', new Date('2026-12-15T10:00:00Z'))).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
  });
});
