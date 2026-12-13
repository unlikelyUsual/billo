import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { jwtVerify } from 'jose';

import { HttpError } from './errors';

export type AuthConfig = {
  /** When true, X-Billo-User is accepted without a JWT (demo ledger). */
  demoMode: boolean;
  jwtSecret: string | null;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
};

export type VerifiedUser = {
  userId: string;
  email: string | null;
};

let cachedClient: SupabaseClient | null = null;

export function loadAuthConfig(): AuthConfig {
  const demoRaw = (process.env.DEMO_MODE ?? 'true').trim().toLowerCase();
  const demoMode = demoRaw !== 'false' && demoRaw !== '0';
  return {
    demoMode,
    jwtSecret: process.env.SUPABASE_JWT_SECRET?.trim() || null,
    supabaseUrl: process.env.SUPABASE_URL?.trim() || null,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY?.trim() || null,
  };
}

/** Fail fast when leaving demo mode without the pieces needed for real users. */
export function assertProductionReady(config: AuthConfig = loadAuthConfig()): void {
  if (config.demoMode) return;
  const missing: string[] = [];
  if (!process.env.DATABASE_URL?.trim()) missing.push('DATABASE_URL');
  if ((process.env.GMAIL_REPOSITORY ?? '').trim() !== 'postgres') {
    missing.push('GMAIL_REPOSITORY=postgres');
  }
  if (!config.jwtSecret && !(config.supabaseUrl && config.supabaseAnonKey)) {
    missing.push('SUPABASE_JWT_SECRET (or SUPABASE_URL + SUPABASE_ANON_KEY)');
  }
  if (!process.env.TOKEN_ENCRYPTION_KEY?.trim()) missing.push('TOKEN_ENCRYPTION_KEY');
  if (!process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()) missing.push('GOOGLE_OAUTH_CLIENT_ID');
  if (!process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()) missing.push('GOOGLE_OAUTH_CLIENT_SECRET');
  if (missing.length > 0) {
    throw new Error(
      `DEMO_MODE=false requires: ${missing.join(', ')}. Create a Supabase project and see docs/supabase-setup.md.`,
    );
  }
}

export async function resolveUserId(
  headers: Record<string, string | string[] | undefined>,
  config: AuthConfig = loadAuthConfig(),
): Promise<string> {
  const bearer = bearerToken(headers.authorization);
  if (bearer) {
    const verified = await verifyAccessToken(bearer, config);
    return verified.userId;
  }
  if (!config.demoMode) {
    throw new HttpError(401, 'unauthorized', 'Sign in and send Authorization: Bearer <supabase access token>.');
  }
  const header = headers['x-billo-user'];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return 'demo';
  if (!isValidUserId(value)) {
    throw new HttpError(
      400,
      'invalid_user',
      'X-Billo-User must be 1 to 80 letters, numbers, underscore, or hyphen (demo), or a UUID.',
    );
  }
  return value;
}

export async function verifyAccessToken(token: string, config: AuthConfig = loadAuthConfig()): Promise<VerifiedUser> {
  if (config.jwtSecret) {
    try {
      const { payload } = await jwtVerify(token, new TextEncoder().encode(config.jwtSecret), {
        algorithms: ['HS256'],
      });
      const userId = typeof payload.sub === 'string' ? payload.sub : '';
      if (!userId || !isValidUserId(userId)) {
        throw new HttpError(401, 'unauthorized', 'Access token is missing a user id.');
      }
      const email = typeof payload.email === 'string' ? payload.email : null;
      return { userId, email };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      // Fall through to Supabase Auth API when local verify fails.
    }
  }
  if (config.supabaseUrl && config.supabaseAnonKey) {
    const client = supabaseAnon(config);
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user?.id) {
      throw new HttpError(401, 'unauthorized', 'Access token was rejected.');
    }
    return { userId: data.user.id, email: data.user.email ?? null };
  }
  throw new HttpError(401, 'unauthorized', 'Supabase auth is not configured on the API.');
}

export function isValidUserId(value: string): boolean {
  return /^[A-Za-z0-9_-]{1,80}$/.test(value);
}

export function bearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match?.[1]?.trim() || null;
}

function supabaseAnon(config: AuthConfig): SupabaseClient {
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    throw new Error('Supabase anon client requires URL and anon key.');
  }
  if (!cachedClient) {
    cachedClient = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedClient;
}
