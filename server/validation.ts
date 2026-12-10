import fs from 'fs';
import path from 'path';

export const ALLOWED_CATEGORIES = new Set([
  'Electronics',
  'Apparel',
  'Bags & Books',
  'Keys & IDs',
  'Bottles & Gear',
  'Other',
]);

export const ALLOWED_VIEWS = new Set([
  'browse',
  'locator',
  'my-items',
  'claims',
  'alerts',
  'admin',
]);

export interface ImageValidationResult {
  ok: true;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
  buffer: Buffer;
}

export interface ImageValidationError {
  ok: false;
  error: string;
}

/**
 * Validates base64 image data URL format, size (<4MB), and binary magic bytes
 * so disguised non-image payloads cannot be written to disk.
 */
export function validateImageDataUrl(dataUrl: unknown): ImageValidationResult | ImageValidationError {
  if (typeof dataUrl !== 'string') {
    return { ok: false, error: 'Invalid image payload.' };
  }

  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { ok: false, error: 'Only JPEG, PNG, and WebP images are supported.' };
  }

  const rawMime = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > 4 * 1024 * 1024) {
    return { ok: false, error: 'Image must be between 1 byte and 4 MB.' };
  }

  const isJpeg =
    buffer.byteLength >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.byteLength >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isWebp =
    buffer.byteLength >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (rawMime === 'image/png') {
    if (!isPng) {
      return { ok: false, error: 'Image content does not match PNG file signature.' };
    }
    return { ok: true, mime: 'image/png', ext: 'png', buffer };
  }

  if (rawMime === 'image/webp') {
    if (!isWebp) {
      return { ok: false, error: 'Image content does not match WebP file signature.' };
    }
    return { ok: true, mime: 'image/webp', ext: 'webp', buffer };
  }

  if (!isJpeg) {
    return { ok: false, error: 'Image content does not match JPEG file signature.' };
  }
  return { ok: true, mime: 'image/jpeg', ext: 'jpg', buffer };
}

/**
 * Strips CR/LF control sequences from email subjects to prevent header injection.
 */
export function sanitizeEmailSubject(subject: string): string {
  return subject.replace(/[\r\n\0]+/g, ' ').trim().slice(0, 160);
}

/**
 * Normalizes and deduplicates recipient email addresses with strict caps.
 */
export function sanitizeEmailRecipients(to: unknown, maxRecipients = 50): string[] {
  if (!Array.isArray(to)) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of to) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().replace(/[\r\n\0]/g, '');
    if (trimmed.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
    if (out.length >= maxRecipients) break;
  }

  return out;
}

/**
 * Confines local image lookups strictly to the uploads directory or bundled assets directory.
 */
export function readLocalImageInlinePart(
  photoUrl: string | undefined,
  dirs: { uploadsDir: string; srcImagesDir: string; distImagesDir: string }
): { inlineData: { mimeType: string; data: string } } | null {
  if (!photoUrl || typeof photoUrl !== 'string') return null;

  let candidateDirs: string[] = [];
  let relFile: string | null = null;

  if (photoUrl.startsWith('/api/uploads/')) {
    candidateDirs = [dirs.uploadsDir];
    relFile = photoUrl.slice('/api/uploads/'.length);
  } else if (photoUrl.startsWith('/src/assets/images/')) {
    candidateDirs = [dirs.srcImagesDir, dirs.distImagesDir];
    relFile = photoUrl.slice('/src/assets/images/'.length);
  }

  if (
    candidateDirs.length === 0 ||
    !relFile ||
    relFile.includes('..') ||
    !/^[a-zA-Z0-9_.\-]+$/.test(relFile)
  ) {
    return null;
  }

  for (const baseDir of candidateDirs) {
    const resolvedPath = path.resolve(baseDir, relFile);
    if (resolvedPath.startsWith(baseDir + path.sep) && fs.existsSync(resolvedPath)) {
      const ext = path.extname(resolvedPath).toLowerCase();
      const mimeType =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      const data = fs.readFileSync(resolvedPath).toString('base64');
      return { inlineData: { mimeType, data } };
    }
  }

  return null;
}

export function safeParseJsonArray(rawText: string): Array<{
  candidateId: string;
  score: number;
  reasons: string[];
}> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) return [];
  const parsed: unknown = JSON.parse(cleaned);
  return Array.isArray(parsed)
    ? (parsed as Array<{ candidateId: string; score: number; reasons: string[] }>)
    : [];
}

export function safeParseAssistantJson(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  const parsed: unknown = JSON.parse(cleaned);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

export interface SanitizedAssistantAction {
  type: 'filter_catalog' | 'inspect_item' | 'open_report' | 'navigate' | 'open_auth' | 'toggle_theme';
  label: string;
  searchQuery?: string;
  typeFilter?: 'all' | 'lost' | 'found' | 'returned';
  categoryFilter?: string;
  itemId?: string;
  reportType?: 'lost' | 'found';
  view?: string;
}

export function sanitizeAssistantOutput(
  parsed: Record<string, unknown>,
  options: {
    validItemIds: Set<string>;
    isSignedIn: boolean;
    isVerifiedUser: boolean;
    isAdminUser: boolean;
  }
): {
  reply: string;
  reasoningSummary: string;
  recommendedActions: SanitizedAssistantAction[];
  draftPost: Record<string, string> | null;
} {
  const rawActions = Array.isArray(parsed.recommendedActions) ? parsed.recommendedActions : [];
  const recommendedActions = rawActions
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a): SanitizedAssistantAction | null => {
      const actionType = String(a.type || '');
      const label = String(a.label || '').trim().slice(0, 48);
      if (!label) return null;

      if (actionType === 'inspect_item') {
        const itemId = typeof a.itemId === 'string' ? a.itemId.trim() : '';
        if (!options.validItemIds.has(itemId)) return null;
        return { type: 'inspect_item', label, itemId };
      }

      if (actionType === 'filter_catalog') {
        const typeFilter = ['all', 'lost', 'found', 'returned'].includes(String(a.typeFilter))
          ? (String(a.typeFilter) as 'all' | 'lost' | 'found' | 'returned')
          : undefined;
        const catRaw = String(a.categoryFilter || '');
        const categoryFilter =
          catRaw === 'all' || ALLOWED_CATEGORIES.has(catRaw) ? catRaw : undefined;
        const searchQuery =
          typeof a.searchQuery === 'string' ? a.searchQuery.trim().slice(0, 80) : undefined;
        return {
          type: 'filter_catalog',
          label,
          ...(searchQuery !== undefined ? { searchQuery } : {}),
          ...(typeFilter ? { typeFilter } : {}),
          ...(categoryFilter ? { categoryFilter } : {}),
        };
      }

      if (actionType === 'open_report') {
        const reportType = a.reportType === 'found' ? 'found' : 'lost';
        if (!options.isVerifiedUser) {
          return { type: 'open_auth', label: 'Sign In & Verify Email' };
        }
        return { type: 'open_report', label, reportType };
      }

      if (actionType === 'navigate') {
        const view = typeof a.view === 'string' ? a.view : 'browse';
        if (!ALLOWED_VIEWS.has(view)) return null;
        if (view === 'admin' && !options.isAdminUser) return null;
        if (view !== 'browse' && view !== 'locator' && !options.isSignedIn) {
          return { type: 'open_auth', label: 'Sign In to Continue' };
        }
        return { type: 'navigate', label, view };
      }

      if (actionType === 'open_auth') {
        return { type: 'open_auth', label };
      }

      if (actionType === 'toggle_theme') {
        return { type: 'toggle_theme', label };
      }

      return null;
    })
    .filter((a): a is SanitizedAssistantAction => a !== null)
    .slice(0, 3);

  let draftPost: Record<string, string> | null = null;
  if (parsed.hasDraftPost && parsed.draftPost && typeof parsed.draftPost === 'object') {
    const d = parsed.draftPost as Record<string, unknown>;
    const draftType = d.type === 'found' ? 'found' : 'lost';
    const draftCategory =
      typeof d.category === 'string' && ALLOWED_CATEGORIES.has(d.category) ? d.category : 'Other';
    const title = typeof d.title === 'string' ? d.title.trim().slice(0, 120) : '';
    const color = typeof d.color === 'string' ? d.color.trim().slice(0, 40) : '';
    const brand = typeof d.brand === 'string' ? d.brand.trim().slice(0, 60) : '';
    const location = typeof d.location === 'string' ? d.location.trim().slice(0, 100) : '';
    const description =
      typeof d.description === 'string' ? d.description.trim().slice(0, 1000) : '';

    if (title || description) {
      draftPost = {
        type: draftType,
        ...(title ? { title } : {}),
        category: draftCategory,
        ...(color ? { color } : {}),
        ...(brand ? { brand } : {}),
        ...(location ? { location } : {}),
        ...(description ? { description } : {}),
      };
    }
  }

  return {
    reply: String(parsed.reply || '').trim().slice(0, 2000),
    reasoningSummary:
      typeof parsed.reasoningSummary === 'string'
        ? parsed.reasoningSummary.trim().slice(0, 280)
        : 'Decision based on your current account status and active campus items.',
    recommendedActions,
    draftPost,
  };
}
