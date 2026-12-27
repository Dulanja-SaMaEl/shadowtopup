export interface FFGloryCredentials {
  baseUrl?: string;
  apiKey?: string;
  masterKey?: string;
}

export interface GloryAccountMe {
  success: boolean;
  error?: string;
  cloudflareBlocked?: boolean;
  username?: string;
  basic_credits: number;
  premium_credits: number;
  raw?: any;
}

export interface GloryGroupItem {
  group_id: string;
  clan_id: string;
  region: string;
  status: string;
  container_count?: number;
  running_count?: number;
  created_at?: string;
  uptime?: string;
  raw?: any;
}

export interface GloryLaunchResult {
  success: boolean;
  launched: boolean;
  groupId?: string;
  botCount?: number;
  message: string;
  httpStatus?: number;
  cloudflareBlocked?: boolean;
  raw?: any;
}

export interface GloryActionResult {
  success: boolean;
  message: string;
  gloryPoints?: number;
  httpStatus?: number;
  cloudflareBlocked?: boolean;
  raw?: any;
}

export function isValidClanId(clanId: string): boolean {
  return /^\d{5,15}$/.test(String(clanId || '').trim());
}

export function isSafeHttpsApiBaseUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function resolveGloryCredentials(override?: FFGloryCredentials) {
  const candidateBase = (
    override?.baseUrl ||
    process.env.FF_GLORY_API_BASE_URL ||
    'https://ffglory.pro'
  )
    .trim()
    .replace(/\/$/, '');
  const baseUrl = isSafeHttpsApiBaseUrl(candidateBase) ? candidateBase : 'https://ffglory.pro';
  const apiKey = (override?.apiKey || process.env.FF_GLORY_API_KEY || '').trim();
  const masterKey = (override?.masterKey || process.env.FF_GLORY_MASTER_KEY || '').trim();
  return { baseUrl, apiKey, masterKey };
}

function mapGloryHttpError(status: number, apiError?: string): string {
  if (apiError && typeof apiError === 'string' && apiError.trim()) {
    return apiError.trim();
  }
  switch (status) {
    case 400:
      return 'Invalid Guild ID, region, or request parameters.';
    case 401:
      return 'Unauthorized: Invalid FFGlory account API key.';
    case 402:
      return 'Insufficient FFGlory credits (basic/premium). Please top up your FFGlory reseller balance.';
    case 403:
      return 'Forbidden: Invalid x-api-key master key, group limit reached, or Cloudflare blocked the request.';
    case 404:
      return 'Target glory group not found or does not belong to this account.';
    case 409:
      return 'Conflict: An operation or glory group is already in progress for this clan.';
    case 429:
      return 'FFGlory API rate limit reached. Please retry in a moment.';
    default:
      return `FFGlory API error (HTTP ${status}).`;
  }
}

export function extractGloryPoints(payload: any): number | undefined {
  if (payload === null || payload === undefined) return undefined;
  if (typeof payload === 'number' && Number.isFinite(payload)) return Math.floor(payload);
  if (typeof payload !== 'object') return undefined;

  const candidates = [
    payload.current_glory,
    payload.glory,
    payload.total_glory,
    payload.glory_points,
    payload.points,
    payload.clan_glory,
    payload.data?.current_glory,
    payload.data?.glory,
    payload.data?.total_glory,
    payload.data?.points,
    payload.result?.glory,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (c !== undefined && c !== null && c !== '' && Number.isFinite(n) && n >= 0) {
      return Math.floor(n);
    }
  }
  return undefined;
}

async function callGloryApi(
  method: 'GET' | 'POST',
  path: string,
  options?: {
    body?: Record<string, any>;
    requireAuth?: boolean;
    credentials?: FFGloryCredentials;
    timeoutMs?: number;
  }
) {
  const { baseUrl, apiKey, masterKey } = resolveGloryCredentials(options?.credentials);
  const requireAuth = options?.requireAuth !== false;

  if (requireAuth && (!apiKey || !masterKey)) {
    return {
      ok: false,
      status: 500,
      cloudflareBlocked: false,
      json: {
        error:
          'FFGlory API credentials are not configured. Set FF_GLORY_API_KEY & FF_GLORY_MASTER_KEY in Admin Settings or Vercel env.',
      },
    };
  }

  const url = new URL(`${baseUrl}${path}`);
  if (requireAuth && apiKey) {
    url.searchParams.set('api_key', apiKey);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (masterKey) {
    headers['x-api-key'] = masterKey;
  }
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options?.timeoutMs || 25000);

  try {
    const res = await fetch(url.toString(), {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(options?.body || {}) : undefined,
      cache: 'no-store',
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    const looksLikeCloudflare =
      contentType.includes('text/html') &&
      (text.includes('Just a moment') ||
        text.includes('cf-browser-verification') ||
        text.includes('cloudflare'));

    if (looksLikeCloudflare) {
      return {
        ok: false,
        status: res.status,
        cloudflareBlocked: true,
        json: {
          error:
            'FFGlory server returned a Cloudflare anti-bot challenge to this server IP. Ask FFGlory support for an API-whitelisted endpoint/subdomain or IP allowlist.',
        },
      };
    }

    let json: any;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { error: text.slice(0, 220) || `HTTP ${res.status}` };
    }

    return { ok: res.ok, status: res.status, cloudflareBlocked: false, json };
  } catch (err: any) {
    return {
      ok: false,
      status: 503,
      cloudflareBlocked: false,
      json: {
        error:
          err?.name === 'AbortError'
            ? 'FFGlory API request timed out.'
            : err?.message || 'Network error connecting to FFGlory.',
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function getGloryAccountMe(credentials?: FFGloryCredentials): Promise<GloryAccountMe> {
  const res = await callGloryApi('GET', '/api/auth/me', { credentials });
  if (!res.ok) {
    return {
      success: false,
      cloudflareBlocked: res.cloudflareBlocked,
      error: mapGloryHttpError(res.status, res.json?.error || res.json?.message || res.json?.detail),
      basic_credits: 0,
      premium_credits: 0,
      raw: res.json,
    };
  }
  return {
    success: true,
    username: res.json?.username || res.json?.user?.username || 'Reseller',
    basic_credits: Number(res.json?.basic_credits ?? res.json?.credits?.basic ?? 0),
    premium_credits: Number(res.json?.premium_credits ?? res.json?.credits?.premium ?? 0),
    raw: res.json,
  };
}

export async function getGloryPricing(credentials?: FFGloryCredentials): Promise<{
  success: boolean;
  data?: any;
  cloudflareBlocked?: boolean;
  error?: string;
}> {
  const res = await callGloryApi('GET', '/api/pricing', { credentials, requireAuth: false });
  if (!res.ok) {
    return {
      success: false,
      cloudflareBlocked: res.cloudflareBlocked,
      error: mapGloryHttpError(res.status, res.json?.error || res.json?.message),
    };
  }
  return { success: true, data: res.json };
}

export async function launchAutoClanGroup(
  region: string,
  clanId: string,
  credentials?: FFGloryCredentials
): Promise<GloryLaunchResult> {
  const cleanClan = String(clanId || '').trim();
  const cleanRegion = String(region || '').trim().toLowerCase();

  if (!isValidClanId(cleanClan)) {
    return {
      success: false,
      launched: false,
      message: 'Guild / Clan ID must be 5–15 numeric digits.',
    };
  }
  if (!cleanRegion) {
    return {
      success: false,
      launched: false,
      message: 'Target region is required.',
    };
  }

  const res = await callGloryApi('POST', '/api/client/auto-clan-group', {
    credentials,
    body: {
      region: cleanRegion,
      clan_id: cleanClan,
    },
  });

  if (!res.ok) {
    return {
      success: false,
      launched: false,
      httpStatus: res.status,
      cloudflareBlocked: res.cloudflareBlocked,
      message: mapGloryHttpError(res.status, res.json?.error || res.json?.message || res.json?.detail),
      raw: res.json,
    };
  }

  const groupId = String(res.json?.group_id || res.json?.id || '').trim();
  const botCount = Number(res.json?.bot_count ?? res.json?.container_count ?? 0);

  if (!groupId && res.json?.success === false) {
    return {
      success: false,
      launched: false,
      httpStatus: res.status,
      message: res.json?.error || res.json?.message || 'FFGlory declined to launch the group.',
      raw: res.json,
    };
  }

  return {
    success: true,
    launched: true,
    httpStatus: res.status,
    groupId: groupId || undefined,
    botCount: Number.isFinite(botCount) ? botCount : 0,
    message: groupId
      ? `Glory bot group #${groupId} launched for Guild ${cleanClan} (${cleanRegion.toUpperCase()}).`
      : `Glory bot group launched for Guild ${cleanClan} (${cleanRegion.toUpperCase()}).`,
    raw: res.json,
  };
}

export async function listMyGloryGroups(credentials?: FFGloryCredentials): Promise<{
  success: boolean;
  groups: GloryGroupItem[];
  cloudflareBlocked?: boolean;
  error?: string;
}> {
  const res = await callGloryApi('GET', '/api/client/my-groups', { credentials });
  if (!res.ok) {
    return {
      success: false,
      groups: [],
      cloudflareBlocked: res.cloudflareBlocked,
      error: mapGloryHttpError(res.status, res.json?.error || res.json?.message || res.json?.detail),
    };
  }

  const arr = Array.isArray(res.json)
    ? res.json
    : Array.isArray(res.json?.groups)
    ? res.json.groups
    : Array.isArray(res.json?.data)
    ? res.json.data
    : [];

  const groups: GloryGroupItem[] = arr.map((g: any) => ({
    group_id: String(g.group_id || g.id || ''),
    clan_id: String(g.clan_id || ''),
    region: String(g.region || ''),
    status: String(g.status || 'unknown'),
    container_count: g.container_count !== undefined ? Number(g.container_count) : undefined,
    running_count: g.running_count !== undefined ? Number(g.running_count) : undefined,
    created_at: g.created_at ? String(g.created_at) : undefined,
    uptime: g.uptime ? String(g.uptime) : undefined,
    raw: g,
  }));

  return { success: true, groups };
}

export async function performGloryGroupAction(
  groupId: string,
  action: 'get-glory' | 'stop' | 'restart' | 'delete',
  credentials?: FFGloryCredentials
): Promise<GloryActionResult> {
  const cleanId = String(groupId || '').trim();
  if (!cleanId) {
    return { success: false, message: 'group_id is required.' };
  }

  const res = await callGloryApi('POST', '/api/client/group-action', {
    credentials,
    body: {
      action,
      group_id: cleanId,
    },
  });

  if (!res.ok) {
    return {
      success: false,
      httpStatus: res.status,
      cloudflareBlocked: res.cloudflareBlocked,
      message: mapGloryHttpError(res.status, res.json?.error || res.json?.message || res.json?.detail),
      raw: res.json,
    };
  }

  const gloryPoints = action === 'get-glory' ? extractGloryPoints(res.json) : undefined;
  return {
    success: true,
    httpStatus: res.status,
    gloryPoints,
    message:
      res.json?.message ||
      (action === 'get-glory' && gloryPoints !== undefined
        ? `Live Glory: ${gloryPoints.toLocaleString()}`
        : `Action "${action}" executed on group ${cleanId}.`),
    raw: res.json,
  };
}

export async function getGloryNotifications(credentials?: FFGloryCredentials): Promise<{
  success: boolean;
  notifications: any[];
  cloudflareBlocked?: boolean;
  error?: string;
}> {
  const res = await callGloryApi('GET', '/api/client/notifications', { credentials });
  if (!res.ok) {
    return {
      success: false,
      notifications: [],
      cloudflareBlocked: res.cloudflareBlocked,
      error: mapGloryHttpError(res.status, res.json?.error || res.json?.message),
    };
  }
  const items = Array.isArray(res.json)
    ? res.json
    : Array.isArray(res.json?.notifications)
    ? res.json.notifications
    : [];
  return { success: true, notifications: items };
}

export async function getGloryTransactions(credentials?: FFGloryCredentials): Promise<{
  success: boolean;
  transactions: any[];
  cloudflareBlocked?: boolean;
  error?: string;
}> {
  const res = await callGloryApi('GET', '/api/client/transactions', { credentials });
  if (!res.ok) {
    return {
      success: false,
      transactions: [],
      cloudflareBlocked: res.cloudflareBlocked,
      error: mapGloryHttpError(res.status, res.json?.error || res.json?.message),
    };
  }
  const items = Array.isArray(res.json)
    ? res.json
    : Array.isArray(res.json?.transactions)
    ? res.json.transactions
    : [];
  return { success: true, transactions: items };
}
