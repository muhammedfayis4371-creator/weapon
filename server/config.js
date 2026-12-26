import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load strictly from server/.env
dotenv.config({ path: path.join(__dirname, '.env') });

const VALID_PROVIDERS = new Set(['meta_cloud', 'twilio', 'custom_webhook']);

/**
 * Normalize and validate an E.164 WhatsApp number into digits only.
 * Accepts optional leading '+' and rejects invalid lengths/characters.
 */
export function normalizeE164(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^\+/, '');
  if (!/^[1-9]\d{6,14}$/.test(trimmed)) return null;
  return trimmed;
}

export function getConfig() {
  const portRaw = Number.parseInt(process.env.PORT || '8787', 10);
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw < 65536 ? portRaw : 8787;

  const allowedOriginsRaw =
    process.env.ALLOWED_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173';
  const allowedOrigins = allowedOriginsRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const rawProvider = (process.env.WHATSAPP_PROVIDER || 'meta_cloud').trim().toLowerCase();
  const provider = VALID_PROVIDERS.has(rawProvider) ? rawProvider : 'meta_cloud';

  const recipientDigits = normalizeE164(process.env.RECIPIENT_WA_NUMBER || '');
  const dedupeTtlRaw = Number.parseInt(process.env.ALERT_DEDUPE_TTL_MINUTES || '120', 10);
  const dedupeTtlMs =
    (Number.isFinite(dedupeTtlRaw) && dedupeTtlRaw > 0 ? dedupeTtlRaw : 120) * 60 * 1000;

  return {
    port,
    host: '127.0.0.1',
    allowedOrigins,
    relaySharedSecret: (process.env.RELAY_SHARED_SECRET || '').trim(),
    provider,
    recipientDigits,
    dedupeTtlMs,
    meta: {
      graphVersion: (process.env.META_GRAPH_VERSION || 'v22.0').trim(),
      phoneNumberId: (process.env.META_PHONE_NUMBER_ID || '').trim(),
      accessToken: (process.env.META_ACCESS_TOKEN || '').trim(),
      templateName: (process.env.META_TEMPLATE_NAME || '').trim(),
      templateLanguage: (process.env.META_TEMPLATE_LANGUAGE || 'en_US').trim(),
    },
    twilio: {
      accountSid: (process.env.TWILIO_ACCOUNT_SID || '').trim(),
      authToken: (process.env.TWILIO_AUTH_TOKEN || '').trim(),
      from: (process.env.TWILIO_WHATSAPP_FROM || '').trim(),
      publicMediaBaseUrl: (process.env.PUBLIC_MEDIA_BASE_URL || '').trim().replace(/\/+$/, ''),
    },
    webhook: {
      url: (process.env.CUSTOM_WEBHOOK_URL || '').trim(),
      secret: (process.env.CUSTOM_WEBHOOK_SECRET || '').trim(),
    },
    gemini: {
      apiKey: (process.env.GEMINI_API_KEY || '').trim(),
      model: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    },
  };
}

export function isProviderConfigured(config) {
  switch (config.provider) {
    case 'meta_cloud':
      return Boolean(
        config.recipientDigits && config.meta.phoneNumberId && config.meta.accessToken
      );
    case 'twilio':
      return Boolean(
        config.recipientDigits &&
          config.twilio.accountSid &&
          config.twilio.authToken &&
          config.twilio.from &&
          config.twilio.publicMediaBaseUrl
      );
    case 'custom_webhook':
      return Boolean(config.webhook.url && /^https?:\/\//i.test(config.webhook.url));
    default:
      return false;
  }
}

/**
 * Secret-free status projection for GET /api/whatsapp/status.
 */
export function buildPublicStatus(config, lastSentAt) {
  return {
    configured: isProviderConfigured(config),
    provider: config.provider,
    hasRecipient: Boolean(config.recipientDigits),
    hasTemplateFallback:
      config.provider === 'meta_cloud' && Boolean(config.meta.templateName),
    hasPublicMediaBase:
      config.provider === 'twilio' && Boolean(config.twilio.publicMediaBaseUrl),
    relaySecretRequired: Boolean(config.relaySharedSecret),
    geminiServerConfigured: Boolean(config.gemini.apiKey),
    lastSentAt: lastSentAt || null,
  };
}
