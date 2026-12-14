/**
 * Baileys reports reason 500 (`badSession`) as its fallback for any WhatsApp `stream:error` it cannot
 * classify (e.g. an `ack` for a status upload) — not only for a truly corrupted session. The stored
 * creds are intact in those cases, so a plain reconnect usually works. We retry with backoff and
 * then keep trying slowly: a WhatsApp-side outage can easily outlast the fast retries.
 */
export const BAD_SESSION_RETRY_DELAYS_MS = [10_000, 60_000, 3 * 60_000];
/** Pace once the fast retries are used up; repeats until the connection comes back. */
export const BAD_SESSION_SLOW_RETRY_MS = 10 * 60_000;
/** A connection must stay up this long before earlier 500s are forgiven (guards against flapping). */
export const STABLE_AFTER_MS = 10 * 60_000;

const attempts = new Map<string, number>();
const stableTimers = new Map<string, NodeJS.Timeout>();
const retryTimers = new Map<string, NodeJS.Timeout>();

function clearStableTimer(tenantId: string): void {
  clearTimeout(stableTimers.get(tenantId));
  stableTimers.delete(tenantId);
}

function clearRetryTimer(tenantId: string): void {
  clearTimeout(retryTimers.get(tenantId));
  retryTimers.delete(tenantId);
}

/** Registers one more `badSession` close. Returns the delay before the next reconnect attempt. */
export function nextBadSessionDelay(tenantId: string): number {
  clearStableTimer(tenantId);
  const used = attempts.get(tenantId) ?? 0;
  if (used >= BAD_SESSION_RETRY_DELAYS_MS.length) return BAD_SESSION_SLOW_RETRY_MS;
  attempts.set(tenantId, used + 1);
  return BAD_SESSION_RETRY_DELAYS_MS[used]!;
}

/** Runs `retry` after `delayMs`; `resetBadSessionRetries` cancels it. */
export function scheduleBadSessionRetry(tenantId: string, delayMs: number, retry: () => void): void {
  clearRetryTimer(tenantId);
  const t = setTimeout(() => {
    retryTimers.delete(tenantId);
    retry();
  }, delayMs);
  retryTimers.set(tenantId, t);
}

/** The socket opened: forget earlier 500s only if it then stays up for STABLE_AFTER_MS. */
export function recordConnectionOpen(tenantId: string): void {
  clearStableTimer(tenantId);
  if (!attempts.has(tenantId)) return;
  const t = setTimeout(() => {
    stableTimers.delete(tenantId);
    attempts.delete(tenantId);
  }, STABLE_AFTER_MS);
  t.unref?.();
  stableTimers.set(tenantId, t);
}

/** Deliberate disconnect/reset: start from a clean budget next time. */
export function resetBadSessionRetries(tenantId: string): void {
  clearStableTimer(tenantId);
  clearRetryTimer(tenantId);
  attempts.delete(tenantId);
}
