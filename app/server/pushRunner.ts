import { sendNotification } from 'web-push';
import {
  deleteDeviceAndTriggers,
  getDevice,
  getDuePendingTriggers,
} from './store.ts';
import { DeviceRecord } from './types.ts';

const NEUTRAL_PAYLOAD = JSON.stringify({
  title: 'Kurze Erinnerung',
  body: 'Zeit für einen kurzen Eintrag in deinem Formular.',
  tag: 'impulslog-reminder',
  url: '/?from=push',
});

export interface PushDispatchResult {
  ok: boolean;
  statusCode?: number;
  deletedDevice?: boolean;
  error?: string;
}

export async function sendNeutralPush(
  device: DeviceRecord
): Promise<PushDispatchResult> {
  if (!device.endpoint || !device.p256dh || !device.auth) {
    return { ok: false, error: 'Keine gültige PushSubscription hinterlegt' };
  }

  try {
    const response = await sendNotification(
      {
        endpoint: device.endpoint,
        keys: {
          p256dh: device.p256dh,
          auth: device.auth,
        },
      },
      NEUTRAL_PAYLOAD,
      { TTL: 300 }
    );
    return { ok: true, statusCode: response.statusCode };
  } catch (err: unknown) {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode: unknown }).statusCode)
        : undefined;

    if (statusCode === 404 || statusCode === 410) {
      deleteDeviceAndTriggers(device.device_id);
      return {
        ok: false,
        statusCode,
        deletedDevice: true,
        error: `Push-Endpoint ungültig (${statusCode}), Gerät entfernt`,
      };
    }

    const sanitizedMsg =
      statusCode === 401 || statusCode === 403
        ? `VAPID-Autorisierung fehlgeschlagen (${statusCode})`
        : statusCode === 429
          ? 'Rate-Limit des Push-Dienstes (429)'
          : statusCode === 500 || statusCode === 503
            ? `Temporärer Push-Dienstfehler (${statusCode})`
            : statusCode === 400
              ? 'Ungültige Push-Anfrage (400)'
              : 'Push-Versand fehlgeschlagen';

    return { ok: false, statusCode, error: sanitizedMsg };
  }
}

export interface SchedulerRunSummary {
  checked: number;
  sent: number;
  skipped: number;
  failed: number;
  deletedDevices: number;
}

let isRunning = false;

export async function runSchedulerTick(
  now: Date = new Date()
): Promise<SchedulerRunSummary> {
  if (isRunning) {
    return { checked: 0, sent: 0, skipped: 0, failed: 0, deletedDevices: 0 };
  }
  isRunning = true;

  const summary: SchedulerRunSummary = {
    checked: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    deletedDevices: 0,
  };

  try {
    const due = getDuePendingTriggers(now);
    summary.checked = due.length;

    const byDevice = new Map<string, typeof due>();
    for (const trigger of due) {
      const list = byDevice.get(trigger.device_id) ?? [];
      list.push(trigger);
      byDevice.set(trigger.device_id, list);
    }

    for (const [deviceId, list] of byDevice.entries()) {
      const device = getDevice(deviceId);
      if (!device) {
        for (const t of list) {
          t.status = 'skipped';
          t.last_error = 'Gerät nicht gefunden';
          summary.skipped++;
        }
        continue;
      }

      const latestTrigger = list[list.length - 1];
      for (let i = 0; i < list.length - 1; i++) {
        list[i].status = 'skipped';
        list[i].last_error = 'Verfallen (neuerer Trigger aktiv)';
        summary.skipped++;
      }

      latestTrigger.status = 'sending';
      latestTrigger.attempt_count += 1;

      const result = await sendNeutralPush(device);
      if (result.ok) {
        latestTrigger.status = 'sent';
        latestTrigger.last_error = null;
        summary.sent++;
      } else if (result.deletedDevice) {
        summary.deletedDevices++;
      } else {
        latestTrigger.status = 'failed';
        latestTrigger.last_error = result.error ?? 'Versandfehler';
        summary.failed++;
      }
    }
  } finally {
    isRunning = false;
  }

  return summary;
}
