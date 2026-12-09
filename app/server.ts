import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  deleteDeviceAndTriggers,
  getDevice,
  getTriggersForDevice,
  getVapidPublicKey,
  hashSecret,
  replacePendingTriggersForDevice,
  toPublicDeviceView,
  upsertDevice,
  verifySecret,
} from './server/store.ts';
import { isValidTimeZone } from './server/timezone.ts';
import {
  computePlannedCount,
  getWindowLengthMinutes,
  scheduleTriggersForDevice,
} from './server/scheduler.ts';
import { runSchedulerTick, sendNeutralPush } from './server/pushRunner.ts';
import { DeviceRecord } from './server/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/vapid-public-key', (_req, res) => {
    res.json({ publicKey: getVapidPublicKey() });
  });

  app.post('/api/schedule-preview', (req, res) => {
    const body = req.body ?? {};
    const startMinute = Number(body.start_minute);
    const endMinute = Number(body.end_minute);
    const dailyCount = Number(body.daily_count);
    const minGapMinutes = Number(body.min_gap_minutes ?? 0);
    const timezone = typeof body.timezone === 'string' ? body.timezone.trim() : '';

    if (
      !Number.isInteger(startMinute) ||
      startMinute < 0 ||
      startMinute > 1439 ||
      !Number.isInteger(endMinute) ||
      endMinute < 0 ||
      endMinute > 1439 ||
      !Number.isInteger(dailyCount) ||
      dailyCount < 1 ||
      dailyCount > 48 ||
      !Number.isInteger(minGapMinutes) ||
      minGapMinutes < 0 ||
      minGapMinutes > 720 ||
      !timezone ||
      !isValidTimeZone(timezone)
    ) {
      return res.status(400).json({ error: 'Ungültige Zeitplan-Parameter' });
    }

    const windowMinutes = getWindowLengthMinutes(startMinute, endMinute);
    const plannedCount = computePlannedCount(windowMinutes, dailyCount, minGapMinutes);
    const previewTriggers = scheduleTriggersForDevice(
      {
        device_id: 'preview',
        start_minute: startMinute,
        end_minute: endMinute,
        daily_count: dailyCount,
        min_gap_minutes: minGapMinutes,
        timezone,
      },
      new Date()
    );

    return res.json({
      window_minutes: windowMinutes,
      daily_count: dailyCount,
      planned_count: plannedCount,
      triggers: previewTriggers,
    });
  });

  app.put('/api/device', (req, res) => {
    const secret = extractBearerToken(req.headers.authorization);
    if (!secret || secret.length < 16) {
      return res.status(401).json({ error: 'Ungültiges oder fehlendes Geräte-Secret' });
    }

    const body = req.body ?? {};
    const deviceId = typeof body.device_id === 'string' ? body.device_id.trim() : '';
    const startMinute = Number(body.start_minute);
    const endMinute = Number(body.end_minute);
    const dailyCount = Number(body.daily_count);
    const minGapMinutes = Number(body.min_gap_minutes ?? 0);
    const timezone = typeof body.timezone === 'string' ? body.timezone.trim() : '';
    const sub = body.subscription;

    if (!deviceId || deviceId.length < 8 || deviceId.length > 128) {
      return res.status(400).json({ error: 'Ungültige device_id' });
    }
    if (
      !Number.isInteger(startMinute) ||
      startMinute < 0 ||
      startMinute > 1439 ||
      !Number.isInteger(endMinute) ||
      endMinute < 0 ||
      endMinute > 1439
    ) {
      return res.status(400).json({ error: 'Start- und Endzeit müssen zwischen 0 und 1439 Minuten liegen' });
    }
    if (!Number.isInteger(dailyCount) || dailyCount < 1 || dailyCount > 48) {
      return res.status(400).json({ error: 'Tägliche Anzahl muss zwischen 1 und 48 liegen' });
    }
    if (!Number.isInteger(minGapMinutes) || minGapMinutes < 0 || minGapMinutes > 720) {
      return res.status(400).json({ error: 'Mindestabstand muss zwischen 0 und 720 Minuten liegen' });
    }
    if (!timezone || !isValidTimeZone(timezone)) {
      return res.status(400).json({ error: 'Ungültige IANA-Zeitzone' });
    }

    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

    if (!endpoint || !p256dh || !auth) {
      return res.status(400).json({
        error: 'Vollständige PushSubscription (endpoint, p256dh, auth) erforderlich',
      });
    }

    const existing = getDevice(deviceId);
    if (existing && !verifySecret(secret, existing.device_secret_hash)) {
      return res.status(401).json({ error: 'Geräte-Secret stimmt nicht überein' });
    }

    const windowMinutes = getWindowLengthMinutes(startMinute, endMinute);
    const plannedCount = computePlannedCount(windowMinutes, dailyCount, minGapMinutes);

    const record: DeviceRecord = {
      device_id: deviceId,
      device_secret_hash: existing ? existing.device_secret_hash : hashSecret(secret),
      endpoint,
      p256dh,
      auth,
      start_minute: startMinute,
      end_minute: endMinute,
      daily_count: dailyCount,
      planned_count: plannedCount,
      min_gap_minutes: minGapMinutes,
      timezone,
      updated_at: new Date().toISOString(),
    };

    upsertDevice(record);
    const newTriggers = scheduleTriggersForDevice(record, new Date());
    replacePendingTriggersForDevice(deviceId, newTriggers);

    return res.json({
      device: toPublicDeviceView(record),
      planned_count: plannedCount,
      triggers: getTriggersForDevice(deviceId),
    });
  });

  app.get('/api/device/triggers', (req, res) => {
    const secret = extractBearerToken(req.headers.authorization);
    const deviceIdHeader = req.headers['x-device-id'];
    const deviceId =
      typeof deviceIdHeader === 'string'
        ? deviceIdHeader.trim()
        : typeof req.query.device_id === 'string'
          ? req.query.device_id.trim()
          : '';

    if (!deviceId || !secret) {
      return res.status(401).json({ error: 'Authentifizierung erforderlich' });
    }

    const existing = getDevice(deviceId);
    if (!existing) {
      return res.status(404).json({ error: 'Gerät nicht registriert' });
    }
    if (!verifySecret(secret, existing.device_secret_hash)) {
      return res.status(401).json({ error: 'Ungültiges Geräte-Secret' });
    }

    return res.json({
      device: toPublicDeviceView(existing),
      triggers: getTriggersForDevice(deviceId),
    });
  });

  app.delete('/api/device', (req, res) => {
    const secret = extractBearerToken(req.headers.authorization);
    const deviceIdHeader = req.headers['x-device-id'];
    const bodyDeviceId =
      typeof req.body?.device_id === 'string' ? req.body.device_id.trim() : '';
    const deviceId =
      typeof deviceIdHeader === 'string' ? deviceIdHeader.trim() : bodyDeviceId;

    if (!deviceId || !secret) {
      return res.status(401).json({ error: 'Authentifizierung erforderlich' });
    }

    const existing = getDevice(deviceId);
    if (!existing) {
      return res.json({ deleted: true });
    }
    if (!verifySecret(secret, existing.device_secret_hash)) {
      return res.status(401).json({ error: 'Ungültiges Geräte-Secret' });
    }

    deleteDeviceAndTriggers(deviceId);
    return res.json({ deleted: true });
  });

  app.post('/api/device/test-push', async (req, res) => {
    const secret = extractBearerToken(req.headers.authorization);
    const deviceIdHeader = req.headers['x-device-id'];
    const bodyDeviceId =
      typeof req.body?.device_id === 'string' ? req.body.device_id.trim() : '';
    const deviceId =
      typeof deviceIdHeader === 'string' ? deviceIdHeader.trim() : bodyDeviceId;

    if (!deviceId || !secret) {
      return res.status(401).json({ error: 'Authentifizierung erforderlich' });
    }

    const existing = getDevice(deviceId);
    if (!existing) {
      return res.status(404).json({ error: 'Gerät nicht registriert' });
    }
    if (!verifySecret(secret, existing.device_secret_hash)) {
      return res.status(401).json({ error: 'Ungültiges Geräte-Secret' });
    }

    const result = await sendNeutralPush(existing);
    if (!result.ok) {
      return res.status(result.statusCode || 502).json({
        ok: false,
        error: result.error,
        deletedDevice: Boolean(result.deletedDevice),
      });
    }

    return res.json({ ok: true, statusCode: result.statusCode });
  });

  app.post('/api/scheduler/run', async (_req, res) => {
    const summary = await runSchedulerTick(new Date());
    res.json(summary);
  });

  const cronInterval = setInterval(() => {
    void runSchedulerTick(new Date());
  }, 30_000);
  cronInterval.unref();

  if (isProd) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ImpulsLog PWA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
