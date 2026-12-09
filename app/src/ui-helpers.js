export const COMMON_TIMEZONES = [
  'Europe/Berlin',
  'Europe/Vienna',
  'Europe/Zurich',
  'Europe/London',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Tokyo',
];

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function minutesToTimeString(totalMinutes) {
  const clamped = ((Number(totalMinutes) || 0) % 1440 + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function timeStringToMinutes(timeStr) {
  const parts = String(timeStr || '08:00').split(':');
  const h = Math.min(23, Math.max(0, Number(parts[0]) || 0));
  const m = Math.min(59, Math.max(0, Number(parts[1]) || 0));
  return h * 60 + m;
}

export function formatIsoLocal(isoString, timeZone) {
  try {
    const dt = new Date(isoString);
    return new Intl.DateTimeFormat('de-DE', {
      timeZone: timeZone || undefined,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(dt);
  } catch {
    return isoString;
  }
}

export function formatIsoUtcShort(isoString) {
  try {
    const dt = new Date(isoString);
    return dt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return isoString;
  }
}

export function getWindowSummaryText(startMinute, endMinute) {
  const len =
    endMinute > startMinute
      ? endMinute - startMinute
      : 1440 - startMinute + endMinute;
  const hours = Math.floor(len / 60);
  const mins = len % 60;
  const overnightNote = endMinute <= startMinute ? ' (über Mitternacht)' : '';
  return `${hours} Std. ${mins} Min.${overnightNote}`;
}

export function statusLabel(status) {
  switch (status) {
    case 'pending':
      return { text: 'Ausstehend', colorClass: 'text-slate-700' };
    case 'sending':
      return { text: 'Wird gesendet', colorClass: 'text-blue-700' };
    case 'sent':
      return { text: 'Gesendet', colorClass: 'text-emerald-700' };
    case 'failed':
      return { text: 'Fehlgeschlagen', colorClass: 'text-rose-700' };
    case 'skipped':
      return { text: 'Übersprungen', colorClass: 'text-amber-700' };
    default:
      return { text: status, colorClass: 'text-slate-600' };
  }
}
