import {
  addEntry,
  clearAllEntries,
  clearDraft,
  createEmptyDraft,
  deleteEntry,
  ensureDeviceIdentity,
  getDraft,
  getScheduleConfig,
  listEntries,
  saveDraft,
  saveScheduleConfig,
} from './db.js';
import {
  deleteDeviceFromServer,
  detectPushCapabilities,
  ensurePushSubscription,
  fetchDeviceTriggers,
  fetchSchedulePreview,
  getActivePushSubscription,
  runSchedulerNow,
  sendTestPush,
  syncDeviceWithServer,
} from './push.js';
import { initPwaLifecycle, promptPwaInstall, subscribePwaState } from './pwa.js';
import {
  COMMON_TIMEZONES,
  escapeHtml,
  formatIsoLocal,
  formatIsoUtcShort,
  getWindowSummaryText,
  minutesToTimeString,
  statusLabel,
  timeStringToMinutes,
} from './ui-helpers.js';

const state = {
  activeTab: 'form',
  identity: null,
  config: null,
  draft: createEmptyDraft(),
  entries: [],
  triggers: [],
  isPreviewTriggers: false,
  capabilities: detectPushCapabilities(),
  pwa: { isInstallable: false, isInstalled: false, isIOS: false, isOnline: true },
  showIOSGuide: false,
  confirmDeleteHistory: false,
  confirmDeleteDevice: false,
  showSecret: false,
  busyAction: null,
  banner: null,
  pushArrivalNote: null,
};

let bannerTimer = null;

function setBanner(type, message) {
  state.banner = { type, message };
  if (bannerTimer) clearTimeout(bannerTimer);
  render();
  bannerTimer = setTimeout(() => {
    state.banner = null;
    render();
  }, 5000);
}

function handlePushOpenForm() {
  if (state.draft && state.draft.has_user_input) {
    state.pushArrivalNote =
      'Push-Signal empfangen – dein laufender Entwurf wurde beibehalten und nicht überschrieben.';
    if (state.activeTab !== 'form') {
      state.activeTab = 'form';
    }
  } else {
    state.pushArrivalNote = 'Über Push-Erinnerung geöffnet – bereit für deinen Eintrag.';
    state.activeTab = 'form';
  }
  render();
}

function navIconSvg(tab) {
  switch (tab) {
    case 'form':
      return '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>';
    case 'history':
      return '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';
    case 'schedule':
      return '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>';
    case 'device':
      return '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg>';
    default:
      return '';
  }
}

function renderInstallActionHtml() {
  if (state.pwa.isInstalled) {
    return '<button type="button" data-action="go-form" class="px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0">Neuer Eintrag</button>';
  }
  if (state.pwa.isInstallable) {
    return '<button type="button" data-action="install-pwa" class="px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0">App installieren</button>';
  }
  if (state.pwa.isIOS) {
    return '<button type="button" data-action="show-ios-guide" class="px-4 py-2 min-h-[44px] text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0">Auf iOS installieren</button>';
  }
  return '<button type="button" data-action="go-schedule" class="px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0">Erinnerungen</button>';
}

function renderFormView() {
  const { draft, entries, pushArrivalNote } = state;
  const focusButtons = [1, 2, 3, 4, 5]
    .map(
      (n) => `
      <button
        type="button"
        data-action="set-focus"
        data-value="${n}"
        class="flex-1 min-h-[44px] rounded-lg text-sm font-semibold tabular-nums transition-colors ${
          draft.focus_score === n
            ? 'bg-blue-600 text-white shadow-sm'
            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
        }"
      >${n}</button>`
    )
    .join('');

  const energyButtons = [1, 2, 3, 4, 5]
    .map(
      (n) => `
      <button
        type="button"
        data-action="set-energy"
        data-value="${n}"
        class="flex-1 min-h-[44px] rounded-lg text-sm font-semibold tabular-nums transition-colors ${
          draft.energy_score === n
            ? 'bg-slate-900 text-white shadow-sm'
            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
        }"
      >${n}</button>`
    )
    .join('');

  const recentHtml =
    entries.length === 0
      ? '<p class="text-sm text-slate-500 py-4">Noch keine Einträge lokal in IndexedDB gespeichert.</p>'
      : entries
          .slice(0, 3)
          .map(
            (e) => `
          <div class="py-3 border-b border-slate-100 last:border-b-0">
            <div class="flex items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
              <span>${escapeHtml(formatIsoLocal(e.created_at, state.config?.timezone))}</span>
              <span>Fokus ${e.focus_score}/5 · Energie ${e.energy_score}/5</span>
            </div>
            <p class="mt-1 text-sm font-medium text-slate-900 truncate">${escapeHtml(
              e.activity || 'Ohne Tätigkeitsangabe'
            )}</p>
            ${
              e.note
                ? `<p class="mt-0.5 text-xs text-slate-600 line-clamp-2">${escapeHtml(e.note)}</p>`
                : ''
            }
          </div>`
          )
          .join('');

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section class="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div class="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h1 class="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Lokaler Check-in</h1>
            <p class="mt-1 text-sm text-slate-600">Alle Eingaben bleiben ausschließlich in IndexedDB auf diesem Gerät.</p>
          </div>
          <span id="draft-status-text" class="text-xs text-slate-500 tabular-nums">
            ${draft.has_user_input ? 'Entwurf aktiv · lokal gesichert' : 'Bereit für neuen Eintrag'}
          </span>
        </div>

        ${
          pushArrivalNote
            ? `<div class="mt-4 p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center justify-between gap-3">
                <span>${escapeHtml(pushArrivalNote)}</span>
                <button type="button" data-action="dismiss-push-note" class="min-h-[32px] px-2 text-xs font-medium text-blue-700 hover:underline shrink-0">Schließen</button>
              </div>`
            : ''
        }

        <form id="checkin-form" class="mt-5 space-y-5">
          <div>
            <label class="block text-sm font-semibold text-slate-800 mb-2">Fokus-Level (1 = gering, 5 = hoch)</label>
            <div class="flex items-center gap-2">${focusButtons}</div>
          </div>

          <div>
            <label class="block text-sm font-semibold text-slate-800 mb-2">Energie-Level (1 = erschöpft, 5 = wach)</label>
            <div class="flex items-center gap-2">${energyButtons}</div>
          </div>

          <div>
            <label for="input-activity" class="block text-sm font-semibold text-slate-800 mb-1.5">Aktuelle Tätigkeit oder Kontext</label>
            <input
              id="input-activity"
              name="activity"
              type="text"
              value="${escapeHtml(draft.activity)}"
              placeholder="z. B. Tiefe Projektarbeit, Pause, Gespräch"
              class="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label for="input-note" class="block text-sm font-semibold text-slate-800 mb-1.5">Kurze Notiz</label>
            <textarea
              id="input-note"
              name="note"
              rows="4"
              placeholder="Was beschäftigt dich gerade oder was möchtest du festhalten?"
              class="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white resize-y"
            >${escapeHtml(draft.note)}</textarea>
          </div>

          <div class="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              class="flex-1 sm:flex-none min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors cursor-pointer"
            >Eintrag lokal speichern</button>
            <button
              type="button"
              data-action="clear-draft"
              class="min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors cursor-pointer"
            >Entwurf zurücksetzen</button>
          </div>
        </form>
      </section>

      <aside class="lg:col-span-5 space-y-6">
        <div class="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <h2 class="text-base font-bold text-slate-900">Datenschutz & Entwurfsschutz</h2>
          <p class="mt-1.5 text-sm text-slate-600 leading-relaxed">
            Das Backend kennt weder deine Eingaben noch deinen Bearbeitungsstand. Ein Klick auf eine Push-Meldung überschreibt niemals einen laufenden Entwurf.
          </p>
          <div class="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 gap-4 text-sm">
            <div>
              <div class="text-xs text-slate-500">Lokale Einträge</div>
              <div class="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">${entries.length}</div>
            </div>
            <div>
              <div class="text-xs text-slate-500">Push-Erinnerungen</div>
              <div class="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">${
                state.config?.push_enabled
                  ? `${state.config.planned_count ?? state.config.daily_count}/Tag`
                  : 'Inaktiv'
              }</div>
            </div>
          </div>
        </div>

        <div class="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <h2 class="text-base font-bold text-slate-900">Letzte Einträge</h2>
            <button type="button" data-action="go-history" class="text-xs font-semibold text-blue-600 hover:underline min-h-[36px] px-2">Alle ansehen</button>
          </div>
          <div>${recentHtml}</div>
        </div>
      </aside>
    </div>
  `;
}

function renderHistoryView() {
  const { entries, confirmDeleteHistory, config } = state;

  const listHtml =
    entries.length === 0
      ? `<div class="py-12 text-center">
           <p class="text-sm font-medium text-slate-700">Noch keine lokalen Einträge vorhanden.</p>
           <p class="mt-1 text-xs text-slate-500">Speichere deinen ersten Check-in im Tab „Formular“.</p>
         </div>`
      : entries
          .map(
            (e) => `
          <article class="py-4 border-b border-slate-100 last:border-b-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                <span class="font-mono text-slate-700">${escapeHtml(
                  formatIsoLocal(e.created_at, config?.timezone)
                )}</span>
                <span aria-hidden="true">·</span>
                <span>Fokus ${e.focus_score}/5</span>
                <span aria-hidden="true">·</span>
                <span>Energie ${e.energy_score}/5</span>
                ${
                  e.triggered_by_push
                    ? '<span aria-hidden="true">·</span><span class="text-blue-700 font-medium">Push-Impuls</span>'
                    : ''
                }
              </div>
              <h3 class="mt-1 text-sm font-semibold text-slate-900">${escapeHtml(
                e.activity || 'Ohne Tätigkeitsangabe'
              )}</h3>
              ${
                e.note
                  ? `<p class="mt-1 text-sm text-slate-600 whitespace-pre-wrap">${escapeHtml(e.note)}</p>`
                  : ''
              }
            </div>
            <button
              type="button"
              data-action="delete-entry"
              data-id="${escapeHtml(e.id)}"
              class="self-start min-h-[44px] px-3 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
            >Löschen</button>
          </article>`
          )
          .join('');

  return `
    <section class="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h1 class="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Lokaler Verlauf</h1>
          <p class="mt-1 text-sm text-slate-600 tabular-nums">${entries.length} Einträge lokal in IndexedDB gespeichert.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-action="export-json"
            ${entries.length === 0 ? 'disabled' : ''}
            class="min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 rounded-xl hover:bg-slate-200 disabled:opacity-40 transition-colors"
          >JSON exportieren</button>
          ${
            confirmDeleteHistory
              ? `<button type="button" data-action="confirm-clear-history" class="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-rose-600 rounded-xl hover:bg-rose-700 transition-colors">Wirklich alle löschen</button>
                 <button type="button" data-action="cancel-clear-history" class="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl">Abbrechen</button>`
              : `<button
                  type="button"
                  data-action="ask-clear-history"
                  ${entries.length === 0 ? 'disabled' : ''}
                  class="min-h-[44px] px-4 py-2 text-xs font-medium text-rose-700 bg-rose-50 rounded-xl hover:bg-rose-100 disabled:opacity-40 transition-colors"
                >Alle löschen</button>`
          }
        </div>
      </div>
      <div class="mt-2">${listHtml}</div>
    </section>
  `;
}

function renderScheduleView() {
  const { config, triggers, isPreviewTriggers, capabilities, busyAction } = state;
  const startStr = minutesToTimeString(config.start_minute);
  const endStr = minutesToTimeString(config.end_minute);
  const tzOptions = Array.from(new Set([config.timezone, ...COMMON_TIMEZONES])).map(
    (tz) =>
      `<option value="${escapeHtml(tz)}" ${
        tz === config.timezone ? 'selected' : ''
      }>${escapeHtml(tz)}</option>`
  );

  const windowSummary = getWindowSummaryText(config.start_minute, config.end_minute);
  const plannedDiffers =
    config.planned_count !== null && config.planned_count < config.daily_count;

  const triggerRowsHtml =
    triggers.length === 0
      ? `<div class="py-10 text-center text-sm text-slate-500">
           Noch keine Trigger geplant. Aktiviere Push-Erinnerungen oder erstelle eine Zeitplan-Vorschau.
         </div>`
      : triggers
          .map((t) => {
            const st = statusLabel(t.status);
            return `
            <div class="py-3 border-b border-slate-100 last:border-b-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div class="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                  ${escapeHtml(formatIsoLocal(t.scheduled_at, config.timezone))}
                </div>
                <div class="text-xs text-slate-500 font-mono tabular-nums">
                  ${escapeHtml(formatIsoUtcShort(t.scheduled_at))}
                </div>
              </div>
              <div class="flex items-center gap-3 text-xs">
                <span class="font-semibold ${st.colorClass}">${escapeHtml(st.text)}</span>
                <span class="text-slate-400 tabular-nums">Versuche: ${t.attempt_count}</span>
              </div>
            </div>`;
          })
          .join('');

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section class="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div class="pb-4 border-b border-slate-100">
          <h1 class="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Zeitfenster & Jitter-Planung</h1>
          <p class="mt-1 text-sm text-slate-600">Zufällige Verteilung innerhalb gleich großer Slots mit optionalem Mindestabstand.</p>
        </div>

        ${
          !capabilities.isSupported && capabilities.reason
            ? `<div class="mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                <strong>Push-Hinweis:</strong> ${escapeHtml(capabilities.reason)}
              </div>`
            : capabilities.reason
              ? `<div class="mt-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                  ${escapeHtml(capabilities.reason)}
                </div>`
              : ''
        }

        <form id="schedule-form" class="mt-5 space-y-4">
          <div class="grid grid-cols-2 gap-4">
            <div>
              <label for="sched-start" class="block text-xs font-semibold text-slate-700 mb-1.5">Startzeit</label>
              <input
                id="sched-start"
                name="start_time"
                type="time"
                value="${startStr}"
                class="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label for="sched-end" class="block text-xs font-semibold text-slate-700 mb-1.5">Endzeit</label>
              <input
                id="sched-end"
                name="end_time"
                type="time"
                value="${endStr}"
                class="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <p class="text-xs text-slate-500 tabular-nums">Fensterdauer: ${escapeHtml(windowSummary)}</p>

          <div class="grid grid-cols-2 gap-4">
            <div>
              <label for="sched-count" class="block text-xs font-semibold text-slate-700 mb-1.5">Gewünschte Anzahl / Tag</label>
              <input
                id="sched-count"
                name="daily_count"
                type="number"
                min="1"
                max="48"
                value="${config.daily_count}"
                class="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label for="sched-gap" class="block text-xs font-semibold text-slate-700 mb-1.5">Mindestabstand (Min.)</label>
              <input
                id="sched-gap"
                name="min_gap_minutes"
                type="number"
                min="0"
                max="720"
                value="${config.min_gap_minutes}"
                class="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label for="sched-tz" class="block text-xs font-semibold text-slate-700 mb-1.5">IANA-Zeitzone</label>
            <select
              id="sched-tz"
              name="timezone"
              class="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
            >${tzOptions.join('')}</select>
          </div>

          <div class="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              ${busyAction === 'sync' ? 'disabled' : ''}
              class="flex-1 sm:flex-none min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
            >${
              busyAction === 'sync'
                ? 'Wird geplant…'
                : config.push_enabled
                  ? 'Speichern & neu planen'
                  : 'Push aktivieren & planen'
            }</button>

            <button
              type="button"
              data-action="preview-schedule"
              ${busyAction === 'preview' ? 'disabled' : ''}
              class="min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 rounded-xl hover:bg-slate-200 disabled:opacity-50 transition-colors cursor-pointer"
            >Vorschau berechnen</button>
          </div>
        </form>

        <div class="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span class="tabular-nums">Gewünscht: <strong>${config.daily_count}</strong> · Geplant: <strong>${
            config.planned_count ?? '—'
          }</strong></span>
          ${
            plannedDiffers
              ? '<span class="text-amber-700 font-medium">Durch Mindestabstand begrenzt</span>'
              : ''
          }
        </div>
      </section>

      <section class="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 class="text-lg font-bold text-slate-900">${
              isPreviewTriggers ? 'Berechnete Slot-Vorschau' : 'Geplante Trigger'
            }</h2>
            <p class="text-xs text-slate-500">Anzeige in ${escapeHtml(config.timezone)} und UTC.</p>
          </div>
          <div class="flex items-center gap-2">
            ${
              config.push_enabled
                ? `<button type="button" data-action="send-test-push" ${
                    busyAction === 'test-push' ? 'disabled' : ''
                  } class="min-h-[44px] px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 rounded-xl hover:bg-blue-100 disabled:opacity-50">Test-Push</button>
                   <button type="button" data-action="run-scheduler" ${
                     busyAction === 'scheduler' ? 'disabled' : ''
                   } class="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 disabled:opacity-50">Cron prüfen</button>`
                : ''
            }
          </div>
        </div>
        <div class="mt-2">${triggerRowsHtml}</div>
      </section>
    </div>
  `;
}

function renderDeviceView() {
  const { identity, config, capabilities, pwa, confirmDeleteDevice, showSecret } = state;

  const checks = [
    { label: 'Service Worker API', ok: capabilities.hasServiceWorker, text: capabilities.hasServiceWorker ? 'Verfügbar' : 'Nicht verfügbar' },
    { label: 'Push API / PushManager', ok: capabilities.hasPushApi, text: capabilities.hasPushApi ? 'Verfügbar' : 'Nicht verfügbar' },
    { label: 'Notification API', ok: capabilities.hasNotificationApi, text: capabilities.hasNotificationApi ? 'Verfügbar' : 'Nicht verfügbar' },
    {
      label: 'Benachrichtigungsrecht',
      ok: capabilities.permission === 'granted',
      text:
        capabilities.permission === 'granted'
          ? 'Erteilt'
          : capabilities.permission === 'denied'
            ? 'Blockiert'
            : capabilities.permission === 'default'
              ? 'Noch nicht angefragt'
              : 'Nicht unterstützt',
    },
    {
      label: 'Installationsmodus',
      ok: pwa.isInstalled || !capabilities.isIOS,
      text: pwa.isInstalled ? 'Standalone (Installiert)' : 'Browser-Tab',
    },
  ];

  const checkRows = checks
    .map(
      (c) => `
      <div class="py-3 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-4 text-sm">
        <span class="text-slate-700">${escapeHtml(c.label)}</span>
        <span class="font-medium ${c.ok ? 'text-emerald-700' : 'text-amber-700'}">${escapeHtml(c.text)}</span>
      </div>`
    )
    .join('');

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section class="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <h1 class="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Gerät & Systemprüfung</h1>
        <p class="mt-1 text-sm text-slate-600">Voraussetzungen gemäß PoC-Spezifikation für plattformübergreifendes Web-Push.</p>
        <div class="mt-4">${checkRows}</div>
      </section>

      <section class="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
        <div>
          <h2 class="text-lg font-bold text-slate-900">Geräte-Authentifizierung</h2>
          <p class="mt-1 text-xs text-slate-500">Kein Benutzerkonto oder Passwort. Zugriff erfolgt ausschließlich per lokal erzeugtem Bearer-Secret.</p>
          <dl class="mt-3 space-y-2 text-xs">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2 border-b border-slate-100">
              <dt class="text-slate-500">Geräte-ID</dt>
              <dd class="font-mono text-slate-800 break-all">${escapeHtml(identity?.device_id || '—')}</dd>
            </div>
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2 border-b border-slate-100">
              <dt class="text-slate-500">Geräte-Secret (nur lokal)</dt>
              <dd class="flex items-center gap-2 font-mono text-slate-800">
                <span class="break-all">${
                  showSecret
                    ? escapeHtml(identity?.device_secret || '—')
                    : '••••••••••••••••••••••••••••••••'
                }</span>
                <button type="button" data-action="toggle-secret" class="font-sans text-xs font-semibold text-blue-600 hover:underline min-h-[36px] px-2 shrink-0">${
                  showSecret ? 'Verbergen' : 'Anzeigen'
                }</button>
              </dd>
            </div>
          </dl>
        </div>

        <div class="pt-2 border-t border-slate-100">
          <h3 class="text-sm font-bold text-slate-900">Erinnerungen deaktivieren & löschen</h3>
          <p class="mt-1 text-xs text-slate-600 leading-relaxed">
            Entfernt Gerätedatensatz und zukünftige Trigger auf dem Server und meldet die lokale PushSubscription ab. Deine lokalen Formulareinträge bleiben erhalten.
          </p>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            ${
              confirmDeleteDevice
                ? `<button type="button" data-action="confirm-delete-device" class="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-rose-600 rounded-xl hover:bg-rose-700">Jetzt endgültig löschen</button>
                   <button type="button" data-action="cancel-delete-device" class="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl">Abbrechen</button>`
                : `<button type="button" data-action="ask-delete-device" ${
                    !config?.push_enabled ? 'disabled' : ''
                  } class="min-h-[44px] px-4 py-2 text-xs font-semibold text-rose-700 bg-rose-50 rounded-xl hover:bg-rose-100 disabled:opacity-40">Erinnerungen deaktivieren</button>`
            }
          </div>
        </div>
      </section>
    </div>
  `;
}

function renderIOSGuideModal() {
  if (!state.showIOSGuide) return '';
  return `
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="w-full max-w-sm rounded-2xl bg-white p-6 border border-slate-200 shadow-xl">
        <h3 class="text-lg font-bold text-slate-900">Auf iPhone / iPad installieren</h3>
        <p class="mt-2 text-sm text-slate-600 leading-relaxed">
          1. Tippe in der Safari-Symbolleiste auf <strong>Teilen</strong>.<br />
          2. Wähle <strong>Zum Home-Bildschirm</strong>.<br />
          3. Öffne ImpulsLog vom Home-Bildschirm, um Web-Push zu aktivieren.
        </p>
        <button
          type="button"
          data-action="close-ios-guide"
          class="mt-5 w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
        >Verstanden</button>
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app');
  if (!root || !state.config) return;

  const tabs = [
    { id: 'form', label: 'Formular' },
    { id: 'history', label: 'Verlauf' },
    { id: 'schedule', label: 'Zeitplan' },
    { id: 'device', label: 'Gerät' },
  ];

  const desktopNavHtml = tabs
    .map(
      (t) => `
      <button
        type="button"
        data-action="nav-tab"
        data-tab="${t.id}"
        class="min-h-[44px] px-1 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
          state.activeTab === t.id
            ? 'border-blue-600 text-slate-900'
            : 'border-transparent text-slate-600 hover:text-slate-900'
        }"
      >${t.label}</button>`
    )
    .join('');

  const mobileTabHtml = tabs
    .map(
      (t) => `
      <button
        type="button"
        data-action="nav-tab"
        data-tab="${t.id}"
        class="flex flex-col items-center justify-center min-h-[44px] py-1 transition-colors ${
          state.activeTab === t.id ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
        }"
      >
        ${navIconSvg(t.id)}
        <span class="text-[11px] font-medium tracking-tight mt-0.5">${t.label}</span>
      </button>`
    )
    .join('');

  let viewHtml;
  if (state.activeTab === 'form') viewHtml = renderFormView();
  else if (state.activeTab === 'history') viewHtml = renderHistoryView();
  else if (state.activeTab === 'schedule') viewHtml = renderScheduleView();
  else viewHtml = renderDeviceView();

  const bannerHtml = state.banner
    ? `<div class="mb-5 px-4 py-3 rounded-xl text-sm border ${
        state.banner.type === 'error'
          ? 'bg-rose-50 border-rose-200 text-rose-900'
          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
      }">${escapeHtml(state.banner.message)}</div>`
    : '';

  const offlineHtml = !state.pwa.isOnline
    ? `<div class="fixed bottom-20 md:bottom-5 left-4 z-50 px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold shadow-lg">
         Offline-Modus – lokale Formularspeicherung aktiv
       </div>`
    : '';

  root.innerHTML = `
    <div class="min-h-screen flex flex-col">
      <header class="sticky top-0 z-30 h-14 md:h-16 bg-white/90 backdrop-blur-md border-b border-slate-200">
        <div class="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <a href="/" data-action="go-form" class="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">ImpulsLog</a>
          <nav class="hidden md:flex items-center gap-6" aria-label="Hauptnavigation">
            ${desktopNavHtml}
          </nav>
          <div class="flex items-center shrink-0">
            ${renderInstallActionHtml()}
          </div>
        </div>
      </header>

      <main class="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
        ${bannerHtml}
        ${viewHtml}
      </main>

      <nav class="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe" aria-label="Mobile Navigation">
        <div class="grid grid-cols-4 h-16 items-center">
          ${mobileTabHtml}
        </div>
      </nav>

      ${offlineHtml}
      ${renderIOSGuideModal()}
    </div>
  `;
}

async function handleScheduleSubmit(formEl) {
  const formData = new FormData(formEl);
  const startMinute = timeStringToMinutes(formData.get('start_time'));
  const endMinute = timeStringToMinutes(formData.get('end_time'));
  const dailyCount = Math.min(48, Math.max(1, Number(formData.get('daily_count')) || 6));
  const minGapMinutes = Math.min(720, Math.max(0, Number(formData.get('min_gap_minutes')) || 0));
  const timezone = String(formData.get('timezone') || state.config.timezone);

  const nextConfig = {
    ...state.config,
    start_minute: startMinute,
    end_minute: endMinute,
    daily_count: dailyCount,
    min_gap_minutes: minGapMinutes,
    timezone,
  };

  state.busyAction = 'sync';
  render();

  try {
    const subscription = await ensurePushSubscription();
    state.capabilities = detectPushCapabilities();
    const res = await syncDeviceWithServer(state.identity, nextConfig, subscription);

    state.config = await saveScheduleConfig({
      ...nextConfig,
      push_enabled: true,
      planned_count: res.planned_count,
      last_synced_at: new Date().toISOString(),
    });
    state.triggers = Array.isArray(res.triggers) ? res.triggers : [];
    state.isPreviewTriggers = false;
    setBanner(
      'success',
      `Zeitplan gespeichert: ${res.planned_count} Erinnerung(en) im gewählten Fenster geplant.`
    );
  } catch (err) {
    state.capabilities = detectPushCapabilities();
    setBanner('error', err.message || 'Push-Konfiguration konnte nicht gespeichert werden.');
  } finally {
    state.busyAction = null;
    render();
  }
}

async function handleSchedulePreview() {
  const formEl = document.getElementById('schedule-form');
  if (!formEl) return;
  const formData = new FormData(formEl);
  const nextConfig = {
    ...state.config,
    start_minute: timeStringToMinutes(formData.get('start_time')),
    end_minute: timeStringToMinutes(formData.get('end_time')),
    daily_count: Math.min(48, Math.max(1, Number(formData.get('daily_count')) || 6)),
    min_gap_minutes: Math.min(720, Math.max(0, Number(formData.get('min_gap_minutes')) || 0)),
    timezone: String(formData.get('timezone') || state.config.timezone),
  };

  state.busyAction = 'preview';
  render();

  try {
    const data = await fetchSchedulePreview(nextConfig);
    state.config = await saveScheduleConfig({
      ...nextConfig,
      planned_count: data.planned_count,
    });
    state.triggers = Array.isArray(data.triggers) ? data.triggers : [];
    state.isPreviewTriggers = true;
    setBanner('success', `Vorschau berechnet: ${data.planned_count} Slot(s) verteilt.`);
  } catch (err) {
    setBanner('error', err.message || 'Vorschau fehlgeschlagen.');
  } finally {
    state.busyAction = null;
    render();
  }
}

function setupEventListeners() {
  const root = document.getElementById('app');
  if (!root) return;

  root.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');

    if (action === 'nav-tab') {
      state.activeTab = target.getAttribute('data-tab') || 'form';
      state.confirmDeleteHistory = false;
      state.confirmDeleteDevice = false;
      render();
      return;
    }

    if (action === 'go-form') {
      e.preventDefault();
      state.activeTab = 'form';
      render();
      return;
    }

    if (action === 'go-history') {
      state.activeTab = 'history';
      render();
      return;
    }

    if (action === 'go-schedule') {
      state.activeTab = 'schedule';
      render();
      return;
    }

    if (action === 'install-pwa') {
      await promptPwaInstall();
      return;
    }

    if (action === 'show-ios-guide') {
      state.showIOSGuide = true;
      render();
      return;
    }

    if (action === 'close-ios-guide') {
      state.showIOSGuide = false;
      render();
      return;
    }

    if (action === 'dismiss-push-note') {
      state.pushArrivalNote = null;
      render();
      return;
    }

    if (action === 'set-focus') {
      state.draft.focus_score = Number(target.getAttribute('data-value')) || 3;
      state.draft.has_user_input = true;
      await saveDraft(state.draft);
      render();
      return;
    }

    if (action === 'set-energy') {
      state.draft.energy_score = Number(target.getAttribute('data-value')) || 3;
      state.draft.has_user_input = true;
      await saveDraft(state.draft);
      render();
      return;
    }

    if (action === 'clear-draft') {
      state.draft = await clearDraft();
      state.pushArrivalNote = null;
      setBanner('success', 'Entwurf zurückgesetzt.');
      return;
    }

    if (action === 'delete-entry') {
      const id = target.getAttribute('data-id');
      if (id) {
        await deleteEntry(id);
        state.entries = await listEntries();
        render();
      }
      return;
    }

    if (action === 'export-json') {
      const blob = new Blob([JSON.stringify(state.entries, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `impulslog-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return;
    }

    if (action === 'ask-clear-history') {
      state.confirmDeleteHistory = true;
      render();
      return;
    }

    if (action === 'cancel-clear-history') {
      state.confirmDeleteHistory = false;
      render();
      return;
    }

    if (action === 'confirm-clear-history') {
      await clearAllEntries();
      state.entries = [];
      state.confirmDeleteHistory = false;
      setBanner('success', 'Alle lokalen Einträge gelöscht.');
      return;
    }

    if (action === 'preview-schedule') {
      await handleSchedulePreview();
      return;
    }

    if (action === 'send-test-push') {
      state.busyAction = 'test-push';
      render();
      try {
        await sendTestPush(state.identity);
        setBanner('success', 'Test-Push wurde an deinen Push-Dienst gesendet.');
      } catch (err) {
        setBanner('error', err.message || 'Test-Push fehlgeschlagen.');
      } finally {
        state.busyAction = null;
        render();
      }
      return;
    }

    if (action === 'run-scheduler') {
      state.busyAction = 'scheduler';
      render();
      try {
        const summary = await runSchedulerNow();
        const latest = await fetchDeviceTriggers(state.identity);
        if (latest && Array.isArray(latest.triggers)) {
          state.triggers = latest.triggers;
          state.isPreviewTriggers = false;
        }
        setBanner(
          'success',
          `Scheduler geprüft: ${summary.sent} gesendet, ${summary.skipped} übersprungen, ${summary.failed} fehlgeschlagen.`
        );
      } catch (err) {
        setBanner('error', err.message || 'Scheduler-Lauf fehlgeschlagen.');
      } finally {
        state.busyAction = null;
        render();
      }
      return;
    }

    if (action === 'toggle-secret') {
      state.showSecret = !state.showSecret;
      render();
      return;
    }

    if (action === 'ask-delete-device') {
      state.confirmDeleteDevice = true;
      render();
      return;
    }

    if (action === 'cancel-delete-device') {
      state.confirmDeleteDevice = false;
      render();
      return;
    }

    if (action === 'confirm-delete-device') {
      state.busyAction = 'delete-device';
      render();
      try {
        await deleteDeviceFromServer(state.identity);
        state.config = await saveScheduleConfig({
          ...state.config,
          push_enabled: false,
          planned_count: null,
          last_synced_at: null,
        });
        state.triggers = [];
        state.confirmDeleteDevice = false;
        state.capabilities = detectPushCapabilities();
        setBanner('success', 'Gerät und geplante Erinnerungen gelöscht.');
      } catch (err) {
        setBanner('error', err.message || 'Löschen fehlgeschlagen.');
      } finally {
        state.busyAction = null;
        render();
      }
    }
  });

  // Preserve input focus while auto-saving draft to IndexedDB
  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'input-activity') {
      state.draft.activity = el.value;
      state.draft.has_user_input = Boolean(el.value.trim() || state.draft.note.trim());
      void saveDraft(state.draft);
      const statusEl = document.getElementById('draft-status-text');
      if (statusEl) {
        statusEl.textContent = state.draft.has_user_input
          ? 'Entwurf aktiv · lokal gesichert'
          : 'Bereit für neuen Eintrag';
      }
    } else if (el.id === 'input-note') {
      state.draft.note = el.value;
      state.draft.has_user_input = Boolean(state.draft.activity.trim() || el.value.trim());
      void saveDraft(state.draft);
      const statusEl = document.getElementById('draft-status-text');
      if (statusEl) {
        statusEl.textContent = state.draft.has_user_input
          ? 'Entwurf aktiv · lokal gesichert'
          : 'Bereit für neuen Eintrag';
      }
    }
  });

  root.addEventListener('submit', async (e) => {
    const formEl = e.target;
    if (formEl.id === 'checkin-form') {
      e.preventDefault();
      const fromPush = Boolean(state.pushArrivalNote);
      await addEntry({
        focus_score: state.draft.focus_score,
        energy_score: state.draft.energy_score,
        activity: state.draft.activity,
        note: state.draft.note,
        triggered_by_push: fromPush,
      });
      state.draft = await clearDraft();
      state.entries = await listEntries();
      state.pushArrivalNote = null;
      setBanner('success', 'Eintrag lokal in IndexedDB gespeichert.');
      return;
    }

    if (formEl.id === 'schedule-form') {
      e.preventDefault();
      await handleScheduleSubmit(formEl);
    }
  });
}

async function bootstrap() {
  state.identity = await ensureDeviceIdentity();
  state.config = await getScheduleConfig();
  state.draft = await getDraft();
  state.entries = await listEntries();
  state.capabilities = detectPushCapabilities();

  initPwaLifecycle(handlePushOpenForm);
  subscribePwaState((pwaState) => {
    state.pwa = pwaState;
    state.capabilities = detectPushCapabilities();
    render();
  });

  // Check if opened directly from push notification (?from=push)
  const params = new URLSearchParams(window.location.search);
  if (params.get('from') === 'push') {
    handlePushOpenForm();
    window.history.replaceState({}, '', '/');
  }

  // Sync trigger list from server if push is enabled and subscription exists
  if (state.config.push_enabled) {
    try {
      const sub = await getActivePushSubscription();
      if (sub) {
        const remote = await fetchDeviceTriggers(state.identity);
        if (remote) {
          state.triggers = remote.triggers || [];
          state.config = await saveScheduleConfig({
            ...state.config,
            planned_count: remote.device?.planned_count ?? state.config.planned_count,
          });
        } else {
          // Re-register ephemeral backend state if server restarted
          const res = await syncDeviceWithServer(
            state.identity,
            state.config,
            sub.toJSON()
          );
          state.triggers = res.triggers || [];
        }
      }
    } catch {
      // Offline or server unavailable; local app remains operational
    }
  }

  setupEventListeners();
  render();
}

void bootstrap();
