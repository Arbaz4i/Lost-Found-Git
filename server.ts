import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { GoogleGenAI, Type } from '@google/genai';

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

    const response = await ai.models.generateContent({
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
    });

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
    const message = error instanceof Error ? error.message : 'Smart matching service error.';
    return res.status(500).json({ error: message });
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
