<?php
declare(strict_types=1);

function is_valid_iana_timezone(string $tz): bool
{
    return in_array($tz, DateTimeZone::listIdentifiers(), true);
}

function get_window_length_minutes(int $startMinute, int $endMinute): int
{
    if ($endMinute > $startMinute) {
        return $endMinute - $startMinute;
    }
    // Endzeit <= Startzeit liegt am folgenden Kalendertag
    return (1440 - $startMinute) + $endMinute;
}

function compute_planned_count(int $windowMinutes, int $dailyCount, int $minGapMinutes): int
{
    if ($dailyCount <= 0 || $windowMinutes <= 0) {
        return 0;
    }
    if ($minGapMinutes <= 0) {
        return min($dailyCount, $windowMinutes);
    }
    $maxPossible = intdiv($windowMinutes - 1, $minGapMinutes) + 1;
    return max(1, min($dailyCount, $maxPossible));
}

/**
 * @return int[]
 */
function generate_jitter_offsets(int $windowMinutes, int $plannedCount, int $minGapMinutes): array
{
    if ($plannedCount <= 0 || $windowMinutes <= 0) {
        return [];
    }
    if ($plannedCount === 1) {
        return [random_int(0, $windowMinutes - 1)];
    }

    $gap = max(0, $minGapMinutes);
    $reservedGapTotal = ($plannedCount - 1) * $gap;
    $slack = max(0, $windowMinutes - $reservedGapTotal);
    $slotWidth = $slack / $plannedCount;

    $offsets = [];
    for ($i = 0; $i < $plannedCount; $i++) {
        $slotStart = $i * $slotWidth;
        $randUnit = random_int(0, 1000000) / 1000000.0;
        $u = $slotStart + $randUnit * max(0.001, $slotWidth);
        $minuteOffset = min($windowMinutes - 1, (int) round($u + $i * $gap));
        $offsets[] = $minuteOffset;
    }

    sort($offsets, SORT_NUMERIC);

    for ($i = 1; $i < count($offsets); $i++) {
        if ($offsets[$i] - $offsets[$i - 1] < $gap) {
            $offsets[$i] = min($windowMinutes - 1, $offsets[$i - 1] + $gap);
        }
    }

    return $offsets;
}

/**
 * Konvertiert lokale Datum-/Minutenangabe gemäß DST-Regeln (Konzept-PoC.md §7) in UTC.
 */
function local_date_time_to_utc(string $localDateStr, int $minuteOffset, string $timezone): ?DateTimeImmutable
{
    try {
        $tz = new DateTimeZone($timezone);
        $utcTz = new DateTimeZone('UTC');

        $extraDays = intdiv($minuteOffset, 1440);
        $minuteInDay = (($minuteOffset % 1440) + 1440) % 1440;

        $baseDate = new DateTimeImmutable($localDateStr . ' 00:00:00', $tz);
        if ($extraDays !== 0) {
            $baseDate = $baseDate->modify(($extraDays > 0 ? '+' : '') . $extraDays . ' days');
        }

        $effectiveDateStr = $baseDate->format('Y-m-d');
        $hour = intdiv($minuteInDay, 60);
        $minute = $minuteInDay % 60;
        $wallClock = sprintf('%s %02d:%02d:00', $effectiveDateStr, $hour, $minute);

        // DateTimeImmutable verschiebt nicht existierende Zeiten automatisch vorwärts (Spring Forward)
        $localDt = new DateTimeImmutable($wallClock, $tz);

        // Bei doppelten Zeiten (Fall Back) die erste gültige Zeit wählen
        $oneHourEarlier = $localDt->modify('-1 hour');
        if ($oneHourEarlier->format('Y-m-d H:i:s') === $localDt->format('Y-m-d H:i:s')) {
            $localDt = $oneHourEarlier;
        }

        return $localDt->setTimezone($utcTz);
    } catch (Throwable) {
        return null;
    }
}

/**
 * @param array{device_id:string,start_minute:int,end_minute:int,daily_count:int,min_gap_minutes:int,timezone:string} $device
 * @return array<int, array<string, mixed>>
 */
function schedule_triggers_for_device(array $device, ?DateTimeImmutable $nowUtc = null): array
{
    $utcTz = new DateTimeZone('UTC');
    $tz = new DateTimeZone($device['timezone']);
    $now = ($nowUtc ?? new DateTimeImmutable('now', $utcTz))->setTimezone($utcTz);
    $localNow = $now->setTimezone($tz);

    $windowMinutes = get_window_length_minutes((int) $device['start_minute'], (int) $device['end_minute']);
    $plannedCount = compute_planned_count(
        $windowMinutes,
        (int) $device['daily_count'],
        (int) $device['min_gap_minutes']
    );
    if ($plannedCount === 0) {
        return [];
    }

    $nowMinuteInDay = ((int) $localNow->format('H')) * 60 + ((int) $localNow->format('i'));
    $todayStr = $localNow->format('Y-m-d');

    $anchorDateStr = $todayStr;
    $isOvernight = $device['end_minute'] <= $device['start_minute'];
    if ($isOvernight && $nowMinuteInDay < $device['end_minute']) {
        $anchorDateStr = $localNow->modify('-1 day')->format('Y-m-d');
    } elseif (!$isOvernight && $nowMinuteInDay >= $device['end_minute']) {
        $anchorDateStr = $localNow->modify('+1 day')->format('Y-m-d');
    }

    $buildForAnchor = function (string $dateStr) use ($device, $windowMinutes, $plannedCount, $now, $tz): array {
        $offsets = generate_jitter_offsets($windowMinutes, $plannedCount, (int) $device['min_gap_minutes']);
        $items = [];
        foreach ($offsets as $offset) {
            $utcDate = local_date_time_to_utc($dateStr, (int) $device['start_minute'] + $offset, $device['timezone']);
            if ($utcDate === null || $utcDate->getTimestamp() <= $now->getTimestamp()) {
                continue;
            }
            $items[] = [
                'id' => generate_uuid_v4(),
                'device_id' => $device['device_id'],
                'scheduled_at' => $utcDate->format('Y-m-d\TH:i:s\Z'),
                'local_date' => $utcDate->setTimezone($tz)->format('Y-m-d'),
                'status' => 'pending',
                'attempt_count' => 0,
                'last_error' => null,
            ];
        }
        return $items;
    };

    $triggers = $buildForAnchor($anchorDateStr);
    if (count($triggers) === 0) {
        $nextAnchor = (new DateTimeImmutable($anchorDateStr . ' 12:00:00', $tz))->modify('+1 day')->format('Y-m-d');
        $triggers = $buildForAnchor($nextAnchor);
    }

    return $triggers;
}
