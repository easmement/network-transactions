import { formatBytes, formatHour, nowLocalInput, toLocalInput } from './format';

describe('formatBytes', () => {
  it('returns 0 B for zero', () => {
    expect(formatBytes(0)).toBe('0 B');
  });

  it('keeps bytes whole and scales larger units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 ** 2)).toBe('5.0 MB');
    expect(formatBytes(250 * 1024 ** 3)).toBe('250 GB'); // >= 100: no decimals
  });

  it('caps at terabytes', () => {
    expect(formatBytes(2048 * 1024 ** 4)).toBe('2048 TB');
  });
});

describe('formatHour', () => {
  it('formats an ISO LocalDateTime as month, day and time', () => {
    const text = formatHour('2026-11-29T14:00:00');
    expect(text).toContain('29');
    expect(text).toMatch(/Nov/);
  });
});

describe('toLocalInput', () => {
  it('trims an ISO timestamp to datetime-local precision', () => {
    expect(toLocalInput('2026-11-29T14:05:59.123')).toBe('2026-11-29T14:05');
  });

  it('returns an empty string for missing values', () => {
    expect(toLocalInput(null)).toBe('');
    expect(toLocalInput(undefined)).toBe('');
  });
});

describe('nowLocalInput', () => {
  afterEach(() => vi.useRealTimers());

  it('returns the current local time as YYYY-MM-DDTHH:mm', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 29, 9, 7)); // local time
    expect(nowLocalInput()).toBe('2026-11-29T09:07');
  });
});
