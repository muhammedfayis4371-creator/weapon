import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import {
  getConfig,
  buildPublicStatus,
  isProviderConfigured,
  normalizeE164,
} from './config.js';
import {
  sendViaMetaCloud,
  sendViaTwilio,
  sendViaCustomWebhook,
} from './providers.js';
import { generateTestPngBuffer } from './samplePng.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB decoded limit
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg']);
const MEDIA_TTL_MS = 5 * 60 * 1000; // 5 min TTL for Twilio temporary image hosting

const config = getConfig();
const app = express();

// In-memory state: dedupe alerts & short-TTL Twilio staged images
const dispatchedAlerts = new Map(); // alertId -> sentAtMs
const stagedMedia = new Map(); // token -> { buffer, mimeType, expiresAt }
let lastSentAt = null;

function pruneInMemoryStores() {
  const now = Date.now();
  for (const [id, ts] of dispatchedAlerts.entries()) {
    if (now - ts > config.dedupeTtlMs) dispatchedAlerts.delete(id);
  }
  for (const [token, entry] of stagedMedia.entries()) {
    if (now >= entry.expiresAt) stagedMedia.delete(token);
  }
}

setInterval(pruneInMemoryStores, 60_000).unref();

function stageMedia(buffer, mimeType) {
  const token = crypto.randomBytes(24).toString('base64url');
  stagedMedia.set(token, {
    buffer,
    mimeType,
    expiresAt: Date.now() + MEDIA_TTL_MS,
  });
  return token;
}

// Security headers
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Strict local-origin CORS
app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / non-browser requests (like Vite proxy or curl health checks)
      if (!origin) return callback(null, true);
      if (config.allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by relay CORS policy'));
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Relay-Secret'],
  })
);

// Parse JSON up to 8 MB (allows 5 MB image after base64 ~33% expansion)
app.use(express.json({ limit: '8mb' }));

// Optional shared secret check for all /api/* routes
function verifyRelaySecret(req, res, next) {
  if (!config.relaySharedSecret) return next();
  const provided = req.get('X-Relay-Secret') || '';
  const a = Buffer.from(provided);
  const b = Buffer.from(config.relaySharedSecret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({
      ok: false,
      error: 'Unauthorized: invalid or missing X-Relay-Secret header.',
    });
  }
  return next();
}

// Temporary staged media endpoint (for Twilio only; unguessable token + short TTL)
app.get('/media/:token', (req, res) => {
  const { token } = req.params;
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(token)) {
    return res.status(404).end();
  }
  const entry = stagedMedia.get(token);
  if (!entry || Date.now() >= entry.expiresAt) {
    stagedMedia.delete(token);
    return res.status(404).end();
  }
  res.setHeader('Content-Type', entry.mimeType);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  return res.send(entry.buffer);
});

app.use('/api', verifyRelaySecret);

// 1. Secret-free status endpoint
app.get('/api/whatsapp/status', (_req, res) => {
  return res.json(buildPublicStatus(config, lastSentAt));
});

function parseDataUrlOrBase64(imageBase64, declaredMime) {
  if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
    return { error: 'Missing imageBase64 payload.' };
  }
  let rawB64 = imageBase64.trim();
  let mimeType = typeof declaredMime === 'string' ? declaredMime.trim().toLowerCase() : '';
  const dataUrlMatch = rawB64.match(/^data:([^;]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    mimeType = mimeType || dataUrlMatch[1].trim().toLowerCase();
    rawB64 = dataUrlMatch[2].trim();
  }
  if (!ALLOWED_MIME.has(mimeType)) {
    return { error: `Unsupported mimeType "${mimeType}". Allowed: image/png, image/jpeg.` };
  }
  const buffer = Buffer.from(rawB64, 'base64');
  if (!buffer.length) {
    return { error: 'Decoded image buffer is empty.' };
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    return {
      error: `Image payload exceeds 5 MB limit (${(buffer.length / (1024 * 1024)).toFixed(2)} MB).`,
    };
  }
  return { buffer, mimeType, cleanBase64: rawB64 };
}

async function dispatchToProvider({ buffer, cleanBase64, mimeType, caption, tradePayload, alertId }) {
  const timestamp = new Date().toISOString();
  switch (config.provider) {
    case 'meta_cloud':
      return sendViaMetaCloud({ buffer, mimeType, caption, tradePayload, config });
    case 'twilio':
      return sendViaTwilio({ buffer, mimeType, caption, config, stageMedia });
    case 'custom_webhook':
      return sendViaCustomWebhook({
        imageBase64: cleanBase64,
        mimeType,
        caption,
        tradePayload,
        alertId,
        timestamp,
        config,
      });
    default:
      throw new Error(`Unsupported WHATSAPP_PROVIDER: ${config.provider}`);
  }
}

// 2. Main trade alert dispatch endpoint
app.post('/api/whatsapp/send-trade-alert', async (req, res) => {
  pruneInMemoryStores();

  const { imageBase64, mimeType, caption, tradePayload, alertId, forceResend } = req.body || {};

  if (!alertId || typeof alertId !== 'string' || alertId.length > 128) {
    return res.status(400).json({
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: 'A valid alertId string is required.',
    });
  }

  if (config.provider !== 'custom_webhook' && !normalizeE164(config.recipientDigits || '')) {
    return res.status(400).json({
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: 'RECIPIENT_WA_NUMBER is missing or not valid E.164 digits in server/.env.',
    });
  }

  if (!isProviderConfigured(config)) {
    return res.status(400).json({
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: `WhatsApp provider "${config.provider}" is not fully configured in server/.env.`,
    });
  }

  if (!forceResend && dispatchedAlerts.has(alertId)) {
    return res.status(409).json({
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: `Duplicate alertId "${alertId}" blocked by relay cooldown guard.`,
    });
  }

  const parsed = parseDataUrlOrBase64(imageBase64, mimeType);
  if (parsed.error) {
    return res.status(400).json({
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: parsed.error,
    });
  }

  try {
    const result = await dispatchToProvider({
      buffer: parsed.buffer,
      cleanBase64: parsed.cleanBase64,
      mimeType: parsed.mimeType,
      caption: typeof caption === 'string' ? caption : '',
      tradePayload: tradePayload || null,
      alertId,
    });

    const sentAt = new Date().toISOString();
    dispatchedAlerts.set(alertId, Date.now());
    lastSentAt = sentAt;

    console.log(
      `[relay] Sent alert ${alertId} via ${config.provider} (templateFallback=${Boolean(
        result.usedTemplateFallback
      )})`
    );

    return res.json({
      ok: true,
      providerMessageId: result.providerMessageId,
      usedTemplateFallback: Boolean(result.usedTemplateFallback),
      sentAt,
      error: null,
    });
  } catch (err) {
    const message = err?.message || 'Unexpected provider error.';
    console.error(`[relay] Failed alert ${alertId} via ${config.provider}: ${message}`);
    return res.status(err?.status && err.status >= 400 && err.status < 600 ? err.status : 502).json({
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: message,
    });
  }
});

// 3. Connectivity test endpoint
app.post('/api/whatsapp/test', async (_req, res) => {
  if (!isProviderConfigured(config)) {
    return res.status(400).json({
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: `Provider "${config.provider}" is not configured yet. Copy server/.env.example to server/.env and restart the relay.`,
    });
  }

  try {
    const pngBuffer = generateTestPngBuffer();
    const alertId = `TEST-${Date.now()}`;
    const result = await dispatchToProvider({
      buffer: pngBuffer,
      cleanBase64: pngBuffer.toString('base64'),
      mimeType: 'image/png',
      caption: 'Test Alert OK — Daily Market Analysis Overlay relay connected.',
      tradePayload: { test: true },
      alertId,
    });

    const sentAt = new Date().toISOString();
    lastSentAt = sentAt;
    console.log(`[relay] Test alert dispatched via ${config.provider}`);

    return res.json({
      ok: true,
      providerMessageId: result.providerMessageId,
      usedTemplateFallback: Boolean(result.usedTemplateFallback),
      sentAt,
      error: null,
    });
  } catch (err) {
    const message = err?.message || 'Test alert failed.';
    console.error(`[relay] Test alert failed: ${message}`);
    return res.status(err?.status && err.status >= 400 && err.status < 600 ? err.status : 502).json({
      ok: false,
      providerMessageId: null,
      sentAt: null,
      error: message,
    });
  }
});

// 4. Optional bonus: server-side Gemini Vision proxy (keeps GEMINI_API_KEY out of browser storage)
app.post('/api/analyze-chart', async (req, res) => {
  if (!config.gemini.apiKey) {
    return res.status(501).json({
      ok: false,
      error: 'Server-side GEMINI_API_KEY is not configured in server/.env.',
    });
  }

  const { imageBase64, mimeType, prompt, systemInstruction, responseSchema } = req.body || {};
  const parsed = parseDataUrlOrBase64(imageBase64, mimeType);
  if (parsed.error) {
    return res.status(400).json({ ok: false, error: parsed.error });
  }

  const model = encodeURIComponent(config.gemini.model);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    config.gemini.apiKey
  )}`;

  try {
    const payload = {
      systemInstruction: systemInstruction
        ? { parts: [{ text: String(systemInstruction) }] }
        : undefined,
      contents: [
        {
          role: 'user',
          parts: [
            { text: String(prompt || 'Analyze this chart and return strict JSON.') },
            { inlineData: { mimeType: parsed.mimeType, data: parsed.cleanBase64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.15,
        responseMimeType: 'application/json',
        ...(responseSchema ? { responseSchema } : {}),
      },
    };

    const gRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await gRes.json().catch(() => ({}));
    if (!gRes.ok) {
      return res.status(gRes.status).json({
        ok: false,
        error: data?.error?.message || `Gemini API error (HTTP ${gRes.status})`,
      });
    }

    const text =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (!text) {
      return res.status(502).json({
        ok: false,
        error: 'Gemini returned an empty analysis response.',
      });
    }

    return res.json({ ok: true, text, model: config.gemini.model });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err?.message || 'Failed to reach Gemini Vision API.',
    });
  }
});

// Friendly error handler for CORS / malformed JSON
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      ok: false,
      error: 'Request payload too large (max 5 MB image).',
    });
  }
  return res.status(403).json({
    ok: false,
    error: err?.message || 'Request rejected by relay.',
  });
});

app.listen(config.port, config.host, () => {
  console.log(
    `[relay] Listening strictly on http://${config.host}:${config.port} (provider=${config.provider}, configured=${isProviderConfigured(
      config
    )}, geminiProxy=${Boolean(config.gemini.apiKey)})`
  );
});
