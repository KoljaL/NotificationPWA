import { randomUUID } from 'node:crypto';
import { TriggerRecord } from './types.ts';
import {
  addDaysToDateString,
  getLocalDateString,
  getLocalParts,
  localDateTimeToUtc,
} from './timezone.ts';

export interface ScheduleParams {
  device_id: string;
  start_minute: number;
  end_minute: number;
  daily_count: number;
  min_gap_minutes: number;
  timezone: string;
}

export function getWindowLengthMinutes(startMinute: number, endMinute: number): number {
  if (endMinute > startMinute) {
    return endMinute - startMinute;
  }
  return 1440 - startMinute + endMinute;
}

export function computePlannedCount(
  windowMinutes: number,
  dailyCount: number,
  minGapMinutes: number
): number {
  if (dailyCount <= 0 || windowMinutes <= 0) return 0;
  if (minGapMinutes <= 0) {
    return Math.min(dailyCount, windowMinutes);
  }
  const maxPossible = Math.floor((windowMinutes - 1) / minGapMinutes) + 1;
  return Math.max(1, Math.min(dailyCount, maxPossible));
}

export function generateJitterOffsets(
  windowMinutes: number,
  plannedCount: number,
  minGapMinutes: number
): number[] {
  if (plannedCount <= 0 || windowMinutes <= 0) return [];
  if (plannedCount === 1) {
    return [Math.floor(Math.random() * windowMinutes)];
  }

  const gap = Math.max(0, minGapMinutes);
  const reservedGapTotal = (plannedCount - 1) * gap;
  const slack = Math.max(0, windowMinutes - reservedGapTotal);
  const slotWidth = slack / plannedCount;

  const offsets: number[] = [];
  for (let i = 0; i < plannedCount; i++) {
    const slotStart = i * slotWidth;
    const u = slotStart + Math.random() * Math.max(0.001, slotWidth);
    const minuteOffset = Math.min(windowMinutes - 1, Math.round(u + i * gap));
    offsets.push(minuteOffset);
  }

  offsets.sort((a, b) => a - b);

  for (let i = 1; i < offsets.length; i++) {
    if (offsets[i] - offsets[i - 1] < gap) {
      offsets[i] = Math.min(windowMinutes - 1, offsets[i - 1] + gap);
    }
  }

  return offsets;
}

export function scheduleTriggersForDevice(
  params: ScheduleParams,
  now: Date = new Date()
): TriggerRecord[] {
  const windowMinutes = getWindowLengthMinutes(params.start_minute, params.end_minute);
  const plannedCount = computePlannedCount(
    windowMinutes,
    params.daily_count,
    params.min_gap_minutes
  );

  if (plannedCount === 0) return [];

  const localNowParts = getLocalParts(now, params.timezone);
  const nowMinuteInDay = localNowParts.hour * 60 + localNowParts.minute;
  const todayStr = getLocalDateString(now, params.timezone);

  let anchorDateStr = todayStr;
  const isOvernight = params.end_minute <= params.start_minute;
  if (isOvernight && nowMinuteInDay < params.end_minute) {
    anchorDateStr = addDaysToDateString(todayStr, -1);
  } else if (!isOvernight && nowMinuteInDay >= params.end_minute) {
    anchorDateStr = addDaysToDateString(todayStr, 1);
  }

  const buildForAnchor = (dateStr: string, onlyFuture: boolean): TriggerRecord[] => {
    const offsets = generateJitterOffsets(
      windowMinutes,
      plannedCount,
      params.min_gap_minutes
    );
    const items: TriggerRecord[] = [];
    for (const offset of offsets) {
      const utcDate = localDateTimeToUtc(
        dateStr,
        params.start_minute + offset,
        params.timezone
      );
      if (!utcDate) continue;
      if (onlyFuture && utcDate.getTime() <= now.getTime()) continue;
      items.push({
        id: randomUUID(),
        device_id: params.device_id,
        scheduled_at: utcDate.toISOString(),
        local_date: getLocalDateString(utcDate, params.timezone),
        status: 'pending',
        attempt_count: 0,
        last_error: null,
      });
    }
    return items;
  };

  let triggers = buildForAnchor(anchorDateStr, true);
  if (triggers.length === 0) {
    triggers = buildForAnchor(addDaysToDateString(anchorDateStr, 1), true);
  }
  return triggers;
}
