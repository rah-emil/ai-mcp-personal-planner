import { describe, expect, it } from 'vitest';
import { addDays, addMonths, localDay, monthGrid, startOfWeek, weekDays } from './dates';
import { projectKey } from './project-key';

describe('dates', () => {
  it('crosses month, year and leap-day boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('clamps month arithmetic to the last day', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
  });

  it('starts the week on the requested day', () => {
    // 2026-03-15 is a Sunday.
    expect(startOfWeek('2026-03-15')).toBe('2026-03-09');
    expect(startOfWeek('2026-03-15', 0)).toBe('2026-03-15');
    expect(weekDays('2026-03-15').at(-1)).toBe('2026-03-15');
  });

  it('covers the month with full weeks', () => {
    const march = monthGrid('2026-03-20');
    expect(march[0]?.[0]).toBe('2026-02-23');
    expect(march.at(-1)?.at(-1)).toBe('2026-04-05');
    // February 2027 starts on a Monday and fits four weeks exactly.
    expect(monthGrid('2027-02-10')).toHaveLength(4);
  });

  it('uses the local calendar day of a moment', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDay(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
  });
});

describe('projectKey', () => {
  it.each([
    ['AI MCP: Personal Planner', 'ai-mcp-personal-planner'],
    ['  rah-emil/ai_mcp  ', 'rah-emil-ai-mcp'],
    ['Личный Планер №1', 'личный-планер-1'],
    ['!!!', ''],
  ])('%s -> %s', (name, key) => expect(projectKey(name)).toBe(key));
});
