import crypto from 'node:crypto';

class HttpProviderError extends Error {
  constructor(message, { status = 500, code = null, retryable = false } = {}) {
    super(message);
    this.name = 'HttpProviderError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Bounded exponential backoff for transient HTTP 429 / 5xx and network glitches.
 */
export async function withRetry(fn, { maxRetries = 2, baseDelayMs = 600 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      const isRetryable =
        err?.retryable === true ||
        err?.name === 'TypeError' ||
        err?.code === 'ECONNRESET' ||
        err?.code === 'ETIMEDOUT';
      if (!isRetryable || attempt >= maxRetries) {
        throw err;
      }
      const delay = Math.min(4000, baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 150));
      await sleep(delay);
    }
  }
  throw lastErr;
}

function isRetryableStatus(status) {
  return status === 429 || status >= 500;
}

function sanitizeCaption(caption) {
  if (typeof caption !== 'string') return '';
  return caption.slice(0, 1024);
}

/**
 * Provider 1: Meta WhatsApp Cloud API
 * Step A: Upload media Buffer via multipart/form-data to /{version}/{phone_number_id}/media
 * Step B: Send image message referencing returned media_id
 * Fallback: If Meta returns 24-hour customer-care window error (131047 / 131026) and
 * META_TEMPLATE_NAME is configured, sends the approved fallback template cleanly.
 */
export async function sendViaMetaCloud({ buffer, mimeType, caption, tradePayload, config }) {
  const { graphVersion, phoneNumberId, accessToken, templateName, templateLanguage } = config.meta;
  const to = config.recipientDigits;
  if (!to || !phoneNumberId || !accessToken) {
    throw new HttpProviderError(
      'Meta Cloud API is not fully configured in server/.env (check RECIPIENT_WA_NUMBER, META_PHONE_NUMBER_ID, META_ACCESS_TOKEN).',
      { status: 400, retryable: false }
    );
  }

  const baseUrl = `https://graph.facebook.com/${encodeURIComponent(graphVersion)}/${encodeURIComponent(phoneNumberId)}`;
  const authHeader = `Bearer ${accessToken}`;
  const ext = mimeType === 'image/jpeg' ? 'jpg' : 'png';

  // Step A: Upload binary image as multipart/form-data
  const mediaId = await withRetry(async () => {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mimeType);
    form.append('file', new Blob([buffer], { type: mimeType }), `trade-alert.${ext}`);

    const res = await fetch(`${baseUrl}/media`, {
      method: 'POST',
      headers: { Authorization: authHeader },
      body: form,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.error?.message || `Media upload failed (HTTP ${res.status})`;
      throw new HttpProviderError(errMsg, {
        status: res.status,
        code: data?.error?.code ?? null,
        retryable: isRetryableStatus(res.status),
      });
    }
    if (!data?.id) {
      throw new HttpProviderError('Meta media upload succeeded without returning media id.', {
        status: 502,
        retryable: false,
      });
    }
    return data.id;
  });

  // Step B: Dispatch image message with caption
  try {
    return await withRetry(async () => {
      const res = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'image',
          image: {
            id: mediaId,
            caption: sanitizeCaption(caption),
          },
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errCode = data?.error?.code ?? null;
        const errMsg = data?.error?.message || `Message dispatch failed (HTTP ${res.status})`;
        throw new HttpProviderError(errMsg, {
          status: res.status,
          code: errCode,
          retryable: isRetryableStatus(res.status),
        });
      }
      return {
        providerMessageId: data?.messages?.[0]?.id || mediaId,
        usedTemplateFallback: false,
      };
    });
  } catch (err) {
    const isWindowError =
      err?.code === 131047 ||
      err?.code === 131026 ||
      /24[- ]?hour|re-?engagement|outside the allowed window/i.test(err?.message || '');

    if (isWindowError && templateName) {
      // Fall back to approved utility template so urgent A+ alerts still reach the user
      return withRetry(async () => {
        const summaryLine =
          [
            tradePayload?.pair,
            tradePayload?.timeframe,
            tradePayload?.action,
            tradePayload?.entryPrice != null ? `Entry ${tradePayload.entryPrice}` : null,
          ]
            .filter(Boolean)
            .join(' • ') || 'Trade Alert Ready';

        const res = await fetch(`${baseUrl}/messages`, {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to,
            type: 'template',
            template: {
              name: templateName,
              language: { code: templateLanguage || 'en_US' },
              components: [
                {
                  type: 'header',
                  parameters: [{ type: 'image', image: { id: mediaId } }],
                },
                {
                  type: 'body',
                  parameters: [{ type: 'text', text: summaryLine }],
                },
              ],
            },
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new HttpProviderError(
            `24h window closed & template fallback "${templateName}" failed: ${
              data?.error?.message || `HTTP ${res.status}`
            }`,
            {
              status: res.status,
              code: data?.error?.code ?? null,
              retryable: isRetryableStatus(res.status),
            }
          );
        }
        return {
          providerMessageId: data?.messages?.[0]?.id || mediaId,
          usedTemplateFallback: true,
        };
      });
    }

    if (isWindowError) {
      throw new HttpProviderError(
        'Meta 24-hour customer-care window is closed. Send any message from your WhatsApp phone to your Business number to reopen it, or configure META_TEMPLATE_NAME in server/.env.',
        { status: err.status || 400, code: err.code, retryable: false }
      );
    }
    throw err;
  }
}

/**
 * Provider 2: Twilio WhatsApp API
 * Stages the image under a random unguessable short-TTL /media/:token URL.
 */
export async function sendViaTwilio({ buffer, mimeType, caption, config, stageMedia }) {
  const { accountSid, authToken, from, publicMediaBaseUrl } = config.twilio;
  const toDigits = config.recipientDigits;

  if (!accountSid || !authToken || !from || !toDigits) {
    throw new HttpProviderError(
      'Twilio is not fully configured in server/.env (check TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM, RECIPIENT_WA_NUMBER).',
      { status: 400, retryable: false }
    );
  }
  if (!publicMediaBaseUrl || !/^https?:\/\//i.test(publicMediaBaseUrl)) {
    throw new HttpProviderError(
      'Twilio requires PUBLIC_MEDIA_BASE_URL in server/.env so Twilio servers can fetch the temporary chart screenshot.',
      { status: 400, retryable: false }
    );
  }

  const token = stageMedia(buffer, mimeType);
  const mediaUrl = `${publicMediaBaseUrl}/media/${token}`;
  const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const normalizedFrom = from.startsWith('whatsapp:') ? from : `whatsapp:${from}`;
  const normalizedTo = `whatsapp:+${toDigits}`;

  return withRetry(async () => {
    const body = new URLSearchParams({
      From: normalizedFrom,
      To: normalizedTo,
      Body: sanitizeCaption(caption),
      MediaUrl: mediaUrl,
    });

    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      }
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new HttpProviderError(data?.message || `Twilio error (HTTP ${res.status})`, {
        status: res.status,
        code: data?.code ?? null,
        retryable: isRetryableStatus(res.status),
      });
    }
    return {
      providerMessageId: data?.sid || 'twilio-sent',
      usedTemplateFallback: false,
    };
  });
}

/**
 * Provider 3: Custom Webhook
 * Sends full JSON payload with optional Bearer token + HMAC-SHA256 signature.
 */
export async function sendViaCustomWebhook({
  imageBase64,
  mimeType,
  caption,
  tradePayload,
  alertId,
  timestamp,
  config,
}) {
  const { url, secret } = config.webhook;
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new HttpProviderError(
      'CUSTOM_WEBHOOK_URL is missing or invalid in server/.env.',
      { status: 400, retryable: false }
    );
  }

  const rawBody = JSON.stringify({
    imageBase64,
    mimeType,
    caption,
    tradePayload: tradePayload || null,
    alertId,
    timestamp,
  });

  const headers = { 'Content-Type': 'application/json' };
  if (secret) {
    headers.Authorization = `Bearer ${secret}`;
    const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    headers['X-Webhook-Signature'] = `sha256=${signature}`;
  }

  return withRetry(async () => {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: rawBody,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new HttpProviderError(
        `Custom webhook returned HTTP ${res.status}${text ? `: ${text.slice(0, 140)}` : ''}`,
        {
          status: res.status,
          retryable: isRetryableStatus(res.status),
        }
      );
    }

    const data = await res.json().catch(() => ({}));
    return {
      providerMessageId: data?.id || data?.messageId || `wh-${Date.now()}`,
      usedTemplateFallback: false,
    };
  });
}
