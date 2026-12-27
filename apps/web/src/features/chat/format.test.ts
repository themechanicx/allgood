import { describe, expect, it } from 'vitest';
import { getInitials } from './format';

describe('getInitials', () => {
  it('strips parenthetical suffixes like "You (demo)"', () => {
    expect(getInitials('You (demo)')).toBe('Y');
    expect(getInitials('Alice (Admin) Smith')).toBe('AS');
    expect(getInitials('(demo)')).toBe('?');
  });

  it('returns first and last word initials for normal multi-word names', () => {
    expect(getInitials('Demo Friend')).toBe('DF');
    expect(getInitials('Ada Lovelace')).toBe('AL');
    expect(getInitials('Grace Brewster Hopper')).toBe('GH');
  });

  it('strips surrounding punctuation and supports Unicode letters', () => {
    expect(getInitials('  [Bob]!  ')).toBe('B');
    expect(getInitials('Élodie Muñoz')).toBe('ÉM');
    expect(getInitials('--- () ...')).toBe('?');
    expect(getInitials('')).toBe('?');
  });
});
