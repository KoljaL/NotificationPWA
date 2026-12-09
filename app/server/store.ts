import { createHash, timingSafeEqual } from 'node:crypto';
import { generateVAPIDKeys, setVapidDetails } from 'web-push';
import { DeviceRecord, PublicDeviceView, TriggerRecord } from './types.ts';

let vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
let vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
const vapidSubject =
  process.env.VAPID_SUBJECT?.trim() || 'mailto:notifications@impulslog.local';

if (!vapidPublicKey || !vapidPrivateKey) {
  const generated = generateVAPIDKeys();
  vapidPublicKey = generated.publicKey;
  vapidPrivateKey = generated.privateKey;
}

setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

export function getVapidPublicKey(): string {
  return vapidPublicKey;
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function verifySecret(secret: string, storedHash: string): boolean {
  const incomingHash = hashSecret(secret);
  const a = Buffer.from(incomingHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const devices = new Map<string, DeviceRecord>();
let triggers: TriggerRecord[] = [];

export function getDevice(deviceId: string): DeviceRecord | undefined {
  return devices.get(deviceId);
}

export function upsertDevice(record: DeviceRecord): void {
  devices.set(record.device_id, record);
}

export function deleteDeviceAndTriggers(deviceId: string): boolean {
  const existed = devices.delete(deviceId);
  triggers = triggers.filter((t) => t.device_id !== deviceId);
  return existed;
}

export function getTriggersForDevice(deviceId: string): TriggerRecord[] {
  return triggers
    .filter((t) => t.device_id === deviceId)
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
}

export function replacePendingTriggersForDevice(
  deviceId: string,
  newTriggers: TriggerRecord[]
): void {
  triggers = triggers.filter(
    (t) => !(t.device_id === deviceId && t.status === 'pending')
  );
  triggers.push(...newTriggers);
}

export function getDuePendingTriggers(now: Date): TriggerRecord[] {
  const nowMs = now.getTime();
  return triggers
    .filter(
      (t) => t.status === 'pending' && new Date(t.scheduled_at).getTime() <= nowMs
    )
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
}

export function toPublicDeviceView(device: DeviceRecord): PublicDeviceView {
  return {
    device_id: device.device_id,
    start_minute: device.start_minute,
    end_minute: device.end_minute,
    daily_count: device.daily_count,
    planned_count: device.planned_count,
    min_gap_minutes: device.min_gap_minutes,
    timezone: device.timezone,
    updated_at: device.updated_at,
    has_subscription: Boolean(device.endpoint && device.p256dh && device.auth),
  };
}
