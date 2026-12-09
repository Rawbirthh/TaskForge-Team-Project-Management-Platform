import { describe, expect, it } from 'vitest';
import { buildMyWorkSearchParams, parseMyWorkParams } from '../src/features/my-work/my-work-query';

describe('my-work query', () => {
  it('uses safe defaults', () => {
    const parsed = parseMyWorkParams(new URLSearchParams());
    expect(parsed.scope).toBe('ASSIGNED');
    expect(parsed.view).toBe('ACTIVE');
    expect(parsed.archived).toBe('ACTIVE');
    expect(parsed.sort).toBe('dueDate');
    expect(parsed.direction).toBe('asc');
    expect(parsed.page).toBe(1);
    expect(parsed.limit).toBe(20);
  });

  it('maps view presets to filters/sort', () => {
    expect(parseMyWorkParams(new URLSearchParams('view=OVERDUE')).due).toBe('OVERDUE');
    expect(parseMyWorkParams(new URLSearchParams('view=DUE_SOON')).due).toBe('DUE_SOON');
    expect(parseMyWorkParams(new URLSearchParams('view=COMPLETED')).statusCategory).toBe('DONE');

    const recent = parseMyWorkParams(new URLSearchParams('view=RECENT'));
    expect(recent.sort).toBe('updatedAt');
    expect(recent.direction).toBe('desc');
  });

  it('serializes only non-default filters', () => {
    const params = buildMyWorkSearchParams({
      scope: 'WATCHING',
      view: 'OVERDUE',
      due: 'OVERDUE',
      archived: 'ALL',
      page: 2,
      sort: 'updatedAt',
      direction: 'desc',
    });
    expect(params.get('scope')).toBe('WATCHING');
    expect(params.get('view')).toBe('OVERDUE');
    expect(params.get('due')).toBe('OVERDUE');
    expect(params.get('archived')).toBe('ALL');
    expect(params.get('page')).toBe('2');
    expect(params.get('sort')).toBe('updatedAt');
    expect(params.get('direction')).toBe('desc');
  });
});
