import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  applySecurityHeaders,
  AuthenticatedRequest,
  checkFirestoreAdminRoster,
  createRateLimiter,
  requireVerifiedAuth,
  verifyFirebaseBearerToken,
} from './server/security.ts';
import {
  readLocalImageInlinePart,
  safeParseAssistantJson,
  safeParseJsonArray,
  sanitizeAssistantOutput,
  sanitizeEmailRecipients,
  sanitizeEmailSubject,
  validateImageDataUrl,
} from './server/validation.ts';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(applySecurityHeaders);
app.use(express.json({ limit: '6mb' }));

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const SRC_IMAGES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');
const DIST_IMAGES_DIR = path.resolve(process.cwd(), 'dist', 'src', 'assets', 'images');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const generalApiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });
const aiApiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20 });

// Serve uploaded item photos with nosniff header
app.use(
  '/api/uploads',
  express.static(UPLOADS_DIR, {
    maxAge: '1d',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
    },
  })
);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.use('/api', (req, res, next) => {
  if (req.path === '/health') {
    next();
    return;
  }
  generalApiLimiter.middleware(req, res, next);
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function callWithTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('ECONNRESET');
      if (!isTransient || attempt === maxRetries) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

function extractFriendlyGeminiError(
  error: unknown,
  fallback: string
): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return { status: 500, message: raw };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message:
        'The AI service is experiencing temporary high demand. Please try again in a few seconds.',
    };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'AI rate limit reached temporarily. Please wait a moment and try again.',
    };
  }
  return { status: 500, message: raw || fallback };
}

// Upload photo endpoint (verified user required; validates base64 header, binary magic bytes, and size)
app.post('/api/uploads', requireVerifiedAuth, (req: AuthenticatedRequest, res) => {
  try {
    const { dataUrl } = req.body as { dataUrl?: unknown };
    const validated = validateImageDataUrl(dataUrl);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }

    const filename = `item_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${validated.ext}`;
    const resolvedPath = path.resolve(UPLOADS_DIR, filename);

    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid file destination.' });
    }

    fs.writeFileSync(resolvedPath, validated.buffer);
    return res.json({ photoUrl: `/api/uploads/${filename}` });
  } catch (error) {
    console.error('Upload error:', error);
    return res.status(500).json({ error: 'Failed to save uploaded photo.' });
  }
});

interface CandidateItemInput {
  id: string;
  type: 'lost' | 'found';
  title: string;
  category: string;
  color: string;
  brand?: string;
  location: string;
  dateOccurred: string;
  description: string;
  photoUrl?: string;
}

// Smart multimodal item matching powered by Gemini (verified user required)
app.post(
  '/api/match',
  requireVerifiedAuth,
  (req, res, next) => aiApiLimiter.middleware(req, res, next),
  async (req: AuthenticatedRequest, res) => {
    try {
      const { targetItem, candidates } = req.body as {
        targetItem?: CandidateItemInput;
        candidates?: CandidateItemInput[];
      };

      if (!targetItem || !Array.isArray(candidates)) {
        return res.status(400).json({ error: 'Missing targetItem or candidates array.' });
      }

      if (candidates.length === 0) {
        return res.json({ matches: [] });
      }

      const limitedCandidates = candidates.slice(0, 15);
      const ai = getGeminiClient();
      const imageDirs = {
        uploadsDir: UPLOADS_DIR,
        srcImagesDir: SRC_IMAGES_DIR,
        distImagesDir: DIST_IMAGES_DIR,
      };

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      parts.push({
        text: `You are a school lost-and-found matching specialist. Compare the TARGET ${String(
          targetItem.type
        ).toUpperCase()} item against the CANDIDATE ${
          targetItem.type === 'lost' ? 'FOUND' : 'LOST'
        } items below.
Evaluate category, item type, color, brand, physical features, campus location proximity, date plausibility, and visual appearance if photos are attached.
Return only plausible matches with score >= 45 (0 to 100 scale, where 85+ is a strong likely match, 65-84 is a solid possible match, and 45-64 is a partial match).
Provide 2 to 4 concise, factual reasons for each match.`,
      });

      parts.push({
        text: `TARGET ITEM:
- ID: ${String(targetItem.id).slice(0, 128)}
- Type: ${String(targetItem.type).slice(0, 16)}
- Title: ${String(targetItem.title).slice(0, 120)}
- Category: ${String(targetItem.category).slice(0, 40)}
- Color: ${String(targetItem.color).slice(0, 40)}
- Brand: ${String(targetItem.brand || 'Unspecified').slice(0, 60)}
- Location: ${String(targetItem.location).slice(0, 100)}
- Date: ${String(targetItem.dateOccurred).slice(0, 30)}
- Description: ${String(targetItem.description).slice(0, 1000)}`,
      });

      const targetImg = readLocalImageInlinePart(targetItem.photoUrl, imageDirs);
      if (targetImg) {
        parts.push({ text: 'TARGET ITEM PHOTO:' });
        parts.push(targetImg);
      }

      for (const candidate of limitedCandidates) {
        parts.push({
          text: `CANDIDATE ID=${String(candidate.id).slice(0, 128)}:
- Title: ${String(candidate.title).slice(0, 120)}
- Category: ${String(candidate.category).slice(0, 40)}
- Color: ${String(candidate.color).slice(0, 40)}
- Brand: ${String(candidate.brand || 'Unspecified').slice(0, 60)}
- Location: ${String(candidate.location).slice(0, 100)}
- Date: ${String(candidate.dateOccurred).slice(0, 30)}
- Description: ${String(candidate.description).slice(0, 1000)}`,
        });
        const candImg = readLocalImageInlinePart(candidate.photoUrl, imageDirs);
        if (candImg) {
          parts.push({ text: `PHOTO FOR CANDIDATE ID=${String(candidate.id).slice(0, 128)}:` });
          parts.push(candImg);
        }
      }

      const response = await callWithTransientRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  candidateId: {
                    type: Type.STRING,
                    description: 'The ID of the matching candidate item.',
                  },
                  score: {
                    type: Type.INTEGER,
                    description: 'Similarity match score from 0 to 100.',
                  },
                  reasons: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '2 to 4 concise factual reasons explaining the similarity.',
                  },
                },
                required: ['candidateId', 'score', 'reasons'],
              },
            },
          },
        })
      );

      const parsed = safeParseJsonArray(response.text ?? '[]');
      const validIds = new Set(limitedCandidates.map((c) => c.id));
      const filtered = parsed
        .filter(
          (m) =>
            m &&
            typeof m.candidateId === 'string' &&
            validIds.has(m.candidateId) &&
            typeof m.score === 'number' &&
            m.score >= 45 &&
            Array.isArray(m.reasons)
        )
        .map((m) => ({
          candidateId: m.candidateId,
          score: Math.min(100, Math.max(0, Math.round(m.score))),
          reasons: m.reasons.slice(0, 4).map((r) => String(r).slice(0, 140)),
        }))
        .sort((a, b) => b.score - a.score);

      return res.json({ matches: filtered });
    } catch (error) {
      console.error('Matching error:', error);
      const { status, message } = extractFriendlyGeminiError(
        error,
        'Smart matching service error.'
      );
      return res.status(status).json({ error: message });
    }
  }
);

// Email Notification Dispatch endpoint (verified user required; sanitizes subject & recipients)
app.post('/api/notify', requireVerifiedAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { to, subject, text } = req.body as {
      to?: unknown;
      subject?: unknown;
      text?: unknown;
    };

    if (!Array.isArray(to) || typeof subject !== 'string' || typeof text !== 'string') {
      return res.status(400).json({ error: 'Invalid notification payload.' });
    }

    const validRecipients = sanitizeEmailRecipients(to, 50);
    const cleanSubject = sanitizeEmailSubject(subject);
    const cleanText = text.trim().slice(0, 2000);

    const smtpHost = process.env.SMTP_HOST?.trim();
    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser || 'no-reply@campusfind.school';

    if (!smtpHost || !smtpUser || !smtpPass || validRecipients.length === 0 || !cleanSubject) {
      return res.json({
        emailSent: false,
        deliveryChannel: 'inapp_logged',
        recipientCount: validRecipients.length,
      });
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    await transporter.sendMail({
      from: smtpFrom,
      bcc: validRecipients.join(', '),
      subject: cleanSubject,
      text: cleanText,
    });

    return res.json({
      emailSent: true,
      deliveryChannel: 'email_and_inapp',
      recipientCount: validRecipients.length,
    });
  } catch (error) {
    console.error('Email dispatch error:', error);
    return res.json({
      emailSent: false,
      deliveryChannel: 'inapp_logged',
      error:
        error instanceof Error
          ? error.message
          : 'SMTP delivery failed; saved to notification log.',
    });
  }
});

interface AssistantContextInput {
  user?: {
    signedIn?: boolean;
    emailVerified?: boolean;
    role?: 'guest' | 'student' | 'admin';
    displayName?: string;
  };
  ui?: {
    activeView?: string;
    locale?: string;
    darkMode?: boolean;
    currentSearch?: string;
    currentTypeFilter?: string;
    currentCategoryFilter?: string;
  };
  catalogSummary?: {
    totalItems?: number;
    openLost?: number;
    openFound?: number;
    returned?: number;
    myItemsCount?: number;
  };
  catalogItems?: Array<{
    id: string;
    type: string;
    title: string;
    category: string;
    color: string;
    brand?: string;
    location: string;
    dateOccurred: string;
    status: string;
    isMine?: boolean;
  }>;
  suggestedMatches?: Array<{
    id: string;
    lostItemId: string;
    foundItemId: string;
    lostTitle: string;
    foundTitle: string;
    score: number;
    status: string;
  }>;
  pendingClaims?: Array<{
    id: string;
    itemId: string;
    itemTitle: string;
    pickupLocation: string;
    pickupDate: string;
    pickupSlot: string;
    userRoleInClaim: string;
  }>;
  beacons?: Array<{
    id: string;
    deviceName: string;
    category: string;
    status: string;
    sharingEnabled: boolean;
    locationLabel?: string;
    accuracyMeters?: number;
  }>;
  latestAnnouncements?: Array<{
    title: string;
    body: string;
    priority: string;
  }>;
}

// Context-aware CampusFind Smart Recovery Assistant (server verifies Bearer identity/role when provided)
app.post(
  '/api/assistant',
  (req, res, next) => aiApiLimiter.middleware(req, res, next),
  async (req, res) => {
    try {
      const { message, history, context } = req.body as {
        message?: unknown;
        history?: Array<{ role?: string; content?: string }>;
        context?: AssistantContextInput;
      };

      if (typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Please enter a question or item description.' });
      }

      const trimmedMessage = message.trim().slice(0, 1000);
      const safeContext = context && typeof context === 'object' ? context : {};
      const clientUserCtx = safeContext.user || {};
      const uiCtx = safeContext.ui || {};

      // Derive authoritative user identity & role from Bearer token (never trust client-asserted role)
      const authHeader = req.header('authorization');
      const verifiedCaller = await verifyFirebaseBearerToken(authHeader).catch(() => null);

      let resolvedRole: 'guest' | 'student' | 'admin' = 'guest';
      let resolvedSignedIn = false;
      let resolvedVerified = false;
      let resolvedDisplayName = 'Guest';

      if (verifiedCaller) {
        resolvedSignedIn = true;
        resolvedVerified = verifiedCaller.emailVerified;
        const isListedAdmin =
          verifiedCaller.isBootstrappedAdmin ||
          (verifiedCaller.emailVerified &&
            (await checkFirestoreAdminRoster(verifiedCaller.uid, authHeader)));
        resolvedRole = isListedAdmin ? 'admin' : 'student';
        resolvedDisplayName =
          typeof clientUserCtx.displayName === 'string' && clientUserCtx.displayName.trim()
            ? clientUserCtx.displayName.trim().slice(0, 80)
            : 'Student';
      }

      const catalogItems = Array.isArray(safeContext.catalogItems)
        ? safeContext.catalogItems.slice(0, 40)
        : [];
      const suggestedMatches = resolvedSignedIn && Array.isArray(safeContext.suggestedMatches)
        ? safeContext.suggestedMatches.slice(0, 15)
        : [];
      const pendingClaims = resolvedSignedIn && Array.isArray(safeContext.pendingClaims)
        ? safeContext.pendingClaims.slice(0, 15)
        : [];
      const beacons = resolvedSignedIn && Array.isArray(safeContext.beacons)
        ? safeContext.beacons.slice(0, 15)
        : [];
      const latestAnnouncements = Array.isArray(safeContext.latestAnnouncements)
        ? safeContext.latestAnnouncements.slice(0, 5)
        : [];

      const recentHistory = Array.isArray(history)
        ? history
            .slice(-8)
            .filter(
              (h) =>
                h &&
                (h.role === 'user' || h.role === 'assistant') &&
                typeof h.content === 'string' &&
                h.content.trim().length > 0
            )
            .map(
              (h) =>
                `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content!.trim().slice(0, 500)}`
            )
        : [];

      const ai = getGeminiClient();

      const systemInstruction = `You are the CampusFind Recovery Assistant for a school lost-and-found portal with Live Map & Find My Device tracking.
Make logical, context-driven decisions based strictly on the provided live user state, tracked beacons, and catalog data.

DECISION RULES:
1. Verification & Role Gate:
   - If user.signedIn is false or user.emailVerified is false, they can browse/search public items or open the public "locator" map view, but CANNOT post reports, register beacons, confirm matches, or schedule claims yet. When their intent requires posting, registering a beacon, or claiming, explain this clearly and include an "open_auth" action.
   - Only recommend "navigate" to view "admin" if user.role === "admin".
2. Active Claims, Matches & Find My Device Beacons:
   - If the user asks what they should do next or mentions pickups/matches, inspect pendingClaims and suggestedMatches first. Cite real item titles, scores, pickup dates/locations, and emit "inspect_item" or "navigate" actions ("claims" or "my-items").
   - If the user mentions a lost device or has beacons (especially beacons with status === "lost"), guide them to "locator" (Live Map & Find My Device) where they can ring the device or inspect live coordinates, and offer to draft a public lost report ("draftPost") if needed.
3. Item Search & Report Drafting:
   - When the user describes a lost or found item, compare it against catalogItems (title, type, category, color, brand, location, dateOccurred, status).
   - If matching catalogItems exist, list the strongest candidates with their location and status, and emit "inspect_item" (with exact itemId) and/or "filter_catalog" actions.
   - If the user wants to report an item or no matching item exists for an item they lost/found, populate "draftPost" with structured fields (type: "lost" | "found", title, category from [Electronics, Apparel, Bags & Books, Keys & IDs, Bottles & Gear, Other], color, brand, location, description) AND include an "open_report" (if verified) or "open_auth" (if guest/unverified) action.
4. Honesty & Precision:
   - NEVER invent item IDs, beacon names, item titles, match scores, or verification codes that are not present in the context snapshot.
   - Reply concisely in the user's locale ("${String(uiCtx.locale || 'en').slice(0, 16)}").
   - Always fill "reasoningSummary" with 1 concise sentence explaining which context signals drove your recommendation.
   - Return at most 3 practical "recommendedActions".`;

      const contextBlock = JSON.stringify(
        {
          user: {
            signedIn: resolvedSignedIn,
            emailVerified: resolvedVerified,
            role: resolvedRole,
            displayName: resolvedDisplayName,
          },
          ui: uiCtx,
          catalogSummary: safeContext.catalogSummary || {},
          catalogItems,
          suggestedMatches,
          pendingClaims,
          beacons,
          latestAnnouncements,
        },
        null,
        2
      );

      const promptText = `${
        recentHistory.length > 0 ? `CONVERSATION HISTORY:\n${recentHistory.join('\n')}\n\n` : ''
      }LIVE CAMPUS CONTEXT:\n${contextBlock}\n\nCURRENT USER MESSAGE:\n${trimmedMessage}`;

      const response = await callWithTransientRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: promptText,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                reply: {
                  type: Type.STRING,
                  description:
                    'Helpful, concise, factual response tailored to the user context and locale.',
                },
                reasoningSummary: {
                  type: Type.STRING,
                  description:
                    'One-sentence explanation of the context factors used to choose the recommendations.',
                },
                recommendedActions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      type: {
                        type: Type.STRING,
                        description:
                          'One of: filter_catalog, inspect_item, open_report, navigate, open_auth, toggle_theme',
                      },
                      label: {
                        type: Type.STRING,
                        description: 'Short button label (2-5 words).',
                      },
                      searchQuery: { type: Type.STRING },
                      typeFilter: { type: Type.STRING },
                      categoryFilter: { type: Type.STRING },
                      itemId: { type: Type.STRING },
                      reportType: { type: Type.STRING },
                      view: { type: Type.STRING },
                    },
                    required: ['type', 'label'],
                  },
                },
                hasDraftPost: {
                  type: Type.BOOLEAN,
                  description:
                    'True only when the user described a lost or found item to report.',
                },
                draftPost: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    title: { type: Type.STRING },
                    category: { type: Type.STRING },
                    color: { type: Type.STRING },
                    brand: { type: Type.STRING },
                    location: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                },
              },
              required: ['reply', 'reasoningSummary', 'recommendedActions', 'hasDraftPost'],
            },
          },
        })
      );

      const parsed = safeParseAssistantJson(response.text ?? '{}');
      if (!parsed || typeof parsed.reply !== 'string') {
        return res.status(502).json({ error: 'Assistant returned an unexpected response format.' });
      }

      const validItemIds = new Set(catalogItems.map((i) => i.id));
      const sanitized = sanitizeAssistantOutput(parsed, {
        validItemIds,
        isSignedIn: resolvedSignedIn,
        isVerifiedUser: resolvedSignedIn && resolvedVerified,
        isAdminUser: resolvedRole === 'admin' && resolvedVerified,
      });

      return res.json(sanitized);
    } catch (error) {
      console.error('Assistant error:', error);
      const { status, message } = extractFriendlyGeminiError(
        error,
        'Smart assistant request failed.'
      );
      return res.status(status).json({ error: message });
    }
  }
);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusFind server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
