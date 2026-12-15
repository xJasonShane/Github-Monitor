/**
 * Managed database access. Only the server process may read the platform
 * credential payload; browser code always talks to this backend.
 */
export interface DatabaseBinding {
  url: string;
  anonKey: string;
  token: string;
}

const ENV_NAME = 'TRAE_MANAGED_DATABASES';

export function getDatabase(alias = 'primary'): DatabaseBinding {
  const raw = process.env[ENV_NAME];
  if (!raw) {
    throw new Error('DATABASE_UNAVAILABLE');
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error('DATABASE_UNAVAILABLE');
  }
  const value = payload as { version?: number; databases?: Array<Record<string, unknown>> };
  if (value?.version !== 1 || !Array.isArray(value.databases)) {
    throw new Error('DATABASE_UNAVAILABLE');
  }
  const matches = value.databases.filter((item) => item?.alias === alias);
  if (matches.length !== 1) {
    throw new Error('DATABASE_UNAVAILABLE');
  }
  const found = matches[0] as { url?: unknown; anon_key?: unknown; token?: unknown };
  for (const field of ['url', 'anon_key', 'token'] as const) {
    const current = found[field];
    if (typeof current !== 'string' || current.length === 0) {
      throw new Error('DATABASE_UNAVAILABLE');
    }
  }
  return { url: String(found.url), anonKey: String(found.anon_key), token: String(found.token) };
}

function headers(binding: DatabaseBinding, extra?: Record<string, string>): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    apikey: binding.anonKey,
    Authorization: `Bearer ${binding.token}`,
    ...extra,
  };
}

export class DatabaseError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; prefer?: string } = {},
): Promise<T> {
  const binding = getDatabase();
  const response = await fetch(new URL(path, binding.url), {
    method: init.method ?? 'GET',
    headers: headers(binding, init.prefer ? { Prefer: init.prefer } : undefined),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!response.ok) {
    throw new DatabaseError('DATABASE_REQUEST_FAILED', response.status);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

export function select<T>(query: string): Promise<T> {
  return request<T>(`/rest/v1/${query}`);
}

export function insert<T>(table: string, rows: unknown[], prefer: string): Promise<T> {
  return request<T>(`/rest/v1/${table}`, { method: 'POST', body: rows, prefer });
}

export function patch<T>(query: string, values: Record<string, unknown>): Promise<T> {
  return request<T>(`/rest/v1/${query}`, {
    method: 'PATCH',
    body: values,
    prefer: 'return=representation',
  });
}

export function remove(query: string): Promise<null> {
  return request<null>(`/rest/v1/${query}`, { method: 'DELETE' });
}
