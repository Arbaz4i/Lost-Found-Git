import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  readLocalImageInlinePart,
  sanitizeAssistantOutput,
  sanitizeEmailRecipients,
  sanitizeEmailSubject,
  validateImageDataUrl,
} from '../server/validation';
import { createRateLimiter, validateFirebaseTokenClaims } from '../server/security';

describe('Server Validation & Security Controls', () => {
  it('accepts authentic PNG and JPEG binary signatures and rejects spoofed HTML/SVG data URLs', () => {
    // Authentic minimal PNG signature bytes
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const validPng = `data:image/png;base64,${pngBytes.toString('base64')}`;
    const pngResult = validateImageDataUrl(validPng);
    expect(pngResult.ok).toBe(true);
    if (pngResult.ok) {
      expect(pngResult.ext).toBe('png');
    }

    // Authentic JPEG magic header
    const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const validJpg = `data:image/jpeg;base64,${jpgBytes.toString('base64')}`;
    expect(validateImageDataUrl(validJpg).ok).toBe(true);

    // Spoofed <script> XSS payload labeled as image/png
    const spoofedBytes = Buffer.from('<svg onload="alert(1)"></svg>', 'utf8');
    const spoofedPng = `data:image/png;base64,${spoofedBytes.toString('base64')}`;
    const rejected = validateImageDataUrl(spoofedPng);
    expect(rejected.ok).toBe(false);

    // Direct SVG MIME rejection
    const directSvg = `data:image/svg+xml;base64,${spoofedBytes.toString('base64')}`;
    expect(validateImageDataUrl(directSvg).ok).toBe(false);
  });

  it('prevents path traversal when resolving local image attachments', () => {
    const dirs = {
      uploadsDir: path.resolve(process.cwd(), 'uploads'),
      srcImagesDir: path.resolve(process.cwd(), 'src', 'assets', 'images'),
      distImagesDir: path.resolve(process.cwd(), 'dist', 'src', 'assets', 'images'),
    };
    expect(readLocalImageInlinePart('/api/uploads/../../etc/passwd', dirs)).toBeNull();
    expect(readLocalImageInlinePart('/src/assets/images/../secrets.json', dirs)).toBeNull();
    expect(readLocalImageInlinePart('https://169.254.169.254/latest/meta-data/', dirs)).toBeNull();
  });

  it('strips CR/LF email header injection and deduplicates recipients', () => {
    const poisonedSubject = 'Lost Backpack\r\nBcc: evil@attacker.com\nX-Inject: 1';
    expect(sanitizeEmailSubject(poisonedSubject)).not.toMatch(/[\r\n]/);

    const cleanList = sanitizeEmailRecipients([
      'alice@oakridge.edu',
      'ALICE@oakridge.edu',
      'bad-email\r\n',
      'bob@oakridge.edu',
    ]);
    expect(cleanList).toEqual(['alice@oakridge.edu', 'bob@oakridge.edu']);
  });

  it('validates Firebase JWT claims strictly against projectId and expiration', () => {
    const now = 1_750_000_000;
    const validAdminClaims = {
      aud: 'proj-123',
      iss: 'https://securetoken.google.com/proj-123',
      sub: 'uid_admin_1',
      email: 'loxesanimation@gmail.com',
      email_verified: true,
      iat: now - 60,
      exp: now + 3600,
    };

    const verified = validateFirebaseTokenClaims(validAdminClaims, 'proj-123', now);
    expect(verified).toEqual({
      uid: 'uid_admin_1',
      email: 'loxesanimation@gmail.com',
      emailVerified: true,
      isBootstrappedAdmin: true,
    });

    // Wrong project audience
    expect(validateFirebaseTokenClaims(validAdminClaims, 'other-proj', now)).toBeNull();
    // Expired token
    expect(
      validateFirebaseTokenClaims({ ...validAdminClaims, exp: now - 10 }, 'proj-123', now)
    ).toBeNull();
    // Forged issuer
    expect(
      validateFirebaseTokenClaims(
        { ...validAdminClaims, iss: 'https://evil.example.com' },
        'proj-123',
        now
      )
    ).toBeNull();
  });

  it('enforces role gates and catalog ID integrity in assistant action sanitization', () => {
    const result = sanitizeAssistantOutput(
      {
        reply: 'Check these options.',
        reasoningSummary: 'Checked verified status and catalog.',
        recommendedActions: [
          { type: 'navigate', label: 'Open Admin', view: 'admin' },
          { type: 'inspect_item', label: 'Open Fake Item', itemId: 'invented_id_999' },
          { type: 'inspect_item', label: 'Inspect Backpack', itemId: 'item_real_1' },
          { type: 'open_report', label: 'Post Report', reportType: 'lost' },
        ],
        hasDraftPost: true,
        draftPost: {
          type: 'lost',
          title: 'Blue Backpack',
          category: 'InvalidCategoryInject',
          location: 'Library',
        },
      },
      {
        validItemIds: new Set(['item_real_1']),
        isSignedIn: true,
        isVerifiedUser: false,
        isAdminUser: false,
      }
    );

    // Non-admin must NOT receive 'admin' view navigation
    expect(result.recommendedActions.some((a) => a.view === 'admin')).toBe(false);
    // Non-existent item IDs must be stripped
    expect(result.recommendedActions.some((a) => a.itemId === 'invented_id_999')).toBe(false);
    // Real item inspect remains intact
    expect(result.recommendedActions.some((a) => a.itemId === 'item_real_1')).toBe(true);
    // Unverified user 'open_report' converts to 'open_auth'
    expect(result.recommendedActions.some((a) => a.type === 'open_auth')).toBe(true);
    // Disallowed draft category falls back safely to 'Other'
    expect(result.draftPost?.category).toBe('Other');
  });

  it('enforces sliding-window rate limits per client IP', () => {
    const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 2 });
    expect(limiter.check('10.0.0.1', 1000).allowed).toBe(true);
    expect(limiter.check('10.0.0.1', 1100).allowed).toBe(true);
    const blocked = limiter.check('10.0.0.1', 1200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    // Separate IP unaffected
    expect(limiter.check('10.0.0.2', 1200).allowed).toBe(true);
    // Window expiry allows again
    expect(limiter.check('10.0.0.1', 2100).allowed).toBe(true);
  });
});
