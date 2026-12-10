import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const SRC_IMAGES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');
const DIST_IMAGES_DIR = path.resolve(process.cwd(), 'dist', 'src', 'assets', 'images');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Serve uploaded item photos cleanly
app.use('/api/uploads', express.static(UPLOADS_DIR, { maxAge: '1d' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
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

function extractFriendlyGeminiError(error: unknown, fallback: string): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return { status: 500, message: raw };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message: 'The AI service is experiencing temporary high demand. Please try again in a few seconds.',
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

function readLocalImageInlinePart(
  photoUrl?: string
): { inlineData: { mimeType: string; data: string } } | null {
  if (!photoUrl || typeof photoUrl !== 'string') return null;

  let candidateDirs: string[] = [];
  let relFile: string | null = null;

  if (photoUrl.startsWith('/api/uploads/')) {
    candidateDirs = [UPLOADS_DIR];
    relFile = photoUrl.slice('/api/uploads/'.length);
  } else if (photoUrl.startsWith('/src/assets/images/')) {
    candidateDirs = [SRC_IMAGES_DIR, DIST_IMAGES_DIR];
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

function safeParseJsonArray(rawText: string): Array<{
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

// Upload photo endpoint (stores resized/validated image on server to keep Firestore docs compact)
app.post('/api/uploads', (req, res) => {
  try {
    const { dataUrl } = req.body as { dataUrl?: unknown };
    if (typeof dataUrl !== 'string') {
      return res.status(400).json({ error: 'Invalid image payload.' });
    }

    const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are supported.' });
    }

    const mime = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 4 * 1024 * 1024) {
      return res.status(400).json({ error: 'Image must be under 4 MB.' });
    }

    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const filename = `item_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const resolvedPath = path.resolve(UPLOADS_DIR, filename);

    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid file destination.' });
    }

    fs.writeFileSync(resolvedPath, buffer);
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

// Smart multimodal item matching powered by Gemini
app.post('/api/match', async (req, res) => {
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

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    parts.push({
      text: `You are a school lost-and-found matching specialist. Compare the TARGET ${targetItem.type.toUpperCase()} item against the CANDIDATE ${targetItem.type === 'lost' ? 'FOUND' : 'LOST'} items below.
Evaluate category, item type, color, brand, physical features, campus location proximity, date plausibility, and visual appearance if photos are attached.
Return only plausible matches with score >= 45 (0 to 100 scale, where 85+ is a strong likely match, 65-84 is a solid possible match, and 45-64 is a partial match).
Provide 2 to 4 concise, factual reasons for each match.`,
    });

    parts.push({
      text: `TARGET ITEM:
- ID: ${targetItem.id}
- Type: ${targetItem.type}
- Title: ${targetItem.title}
- Category: ${targetItem.category}
- Color: ${targetItem.color}
- Brand: ${targetItem.brand || 'Unspecified'}
- Location: ${targetItem.location}
- Date: ${targetItem.dateOccurred}
- Description: ${targetItem.description}`,
    });

    const targetImg = readLocalImageInlinePart(targetItem.photoUrl);
    if (targetImg) {
      parts.push({ text: 'TARGET ITEM PHOTO:' });
      parts.push(targetImg);
    }

    for (const candidate of limitedCandidates) {
      parts.push({
        text: `CANDIDATE ID=${candidate.id}:
- Title: ${candidate.title}
- Category: ${candidate.category}
- Color: ${candidate.color}
- Brand: ${candidate.brand || 'Unspecified'}
- Location: ${candidate.location}
- Date: ${candidate.dateOccurred}
- Description: ${candidate.description}`,
      });
      const candImg = readLocalImageInlinePart(candidate.photoUrl);
      if (candImg) {
        parts.push({ text: `PHOTO FOR CANDIDATE ID=${candidate.id}:` });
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
    const { status, message } = extractFriendlyGeminiError(error, 'Smart matching service error.');
    return res.status(status).json({ error: message });
  }
});

// Email Notification Dispatch endpoint (uses SMTP when configured, reports status cleanly)
app.post('/api/notify', async (req, res) => {
  try {
    const { to, subject, text } = req.body as {
      to?: unknown;
      subject?: unknown;
      text?: unknown;
    };

    if (!Array.isArray(to) || typeof subject !== 'string' || typeof text !== 'string') {
      return res.status(400).json({ error: 'Invalid notification payload.' });
    }

    const validRecipients = to
      .filter(
        (addr): addr is string =>
          typeof addr === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr.trim())
      )
      .map((addr) => addr.trim())
      .slice(0, 50);

    const smtpHost = process.env.SMTP_HOST?.trim();
    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser || 'no-reply@campusfind.school';

    if (!smtpHost || !smtpUser || !smtpPass || validRecipients.length === 0) {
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
      subject: subject.slice(0, 160),
      text: text.slice(0, 2000),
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
        error instanceof Error ? error.message : 'SMTP delivery failed; saved to notification log.',
    });
  }
});

const ALLOWED_CATEGORIES = new Set([
  'Electronics',
  'Apparel',
  'Bags & Books',
  'Keys & IDs',
  'Bottles & Gear',
  'Other',
]);

const ALLOWED_VIEWS = new Set(['browse', 'locator', 'my-items', 'claims', 'alerts', 'admin']);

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
  latestAnnouncements?: Array<{
    title: string;
    body: string;
    priority: string;
  }>;
}

function safeParseAssistantJson(rawText: string): Record<string, unknown> | null {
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

// Context-aware CampusFind Smart Recovery Assistant
app.post('/api/assistant', async (req, res) => {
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
    const userCtx = safeContext.user || {};
    const uiCtx = safeContext.ui || {};
    const catalogItems = Array.isArray(safeContext.catalogItems)
      ? safeContext.catalogItems.slice(0, 40)
      : [];
    const suggestedMatches = Array.isArray(safeContext.suggestedMatches)
      ? safeContext.suggestedMatches.slice(0, 15)
      : [];
    const pendingClaims = Array.isArray(safeContext.pendingClaims)
      ? safeContext.pendingClaims.slice(0, 15)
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
          .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content!.trim().slice(0, 500)}`)
      : [];

    const ai = getGeminiClient();

    const systemInstruction = `You are the CampusFind Recovery Assistant for a school lost-and-found portal.
Make logical, context-driven decisions based strictly on the provided live user state and catalog data.

DECISION RULES:
1. Verification & Role Gate:
   - If user.signedIn is false or user.emailVerified is false, they can browse/search public items, but CANNOT post reports, confirm matches, or schedule claims yet. When their intent requires posting or claiming, explain this clearly and include an "open_auth" action.
   - Only recommend "navigate" to view "admin" if user.role === "admin".
2. Active Claims & Match Triage:
   - If the user asks what they should do next or mentions pickups/matches, inspect pendingClaims and suggestedMatches first. Cite real item titles, scores, pickup dates/locations, and emit "inspect_item" or "navigate" actions ("claims" or "my-items").
3. Item Search & Report Drafting:
   - When the user describes a lost or found item, compare it against catalogItems (title, type, category, color, brand, location, dateOccurred, status).
   - If matching catalogItems exist, list the strongest candidates with their location and status, and emit "inspect_item" (with exact itemId) and/or "filter_catalog" actions.
   - If the user wants to report an item or no matching item exists for an item they lost/found, populate "draftPost" with structured fields (type: "lost" | "found", title, category from [Electronics, Apparel, Bags & Books, Keys & IDs, Bottles & Gear, Other], color, brand, location, description) AND include an "open_report" (if verified) or "open_auth" (if guest/unverified) action.
4. Honesty & Precision:
   - NEVER invent item IDs, item titles, match scores, or verification codes that are not present in the context snapshot.
   - Reply concisely in the user's locale ("${uiCtx.locale || 'en'}").
   - Always fill "reasoningSummary" with 1 concise sentence explaining which context signals drove your recommendation.
   - Return at most 3 practical "recommendedActions".`;

    const contextBlock = JSON.stringify(
      {
        user: {
          signedIn: Boolean(userCtx.signedIn),
          emailVerified: Boolean(userCtx.emailVerified),
          role: userCtx.role || 'guest',
          displayName: userCtx.displayName || 'Guest',
        },
        ui: uiCtx,
        catalogSummary: safeContext.catalogSummary || {},
        catalogItems,
        suggestedMatches,
        pendingClaims,
        latestAnnouncements,
      },
      null,
      2
    );

    const promptText = `${recentHistory.length > 0 ? `CONVERSATION HISTORY:\n${recentHistory.join('\n')}\n\n` : ''}LIVE CAMPUS CONTEXT:\n${contextBlock}\n\nCURRENT USER MESSAGE:\n${trimmedMessage}`;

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
                description: 'Helpful, concise, factual response tailored to the user context and locale.',
              },
              reasoningSummary: {
                type: Type.STRING,
                description: 'One-sentence explanation of the context factors used to choose the recommendations.',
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
                description: 'True only when the user described a lost or found item to report.',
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
    const isAdminUser = userCtx.role === 'admin' && Boolean(userCtx.emailVerified);
    const isVerifiedUser = Boolean(userCtx.signedIn) && Boolean(userCtx.emailVerified);

    const rawActions = Array.isArray(parsed.recommendedActions) ? parsed.recommendedActions : [];
    const sanitizedActions = rawActions
      .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
      .map((a) => {
        const actionType = String(a.type || '');
        const label = String(a.label || '').trim().slice(0, 48);
        if (!label) return null;

        if (actionType === 'inspect_item') {
          const itemId = typeof a.itemId === 'string' ? a.itemId.trim() : '';
          if (!validItemIds.has(itemId)) return null;
          return { type: 'inspect_item' as const, label, itemId };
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
            type: 'filter_catalog' as const,
            label,
            ...(searchQuery !== undefined ? { searchQuery } : {}),
            ...(typeFilter ? { typeFilter } : {}),
            ...(categoryFilter ? { categoryFilter } : {}),
          };
        }

        if (actionType === 'open_report') {
          const reportType = a.reportType === 'found' ? 'found' : 'lost';
          if (!isVerifiedUser) {
            return { type: 'open_auth' as const, label: 'Sign In & Verify Email' };
          }
          return { type: 'open_report' as const, label, reportType };
        }

        if (actionType === 'navigate') {
          const view = typeof a.view === 'string' ? a.view : 'browse';
          if (!ALLOWED_VIEWS.has(view)) return null;
          if (view === 'admin' && !isAdminUser) return null;
          if (view !== 'browse' && !userCtx.signedIn) {
            return { type: 'open_auth' as const, label: 'Sign In to Continue' };
          }
          return { type: 'navigate' as const, label, view };
        }

        if (actionType === 'open_auth') {
          return { type: 'open_auth' as const, label };
        }

        if (actionType === 'toggle_theme') {
          return { type: 'toggle_theme' as const, label };
        }

        return null;
      })
      .filter((a): a is NonNullable<typeof a> => a !== null)
      .slice(0, 3);

    let sanitizedDraft: Record<string, string> | null = null;
    if (parsed.hasDraftPost && parsed.draftPost && typeof parsed.draftPost === 'object') {
      const d = parsed.draftPost as Record<string, unknown>;
      const draftType = d.type === 'found' ? 'found' : 'lost';
      const draftCategory =
        typeof d.category === 'string' && ALLOWED_CATEGORIES.has(d.category)
          ? d.category
          : 'Other';
      const title = typeof d.title === 'string' ? d.title.trim().slice(0, 120) : '';
      const color = typeof d.color === 'string' ? d.color.trim().slice(0, 40) : '';
      const brand = typeof d.brand === 'string' ? d.brand.trim().slice(0, 60) : '';
      const location = typeof d.location === 'string' ? d.location.trim().slice(0, 100) : '';
      const description =
        typeof d.description === 'string' ? d.description.trim().slice(0, 1000) : '';

      if (title || description) {
        sanitizedDraft = {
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

    return res.json({
      reply: parsed.reply.trim().slice(0, 2000),
      reasoningSummary:
        typeof parsed.reasoningSummary === 'string'
          ? parsed.reasoningSummary.trim().slice(0, 280)
          : 'Decision based on your current account status and active campus items.',
      recommendedActions: sanitizedActions,
      draftPost: sanitizedDraft,
    });
  } catch (error) {
    console.error('Assistant error:', error);
    const { status, message } = extractFriendlyGeminiError(
      error,
      'Smart assistant request failed.'
    );
    return res.status(status).json({ error: message });
  }
});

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
