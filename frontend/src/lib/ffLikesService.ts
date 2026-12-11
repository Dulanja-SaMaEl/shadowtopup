const BASE_URL = (process.env.FF_LIKES_API_BASE_URL || 'https://fflikes.ucbot.net').replace(/\/$/, '');

function getApiKey(): string {
  return (process.env.FF_LIKES_API_KEY || '').trim();
}

export function isValidLikeUid(uid: string): boolean {
  return /^\d{7,15}$/.test(String(uid || '').trim());
}

export interface LikesAccountStatus {
  success: boolean;
  error?: string;
  account?: {
    name: string;
    is_active: boolean;
    user_type: string;
    currency: string;
    member_since?: string;
  };
  usage?: {
    user_type: string;
    currency: string;
    prepaid_balance?: number;
    prepaid_balance_display?: string;
    rate_per_100?: number;
    rate_per_100_display?: string;
    rate_per_200?: number;
    rate_per_200_display?: string;
    rate_per_success?: number;
    used_today?: number;
    total_requests_today?: number;
    can_make_request?: boolean;
    daily_limit?: number;
    remaining_today?: number;
    note?: string;
  };
  subscriptions?: {
    active: LikesSubscriptionItem[];
    total_active: number;
  };
  recent_activity?: any[];
}

export interface LikesCheckIdResult {
  success: boolean;
  error?: string;
  httpStatus?: number;
  data?: {
    uid: string;
    name: string;
    player_name?: string;
    current_likes: number;
    limit: boolean;
    eligible_now: boolean;
    eligible_at: string | null;
    hours_until_eligible: number;
    likes_delivered_last_24h: number;
    remaining_likes_capacity: number;
    last_received_at: string | null;
    first_received_in_window_at: string | null;
    window_hours: number;
  };
}

export interface LikesDeliveryResult {
  success: boolean;
  delivered: boolean;
  message: string;
  httpStatus?: number;
  playerNickname?: string;
  likesBefore?: number;
  likesAfter?: number;
  likesGiven: number;
  unitsCharged: number;
  costUsd: number;
  prepaidBalanceAfter?: number;
  subscriptionId?: string;
  raw?: any;
}

export interface LikesSubscriptionItem {
  id: string;
  target_uid: string;
  likes_per_day: number;
  total_days: number;
  days_sent: number;
  days_remaining: number;
  successful_sends?: number;
  is_active: boolean;
  is_held?: boolean;
  status_label?: string;
  next_send_at?: string;
  schedule?: string;
}

export interface LikesUidStatsResult {
  success: boolean;
  error?: string;
  data?: {
    uid: string;
    timezone?: string;
    day_boundary?: string;
    days: number;
    total_likes: number;
    daily: {
      date: string;
      likes: number;
      requests: number;
      subscription_likes: number;
      manual_likes: number;
    }[];
    subscription: LikesSubscriptionItem | null;
  };
}

function mapHttpError(status: number, apiError?: string): string {
  if (apiError && typeof apiError === 'string' && apiError.trim()) {
    return apiError.trim();
  }
  switch (status) {
    case 400:
      return 'Invalid request or Player UID (must be 7–15 digits).';
    case 401:
      return 'Likes API key missing on server.';
    case 403:
      return 'Likes API key inactive or Player UID blocked.';
    case 404:
      return 'No active subscription found for this Player UID.';
    case 429:
      return 'Daily API limit reached. Please try again after 03:30 IST.';
    case 503:
      return 'Likes service is temporarily out of daily stock or busy. Please try again later.';
    default:
      return `Likes provider error (HTTP ${status}).`;
  }
}

async function callLikesApi(path: string, params: Record<string, string | number | boolean | undefined>) {
  const apiKey = getApiKey();
  if (!apiKey) {
    return {
      ok: false,
      status: 500,
      json: { success: false, error: 'FF_LIKES_API_KEY is not configured in server environment variables.' },
    };
  }

  const search = new URLSearchParams();
  search.set('api_key', apiKey);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      search.set(k, String(v));
    }
  }

  const url = `${BASE_URL}${path}?${search.toString()}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35000);

  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = { success: false, error: text.slice(0, 200) || `HTTP ${res.status}` };
    }
    return { ok: res.ok, status: res.status, json };
  } catch (err: any) {
    return {
      ok: false,
      status: 503,
      json: {
        success: false,
        error: err?.name === 'AbortError' ? 'Likes provider request timed out.' : err?.message || 'Network error',
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function getLikesAccountStatus(): Promise<LikesAccountStatus> {
  const res = await callLikesApi('/status', {});
  if (!res.ok || !res.json?.success) {
    return {
      success: false,
      error: mapHttpError(res.status, res.json?.error || res.json?.message),
    };
  }
  return res.json as LikesAccountStatus;
}

export async function checkLikeUid(uid: string): Promise<LikesCheckIdResult> {
  const cleanUid = String(uid || '').trim();
  if (!isValidLikeUid(cleanUid)) {
    return { success: false, httpStatus: 400, error: 'Player UID must be 7–15 digits (numbers only).' };
  }
  const res = await callLikesApi('/check-id', { uid: cleanUid });
  if (!res.ok || !res.json?.success || !res.json?.data) {
    return {
      success: false,
      httpStatus: res.status,
      error: mapHttpError(res.status, res.json?.error || res.json?.message),
    };
  }
  return {
    success: true,
    httpStatus: res.status,
    data: res.json.data,
  };
}

export async function getUidLikeStats(uid: string, days: number = 30): Promise<LikesUidStatsResult> {
  const cleanUid = String(uid || '').trim();
  if (!isValidLikeUid(cleanUid)) {
    return { success: false, error: 'Player UID must be 7–15 digits (numbers only).' };
  }
  const safeDays = Math.min(30, Math.max(1, Math.floor(Number(days) || 30)));
  const res = await callLikesApi('/uid-stats', { uid: cleanUid, days: safeDays });
  if (!res.ok || !res.json?.success) {
    return {
      success: false,
      error: mapHttpError(res.status, res.json?.error || res.json?.message),
    };
  }
  return res.json as LikesUidStatsResult;
}

export async function listLikesSubscriptions(activeOnly: boolean = false): Promise<{
  success: boolean;
  data: LikesSubscriptionItem[];
  error?: string;
}> {
  const res = await callLikesApi('/subscriptions', activeOnly ? { active_only: 'true' } : {});
  if (!res.ok || !res.json?.success) {
    return {
      success: false,
      data: [],
      error: mapHttpError(res.status, res.json?.error || res.json?.message),
    };
  }
  return {
    success: true,
    data: Array.isArray(res.json.data) ? res.json.data : [],
  };
}

export async function cancelLikesSubscription(params: { uid?: string; id?: string }): Promise<{
  success: boolean;
  data?: any;
  error?: string;
}> {
  const query: Record<string, string | undefined> = {};
  if (params.id) query.id = String(params.id).trim();
  else if (params.uid) {
    const cleanUid = String(params.uid).trim();
    if (!isValidLikeUid(cleanUid)) {
      return { success: false, error: 'Player UID must be 7–15 digits.' };
    }
    query.uid = cleanUid;
  } else {
    return { success: false, error: 'Subscription ID or Player UID is required.' };
  }

  const res = await callLikesApi('/subscribe/cancel', query);
  if (!res.ok || !res.json?.success) {
    return {
      success: false,
      error: mapHttpError(res.status, res.json?.error || res.json?.message),
    };
  }
  return { success: true, data: res.json.data };
}

export async function dispatchInstantLikes(
  uid: string,
  tier: 'like_100' | 'like_200',
  unitRateUsd: number = 0.032
): Promise<LikesDeliveryResult> {
  const cleanUid = String(uid || '').trim();
  if (!isValidLikeUid(cleanUid)) {
    return {
      success: false,
      delivered: false,
      message: 'Player UID must be 7–15 digits (numbers only).',
      likesGiven: 0,
      unitsCharged: 0,
      costUsd: 0,
    };
  }

  const endpoint = tier === 'like_200' ? '/like200' : '/like';
  const res = await callLikesApi(endpoint, { uid: cleanUid, server_name: 'BD' });

  if (!res.ok || !res.json?.success || !res.json?.data) {
    return {
      success: false,
      delivered: false,
      httpStatus: res.status,
      message: mapHttpError(res.status, res.json?.error || res.json?.message),
      likesGiven: 0,
      unitsCharged: 0,
      costUsd: 0,
      raw: res.json,
    };
  }

  const d = res.json.data;
  const likesGiven = Number(d.LikesGivenByAPI ?? d.likes_given ?? 0);
  const likesBefore = d.LikesbeforeCommand !== undefined ? Number(d.LikesbeforeCommand) : undefined;
  const likesAfter = d.LikesafterCommand !== undefined ? Number(d.LikesafterCommand) : undefined;
  const statusVal = Number(d.status ?? 0);
  const unitsCharged = Number(d.counted_toward_limit ?? (statusVal === 1 ? (tier === 'like_200' ? 2 : 1) : 0));
  const prepaidAfter =
    d.prepaid_balance !== undefined && Number.isFinite(Number(d.prepaid_balance))
      ? Number(d.prepaid_balance)
      : undefined;

  // CRITICAL GUARD: status=2 or LikesGivenByAPI <= 0 means ZERO likes delivered (not charged by API)
  if (statusVal !== 1 || likesGiven <= 0) {
    return {
      success: false,
      delivered: false,
      httpStatus: res.status,
      playerNickname: d.PlayerNickname || undefined,
      likesBefore,
      likesAfter,
      likesGiven: 0,
      unitsCharged: 0,
      costUsd: 0,
      prepaidBalanceAfter: prepaidAfter,
      message:
        d.message ||
        'No likes were delivered (target UID may have reached its 24h cap or is ineligible right now).',
      raw: res.json,
    };
  }

  const costUsd = Number((unitsCharged * unitRateUsd).toFixed(4));

  return {
    success: true,
    delivered: true,
    httpStatus: res.status,
    playerNickname: d.PlayerNickname || undefined,
    likesBefore,
    likesAfter,
    likesGiven,
    unitsCharged,
    costUsd,
    prepaidBalanceAfter: prepaidAfter,
    message: `Delivered +${likesGiven} likes to ${d.PlayerNickname || cleanUid} (${likesBefore ?? '?'} → ${likesAfter ?? '?'}).`,
    raw: res.json,
  };
}

export async function dispatchLikesSubscription(
  uid: string,
  days: number,
  likesPerDay: 100 | 200,
  unitRateUsd: number = 0.032
): Promise<LikesDeliveryResult> {
  const cleanUid = String(uid || '').trim();
  if (!isValidLikeUid(cleanUid)) {
    return {
      success: false,
      delivered: false,
      message: 'Player UID must be 7–15 digits (numbers only).',
      likesGiven: 0,
      unitsCharged: 0,
      costUsd: 0,
    };
  }

  const safeDays = Math.max(1, Math.min(90, Math.floor(Number(days) || 7)));
  const safeLikes: 100 | 200 = likesPerDay === 200 ? 200 : 100;

  const res = await callLikesApi('/subscribe', {
    uid: cleanUid,
    days: safeDays,
    likes: safeLikes,
  });

  if (!res.ok || !res.json?.success || !res.json?.data) {
    return {
      success: false,
      delivered: false,
      httpStatus: res.status,
      message: mapHttpError(res.status, res.json?.error || res.json?.message),
      likesGiven: 0,
      unitsCharged: 0,
      costUsd: 0,
      raw: res.json,
    };
  }

  const d = res.json.data;
  const firstSend = d.first_send || {};
  const likesGiven = Number(firstSend.likes_given ?? 0);
  const unitsPerDay = safeLikes === 200 ? 2 : 1;
  const estimatedTotalUnits = safeDays * unitsPerDay;
  const estimatedTotalCostUsd = Number((estimatedTotalUnits * unitRateUsd).toFixed(4));

  return {
    success: true,
    delivered: true,
    httpStatus: res.status,
    likesGiven,
    unitsCharged: estimatedTotalUnits,
    costUsd: estimatedTotalCostUsd,
    subscriptionId: d.id ? String(d.id) : undefined,
    message:
      d.message ||
      `Daily ${safeLikes} likes subscription activated for ${safeDays} days (runs daily at 03:30 IST).`,
    raw: res.json,
  };
}
