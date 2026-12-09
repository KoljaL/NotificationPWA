export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getLocalParts(date: Date, timeZone: string): LocalDateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

export function getLocalDateString(date: Date, timeZone: string): string {
  const p = getLocalParts(date, timeZone);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function getOffsetMs(utcDate: Date, timeZone: string): number {
  const p = getLocalParts(utcDate, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const utcRounded = Math.floor(utcDate.getTime() / 1000) * 1000;
  return asUtc - utcRounded;
}

/**
 * Converts a local date ("YYYY-MM-DD") and minute-of-day offset into a UTC Date.
 * DST rules per Konzept-PoC.md §7:
 * - Non-existent local times shift forward to the next valid time.
 * - Ambiguous local times map to the first valid occurrence.
 */
export function localDateTimeToUtc(
  localDateStr: string,
  minuteOffset: number,
  timeZone: string
): Date | null {
  try {
    const extraDays = Math.floor(minuteOffset / 1440);
    const minuteInDay = ((minuteOffset % 1440) + 1440) % 1440;
    const effectiveDate =
      extraDays === 0 ? localDateStr : addDaysToDateString(localDateStr, extraDays);

    const [year, month, day] = effectiveDate.split('-').map(Number);
    const hour = Math.floor(minuteInDay / 60);
    const minute = minuteInDay % 60;

    const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, 0);

    const offsetEarly = getOffsetMs(new Date(targetWallMs - 2 * 3600_000), timeZone);
    const offsetLate = getOffsetMs(new Date(targetWallMs + 2 * 3600_000), timeZone);

    const candidateEarly = new Date(targetWallMs - offsetEarly);
    const candidateLate = new Date(targetWallMs - offsetLate);

    const earlyParts = getLocalParts(candidateEarly, timeZone);
    if (
      earlyParts.year === year &&
      earlyParts.month === month &&
      earlyParts.day === day &&
      earlyParts.hour === hour &&
      earlyParts.minute === minute
    ) {
      return candidateEarly;
    }

    const lateParts = getLocalParts(candidateLate, timeZone);
    if (
      lateParts.year === year &&
      lateParts.month === month &&
      lateParts.day === day &&
      lateParts.hour === hour &&
      lateParts.minute === minute
    ) {
      return candidateLate;
    }

    // Spring-forward gap: shift forward to the next valid local time
    for (let step = 1; step <= 180; step++) {
      const probe = new Date(candidateEarly.getTime() + step * 60_000);
      const probeParts = getLocalParts(probe, timeZone);
      const probeWall = Date.UTC(
        probeParts.year,
        probeParts.month - 1,
        probeParts.day,
        probeParts.hour,
        probeParts.minute,
        0
      );
      if (probeWall >= targetWallMs) {
        return probe;
      }
    }

    return candidateLate;
  } catch {
    return null;
  }
}
