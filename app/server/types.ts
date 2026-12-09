export type TriggerStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';

export interface DeviceRecord {
  device_id: string;
  device_secret_hash: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  start_minute: number;
  end_minute: number;
  daily_count: number;
  planned_count: number;
  min_gap_minutes: number;
  timezone: string;
  updated_at: string;
}

export interface TriggerRecord {
  id: string;
  device_id: string;
  scheduled_at: string;
  local_date: string;
  status: TriggerStatus;
  attempt_count: number;
  last_error: string | null;
}

export interface PublicDeviceView {
  device_id: string;
  start_minute: number;
  end_minute: number;
  daily_count: number;
  planned_count: number;
  min_gap_minutes: number;
  timezone: string;
  updated_at: string;
  has_subscription: boolean;
}
