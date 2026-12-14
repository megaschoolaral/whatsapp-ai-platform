import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BAD_SESSION_RETRY_DELAYS_MS,
  BAD_SESSION_SLOW_RETRY_MS,
  STABLE_AFTER_MS,
  nextBadSessionDelay,
  scheduleBadSessionRetry,
  recordConnectionOpen,
  resetBadSessionRetries,
} from './badSessionRetry.js';

beforeEach(() => {
  vi.useFakeTimers();
  resetBadSessionRetries('t1');
  resetBadSessionRetries('t2');
});
afterEach(() => vi.useRealTimers());

describe('badSession retry budget', () => {
  it('hands out growing delays, then keeps retrying slowly forever', () => {
    expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_RETRY_DELAYS_MS[0]);
    expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_RETRY_DELAYS_MS[1]);
    expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_RETRY_DELAYS_MS[2]);
    for (let i = 0; i < 20; i++) expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_SLOW_RETRY_MS);
  });

  it('keeps a separate budget per tenant', () => {
    for (let i = 0; i < BAD_SESSION_RETRY_DELAYS_MS.length; i++) nextBadSessionDelay('t1');
    expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_SLOW_RETRY_MS);
    expect(nextBadSessionDelay('t2')).toBe(BAD_SESSION_RETRY_DELAYS_MS[0]);
  });

  it('forgives earlier 500s once the connection stayed up long enough', () => {
    nextBadSessionDelay('t1');
    nextBadSessionDelay('t1');
    recordConnectionOpen('t1');
    vi.advanceTimersByTime(STABLE_AFTER_MS + 1);
    expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_RETRY_DELAYS_MS[0]);
  });

  it('does not forgive a flapping connection that drops again before it is stable', () => {
    nextBadSessionDelay('t1');
    nextBadSessionDelay('t1');
    recordConnectionOpen('t1');
    vi.advanceTimersByTime(STABLE_AFTER_MS - 1000);
    expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_RETRY_DELAYS_MS[2]);
    vi.advanceTimersByTime(STABLE_AFTER_MS * 2);
    expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_SLOW_RETRY_MS);
  });

  it('starts from a clean budget after a deliberate reset', () => {
    nextBadSessionDelay('t1');
    nextBadSessionDelay('t1');
    resetBadSessionRetries('t1');
    expect(nextBadSessionDelay('t1')).toBe(BAD_SESSION_RETRY_DELAYS_MS[0]);
  });
});

describe('scheduled badSession retry', () => {
  it('runs once after the delay', () => {
    const retry = vi.fn();
    scheduleBadSessionRetry('t1', 1000, retry);
    vi.advanceTimersByTime(999);
    expect(retry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('is cancelled by a deliberate reset, so a disconnected tenant stays disconnected', () => {
    const retry = vi.fn();
    scheduleBadSessionRetry('t1', 1000, retry);
    resetBadSessionRetries('t1');
    vi.advanceTimersByTime(10_000);
    expect(retry).not.toHaveBeenCalled();
  });

  it('keeps only the latest retry per tenant', () => {
    const first = vi.fn();
    const second = vi.fn();
    scheduleBadSessionRetry('t1', 1000, first);
    scheduleBadSessionRetry('t1', 1000, second);
    vi.advanceTimersByTime(10_000);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
