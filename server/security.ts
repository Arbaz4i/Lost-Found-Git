import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';

const BOOTSTRAPPED_ADMIN_EMAIL = 'loxesanimation@gmail.com';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export interface VerifiedFirebaseCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  isBootstrappedAdmin: boolean;
}

export interface FirebaseRuntimeConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

export function loadFirebaseRuntimeConfig(): FirebaseRuntimeConfig {
  let fileConfig: { projectId?: string; firestoreDatabaseId?: string } = {};
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
    }
  } catch {
    // Fallback to environment variables
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    fileConfig.projectId ||
    '';
  const firestoreDatabaseId =
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    fileConfig.firestoreDatabaseId ||
    '(default)';

  return { projectId, firestoreDatabaseId };
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const json = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(json) as T;
}

export interface JwtClaims {
  aud?: string;
  iss?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean;
  exp?: number;
  iat?: number;
  auth_time?: number;
}

/**
 * Pure claim validation for Firebase ID tokens (RS256 against projectId).
 */
export function validateFirebaseTokenClaims(
  claims: JwtClaims,
  projectId: string,
  nowSec = Math.floor(Date.now() / 1000)
): VerifiedFirebaseCaller | null {
  if (!projectId) return null;
  if (claims.aud !== projectId) return null;
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof claims.sub !== 'string' || claims.sub.length === 0 || claims.sub.length > 128) {
    return null;
  }
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) return null;
  if (typeof claims.iat !== 'number' || claims.iat > nowSec + 300) return null;
  if (typeof claims.auth_time === 'number' && claims.auth_time > nowSec + 300) return null;

  const email = typeof claims.email === 'string' ? claims.email : '';
  const emailVerified = Boolean(claims.email_verified);
  const isBootstrappedAdmin =
    emailVerified && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  return {
    uid: claims.sub,
    email,
    emailVerified,
    isBootstrappedAdmin,
  };
}

let certCache: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAtMs) {
    return certCache.certs;
  }

  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status}).`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const certs = (await res.json()) as Record<string, string>;

  certCache = {
    certs,
    expiresAtMs: now + Math.max(60_000, ttlMs),
  };
  return certs;
}

/**
 * Cryptographically verifies a Firebase Auth ID Token (RS256) using Google's
 * SecureToken X.509 certificates without requiring a service account key.
 */
export async function verifyFirebaseBearerToken(
  authHeader: string | undefined
): Promise<VerifiedFirebaseCaller | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let claims: JwtClaims;
  try {
    header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
    claims = decodeBase64UrlJson<JwtClaims>(payloadB64);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const { projectId } = loadFirebaseRuntimeConfig();
  const preliminary = validateFirebaseTokenClaims(claims, projectId);
  if (!preliminary) return null;

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    return null;
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = Buffer.from(sigB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const valid = verifier.verify(certPem, signature);
  return valid ? preliminary : null;
}

/**
 * Checks whether a verified user holds an entry in /admins/{uid} using the caller's
 * own Firebase token (allowed by firestore.rules for signed-in users).
 */
export async function checkFirestoreAdminRoster(
  uid: string,
  authHeader: string | undefined
): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const { projectId, firestoreDatabaseId } = loadFirebaseRuntimeConfig();
  if (!projectId) return false;
  const dbId = firestoreDatabaseId || '(default)';
  const safeUid = encodeURIComponent(uid);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/admins/${safeUid}`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: authHeader },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface AuthenticatedRequest extends Request {
  verifiedUser?: VerifiedFirebaseCaller;
}

export function requireVerifiedAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.header('authorization');
  void verifyFirebaseBearerToken(authHeader)
    .then((caller) => {
      if (!caller) {
        res.status(401).json({
          error: 'Authentication required. Please sign in with your campus account.',
        });
        return;
      }
      if (!caller.emailVerified) {
        res.status(403).json({
          error: 'Email verification is required before performing this action.',
        });
        return;
      }
      req.verifiedUser = caller;
      next();
    })
    .catch((err) => {
      console.error('Auth verification error:', err);
      res.status(401).json({ error: 'Unable to verify session token. Please sign in again.' });
    });
}

/**
 * In-memory sliding-window per-IP rate limiter for API routes.
 */
export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const hits = new Map<string, number[]>();

  return {
    check(key: string, nowMs = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
      const cutoff = nowMs - options.windowMs;
      const existing = hits.get(key) || [];
      const recent = existing.filter((ts) => ts > cutoff);

      if (recent.length >= options.maxRequests) {
        const oldest = recent[0] ?? nowMs;
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + options.windowMs - nowMs) / 1000));
        hits.set(key, recent);
        return { allowed: false, retryAfterSeconds };
      }

      recent.push(nowMs);
      hits.set(key, recent);

      if (hits.size > 5000) {
        for (const [k, timestamps] of hits.entries()) {
          if (timestamps.every((t) => t <= cutoff)) {
            hits.delete(k);
          }
        }
      }

      return { allowed: true, retryAfterSeconds: 0 };
    },
    middleware(req: Request, res: Response, next: NextFunction): void {
      const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
      const result = this.check(clientKey);
      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many requests in a short period. Please wait a moment and try again.',
        });
        return;
      }
      next();
    },
  };
}

/**
 * Sets baseline browser security headers compatible with AI Studio iframe embedding
 * (deliberately omits X-Frame-Options).
 */
export function applySecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self)');
  next();
}
