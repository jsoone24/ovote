import { describe, expect, it } from 'vitest';
import { phase } from './agendaWindow.js';

const agenda = {status: 'open', openAt: '2026-04-01T09:00:00+09:00', closeAt: '2026-04-02T00:00:00Z'} as const;
const start = Date.parse(agenda.openAt);
const end = Date.parse(agenda.closeAt);

describe('agenda availability', () => {
  it('includes the opening instant and excludes the exact deadline', () => {
    expect(phase(agenda, start - 1)).toBe('upcoming');
    expect(phase(agenda, start)).toBe('open');
    expect(phase(agenda, end - 1)).toBe('open');
    expect(phase(agenda, end)).toBe('ended');
  });
  it('respects administrative state during the window', () => {
    for (const status of ['draft', 'closed', 'tallied'] as const)
      expect(phase({...agenda, status}, start)).toBe(status);
  });
  it('does not offer voting with invalid times', () => {
    expect(phase({...agenda, openAt:'bad'}, start)).toBe('invalid');
    expect(phase({...agenda, closeAt:agenda.openAt}, start)).toBe('invalid');
  });
});
