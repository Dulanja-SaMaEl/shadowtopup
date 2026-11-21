/**
 * High-performance In-Memory Sliding Window Rate Limiter & Security Attempt Tracker
 * Designed for Next.js App Router serverless & edge runtimes.
 */

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

interface AttemptRecord {
  attempts: number;
  lockedUntil?: number;
}

// Global in-memory storage maps (retained across requests in the warm runtime)
const ipRateLimitStore = new Map<string, RateLimitRecord>();
const attemptStore = new Map<string, AttemptRecord>();

// Periodic memory cleanup to prevent memory leaks from inactive IPs (runs every 5 minutes)
const CLEANUP_INTERVAL = 5 * 60 * 1000;
let lastCleanup = Date.now();

function purgeExpiredRecords() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;

  for (const [key, rec] of ipRateLimitStore.entries()) {
    if (now > rec.resetAt) {
      ipRateLimitStore.delete(key);
    }
  }

  for (const [key, rec] of attemptStore.entries()) {
    if (rec.lockedUntil && now > rec.lockedUntil) {
      attemptStore.delete(key);
    }
  }
}

/**
 * Standard Sliding Window Rate Limiter
 * @param identifier Unique key (e.g. IP address, email, or user ID)
 * @param maxRequests Maximum allowed requests within window
 * @param windowMs Window duration in milliseconds (default: 60,000ms = 1 min)
 */
export function checkRateLimit(
  identifier: string,
  maxRequests: number,
  windowMs: number = 60 * 1000
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  purgeExpiredRecords();

  const now = Date.now();
  const record = ipRateLimitStore.get(identifier);

  if (!record || now > record.resetAt) {
    ipRateLimitStore.set(identifier, {
      count: 1,
      resetAt: now + windowMs,
    });
    return {
      allowed: true,
      remaining: maxRequests - 1,
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    };
  }

  if (record.count >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  record.count += 1;
  return {
    allowed: true,
    remaining: maxRequests - record.count,
    retryAfterSeconds: Math.max(1, Math.ceil((record.resetAt - now) / 1000)),
  };
}

/**
 * Failed Attempts Security Lockout Tracker
 * Used to protect OTP verification, passwords, and voucher redemption from brute-force attacks.
 * @param key Unique key (e.g. token hash, user ID, or IP)
 * @param maxAttempts Maximum allowed failed attempts before lockout (default: 5)
 * @param lockDurationMs Lockout duration when max attempts exceeded (default: 15 minutes)
 */
export function trackFailedAttempt(
  key: string,
  maxAttempts: number = 5,
  lockDurationMs: number = 15 * 60 * 1000
): { isLocked: boolean; remainingAttempts: number; lockRemainingSeconds: number } {
  purgeExpiredRecords();

  const now = Date.now();
  let record = attemptStore.get(key);

  if (!record) {
    record = { attempts: 0 };
    attemptStore.set(key, record);
  }

  // Check if currently locked
  if (record.lockedUntil && now < record.lockedUntil) {
    return {
      isLocked: true,
      remainingAttempts: 0,
      lockRemainingSeconds: Math.ceil((record.lockedUntil - now) / 1000),
    };
  }

  record.attempts += 1;

  if (record.attempts >= maxAttempts) {
    record.lockedUntil = now + lockDurationMs;
    return {
      isLocked: true,
      remainingAttempts: 0,
      lockRemainingSeconds: Math.ceil(lockDurationMs / 1000),
    };
  }

  return {
    isLocked: false,
    remainingAttempts: Math.max(0, maxAttempts - record.attempts),
    lockRemainingSeconds: 0,
  };
}

/**
 * Clears attempt tracking upon successful verification
 */
export function clearFailedAttempts(key: string): void {
  attemptStore.delete(key);
}

/**
 * Helper to safely extract client IP from NextRequest headers
 */
export function getClientIp(headers: Headers): string {
  const forwardedFor = headers.get('x-forwarded-for');
  if (forwardedFor) {
    const firstIp = forwardedFor.split(',')[0].trim();
    if (firstIp) return firstIp;
  }
  return headers.get('x-real-ip') || '127.0.0.1';
}
