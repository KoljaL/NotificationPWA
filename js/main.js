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
  waitForDraftWrites,
  saveScheduleConfig,
} from './db.js';
import {
  deleteDeviceFromServer,
  detectPushCapabilities,
  ensurePushSubscription,
  fetchDeviceTriggers,
  fetchSchedulePreview,
  getActivePushSubscription,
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
  console[type === 'error' ? 'error' : 'info'](message);
  state.banner = { type, message };
  if (bannerTimer) clearTimeout(bannerTimer);
  render();
  bannerTimer = setTimeout(() => {
    state.banner = null;
    render();
  }, 5000);
}

async function handlePushOpenForm() {
  console.info('Push-Aufruf: Entwurf zurücksetzen und Formular öffnen');
  try {
    state.draft = await clearDraft();
    state.pushArrivalNote =
      'Über Push-Erinnerung geöffnet – ein neuer leerer Eintrag wurde gestartet. Ein ungespeicherter Entwurf wurde verworfen.';
    state.activeTab = 'form';
    render();
    return true;
  } catch (error) {
    console.error('Entwurf konnte beim Push-Aufruf nicht zurückgesetzt werden:', error);
    setBanner('error', 'Der Entwurf konnte nicht zurückgesetzt werden. Bitte versuche es erneut.');
    return false;
  }
}

function navIconSvg(tab) {
  switch (tab) {
    case 'form':
      return '<svg class="icon-width icon-height" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>';
    case 'history':
      return '<svg class="icon-width icon-height" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';
    case 'schedule':
      return '<svg class="icon-width icon-height" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>';
    case 'device':
      return '<svg class="icon-width icon-height" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg>';
    default:
      return '';
  }
}

function renderInstallActionHtml() {
  if (state.pwa.isInstalled) {
    return '<button type="button" data-action="go-form" class="space-x-four space-y-two control-height type-small type-semibold text-inverse surface-dark radius-small action-hover-dark action-transition text-nowrap no-shrink">Neuer Eintrag</button>';
  }
  if (state.pwa.isInstallable) {
    return '<button type="button" data-action="install-pwa" class="space-x-four space-y-two control-height type-small type-semibold text-inverse surface-accent radius-small action-hover-accent action-transition text-nowrap no-shrink">App installieren</button>';
  }
  if (state.pwa.isIOS) {
    return '<button type="button" data-action="show-ios-guide" class="space-x-four space-y-two control-height type-small type-semibold text-strong surface-muted border-default border-light radius-small action-hover-muted action-transition text-nowrap no-shrink">Auf iOS installieren</button>';
  }
  return '<button type="button" data-action="go-schedule" class="space-x-four space-y-two control-height type-small type-semibold text-inverse surface-dark radius-small action-hover-dark action-transition text-nowrap no-shrink">Erinnerungen</button>';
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
        class="layout-grow control-height radius-small type-body type-semibold type-tabular action-transition ${
          draft.focus_score === n
            ? 'surface-accent text-inverse shadow-small'
            : 'surface-muted text-main action-hover-muted'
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
        class="layout-grow control-height radius-small type-body type-semibold type-tabular action-transition ${
          draft.energy_score === n
            ? 'surface-dark text-inverse shadow-small'
            : 'surface-muted text-main action-hover-muted'
        }"
      >${n}</button>`
    )
    .join('');

  const recentHtml =
    entries.length === 0
      ? '<p class="type-body text-muted space-y-four">Noch keine Einträge lokal in IndexedDB gespeichert.</p>'
      : entries
          .slice(0, 3)
          .map(
            (e) => `
          <div class="space-y-three border-bottom border-muted last-no-border">
            <div class="layout-flex align-center justify-between layout-gap-two type-small text-muted type-tabular">
              <span>${escapeHtml(formatIsoLocal(e.created_at, state.config?.timezone))}</span>
              <span>Fokus ${e.focus_score}/5 · Energie ${e.energy_score}/5</span>
            </div>
            <p class="space-top-one type-body type-medium text-heading text-truncate">${escapeHtml(
              e.activity || 'Ohne Tätigkeitsangabe'
            )}</p>
            ${
              e.note
                ? `<p class="space-top-half type-small text-secondary text-clamp-two">${escapeHtml(e.note)}</p>`
                : ''
            }
          </div>`
          )
          .join('');

  return `
    <div class="layout-grid layout-columns-one lg-layout-columns layout-gap-six align-start">
      <section class="lg-layout-span-seven surface-white border-default border-light radius-large space-pad-five sm-space-pad-six">
        <div class="layout-flex layout-wrap align-baseline justify-between layout-gap-two space-padding-bottom-four border-bottom border-muted">
          <div>
            <h1 class="type-title sm-type-title type-bold type-tight text-heading">Lokaler Check-in</h1>
            <p class="space-top-one type-body text-secondary">Alle Eingaben bleiben ausschließlich in IndexedDB auf diesem Gerät.</p>
          </div>
          <span id="draft-status-text" class="type-small text-muted type-tabular">
            ${draft.has_user_input ? 'Entwurf aktiv · lokal gesichert' : 'Bereit für neuen Eintrag'}
          </span>
        </div>

        ${
          pushArrivalNote
            ? `<div class="space-top-four space-pad-three radius-medium surface-accent-subtle border-default border-accent-light type-small text-accent-dark layout-flex align-center justify-between layout-gap-three">
                <span>${escapeHtml(pushArrivalNote)}</span>
                <button type="button" data-action="dismiss-push-note" class="small-control-height space-x-two type-small type-medium text-accent-strong action-hover-underline no-shrink">Schließen</button>
              </div>`
            : ''
        }

        <form id="checkin-form" class="space-top-five stack-gap-five">
          <div>
            <label class="display-block type-body type-semibold text-strong space-bottom-two">Fokus-Level (1 = gering, 5 = hoch)</label>
            <div class="layout-flex align-center layout-gap-two">${focusButtons}</div>
          </div>

          <div>
            <label class="display-block type-body type-semibold text-strong space-bottom-two">Energie-Level (1 = erschöpft, 5 = wach)</label>
            <div class="layout-flex align-center layout-gap-two">${energyButtons}</div>
          </div>

          <div>
            <label for="input-activity" class="display-block type-body type-semibold text-strong space-bottom-one-half">Aktuelle Tätigkeit oder Kontext</label>
            <input
              id="input-activity"
              name="activity"
              type="text"
              value="${escapeHtml(draft.activity)}"
              placeholder="z. B. Tiefe Projektarbeit, Pause, Gespräch"
              class="widtheight-full control-height space-x-three-half space-y-two-half type-body text-heading surface-subtle border-default border-light radius-medium action-focus-none action-focus-ring focus:ring-blue-600 action-focus-white"
            />
          </div>

          <div>
            <label for="input-note" class="display-block type-body type-semibold text-strong space-bottom-one-half">Kurze Notiz</label>
            <textarea
              id="input-note"
              name="note"
              rows="4"
              placeholder="Was beschäftigt dich gerade oder was möchtest du festhalten?"
              class="widtheight-full space-x-three-half space-y-two-half type-body text-heading surface-subtle border-default border-light radius-medium action-focus-none action-focus-ring focus:ring-blue-600 action-focus-white resize-vertical"
            >${escapeHtml(draft.note)}</textarea>
          </div>

          <div class="layout-flex layout-wrap align-center layout-gap-three space-padding-top-two">
            <button
              type="submit"
              class="layout-grow sm-layout-fixed control-height space-x-six space-y-two-half type-body type-semibold text-inverse surface-accent radius-medium action-hover-accent action-transition cursor-action"
            >Eintrag lokal speichern</button>
            <button
              type="button"
              data-action="clear-draft"
              class="control-height space-x-four space-y-two-half type-body type-medium text-main surface-muted radius-medium action-hover-muted action-transition cursor-action"
            >Entwurf zurücksetzen</button>
          </div>
        </form>
      </section>

      <aside class="lg-layout-span-five stack-gap-six">
        <div class="surface-white border-default border-light radius-large space-pad-five sm-space-pad-six">
          <h2 class="type-standard type-bold text-heading">Datenschutz & Entwurf</h2>
          <p class="space-top-one-half type-body text-secondary type-relaxed">
            Das Backend kennt weder deine Eingaben noch deinen Bearbeitungsstand. Ein Klick auf eine Push-Meldung startet einen neuen Eintrag und verwirft den ungespeicherten Entwurf.
          </p>
          <div class="space-top-four space-padding-top-four border-top border-muted layout-grid layout-columns-two layout-gap-four type-body">
            <div>
              <div class="type-small text-muted">Lokale Einträge</div>
              <div class="space-top-half type-large type-bold text-heading type-tabular">${entries.length}</div>
            </div>
            <div>
              <div class="type-small text-muted">Push-Erinnerungen</div>
              <div class="space-top-half type-large type-bold text-heading type-tabular">${
                state.config?.push_enabled
                  ? `${state.config.planned_count ?? state.config.daily_count}/Tag`
                  : 'Inaktiv'
              }</div>
            </div>
          </div>
        </div>

        <div class="surface-white border-default border-light radius-large space-pad-five sm-space-pad-six">
          <div class="layout-flex align-center justify-between space-padding-bottom-three border-bottom border-muted">
            <h2 class="type-standard type-bold text-heading">Letzte Einträge</h2>
            <button type="button" data-action="go-history" class="type-small type-semibold text-accent action-hover-underline compact-control-height space-x-two">Alle ansehen</button>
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
      ? `<div class="space-y-twelve text-centered">
           <p class="type-body type-medium text-main">Noch keine lokalen Einträge vorhanden.</p>
           <p class="space-top-one type-small text-muted">Speichere deinen ersten Check-in im Tab „Formular“.</p>
         </div>`
      : entries
          .map(
            (e) => `
          <article class="space-y-four border-bottom border-muted last-no-border layout-flex layout-column sm-layout-row sm-align-start justify-between layout-gap-three">
            <div class="min-width-zero layout-grow">
              <div class="layout-flex layout-wrap align-center layout-gap-x layout-gap-y type-small text-muted type-tabular">
                <span class="type-mono text-main">${escapeHtml(
                  formatIsoLocal(e.created_at, config?.timezone)
                )}</span>
                <span aria-hidden="true">·</span>
                <span>Fokus ${e.focus_score}/5</span>
                <span aria-hidden="true">·</span>
                <span>Energie ${e.energy_score}/5</span>
                ${
                  e.triggered_by_push
                    ? '<span aria-hidden="true">·</span><span class="text-accent-strong type-medium">Push-Impuls</span>'
                    : ''
                }
              </div>
              <h3 class="space-top-one type-body type-semibold text-heading">${escapeHtml(
                e.activity || 'Ohne Tätigkeitsangabe'
              )}</h3>
              ${
                e.note
                  ? `<p class="space-top-one type-body text-secondary text-preserve">${escapeHtml(e.note)}</p>`
                  : ''
              }
            </div>
            <button
              type="button"
              data-action="delete-entry"
              data-id="${escapeHtml(e.id)}"
              class="align-self-start control-height space-x-three type-small type-medium text-danger action-hover-danger-subtle radius-small action-transition no-shrink"
            >Löschen</button>
          </article>`
          )
          .join('');

  return `
    <section class="surface-white border-default border-light radius-large space-pad-five sm-space-pad-six">
      <div class="layout-flex layout-column sm-layout-row sm-align-center justify-between layout-gap-four space-padding-bottom-four border-bottom border-muted">
        <div>
          <h1 class="type-title sm-type-title type-bold type-tight text-heading">Lokaler Verlauf</h1>
          <p class="space-top-one type-body text-secondary type-tabular">${entries.length} Einträge lokal in IndexedDB gespeichert.</p>
        </div>
        <div class="layout-flex layout-wrap align-center layout-gap-two">
          <button
            type="button"
            data-action="export-json"
            ${entries.length === 0 ? 'disabled' : ''}
            class="control-height space-x-four space-y-two type-small type-semibold text-strong surface-muted radius-medium action-hover-muted action-disabled-40 action-transition"
          >JSON exportieren</button>
          ${
            confirmDeleteHistory
              ? `<button type="button" data-action="confirm-clear-history" class="control-height space-x-four space-y-two type-small type-semibold text-inverse surface-danger radius-medium action-hover-danger action-transition">Wirklich alle löschen</button>
                 <button type="button" data-action="cancel-clear-history" class="control-height space-x-three space-y-two type-small type-medium text-secondary action-hover-subtle radius-medium">Abbrechen</button>`
              : `<button
                  type="button"
                  data-action="ask-clear-history"
                  ${entries.length === 0 ? 'disabled' : ''}
                  class="control-height space-x-four space-y-two type-small type-medium text-danger surface-danger-subtle radius-medium action-hover-danger-light action-disabled-40 action-transition"
                >Alle löschen</button>`
          }
        </div>
      </div>
      <div class="space-top-two">${listHtml}</div>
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
      ? `<div class="space-y-ten text-centered type-body text-muted">
           Noch keine Trigger geplant. Aktiviere Push-Erinnerungen oder erstelle eine Zeitplan-Vorschau.
         </div>`
      : triggers
          .map((t) => {
            const st = statusLabel(t.status);
            return `
            <div class="space-y-three border-bottom border-muted last-no-border layout-flex layout-column sm-layout-row sm-align-center justify-between layout-gap-two">
              <div>
                <div class="type-body type-semibold text-heading type-mono type-tabular">
                  ${escapeHtml(formatIsoLocal(t.scheduled_at, config.timezone))}
                </div>
                <div class="type-small text-muted type-mono type-tabular">
                  ${escapeHtml(formatIsoUtcShort(t.scheduled_at))}
                </div>
              </div>
              <div class="layout-flex align-center layout-gap-three type-small">
                <span class="type-semibold ${st.colorClass}">${escapeHtml(st.text)}</span>
                <span class="text-muted-light type-tabular">Versuche: ${t.attempt_count}</span>
              </div>
            </div>`;
          })
          .join('');

  return `
    <div class="layout-grid layout-columns-one lg-layout-columns layout-gap-six align-start">
      <section class="lg-layout-span-six surface-white border-default border-light radius-large space-pad-five sm-space-pad-six">
        <div class="space-padding-bottom-four border-bottom border-muted">
          <h1 class="type-title sm-type-title type-bold type-tight text-heading">Zeitfenster & Jitter-Planung</h1>
          <p class="space-top-one type-body text-secondary">Zufällige Verteilung innerhalb gleich großer Slots mit optionalem Mindestabstand.</p>
        </div>

        ${
          !capabilities.isSupported && capabilities.reason
            ? `<div class="space-top-four space-pad-three-half radius-medium surface-warning-subtle border-default border-warning-light type-small text-warning-dark type-relaxed">
                <strong>Push-Hinweis:</strong> ${escapeHtml(capabilities.reason)}
              </div>`
            : capabilities.reason
              ? `<div class="space-top-four space-pad-three-half radius-medium surface-subtle border-default border-light type-small text-main type-relaxed">
                  ${escapeHtml(capabilities.reason)}
                </div>`
              : ''
        }

        <form id="schedule-form" class="space-top-five stack-gap-four">
          <div class="layout-grid layout-columns-two layout-gap-four">
            <div>
              <label for="sched-start" class="display-block type-small type-semibold text-main space-bottom-one-half">Startzeit</label>
              <input
                id="sched-start"
                name="start_time"
                type="time"
                value="${startStr}"
                class="widtheight-full control-height space-x-three space-y-two type-body type-mono type-tabular surface-subtle border-default border-light radius-medium action-focus-none action-focus-ring focus:ring-blue-600"
              />
            </div>
            <div>
              <label for="sched-end" class="display-block type-small type-semibold text-main space-bottom-one-half">Endzeit</label>
              <input
                id="sched-end"
                name="end_time"
                type="time"
                value="${endStr}"
                class="widtheight-full control-height space-x-three space-y-two type-body type-mono type-tabular surface-subtle border-default border-light radius-medium action-focus-none action-focus-ring focus:ring-blue-600"
              />
            </div>
          </div>

          <p class="type-small text-muted type-tabular">Fensterdauer: ${escapeHtml(windowSummary)}</p>

          <div class="layout-grid layout-columns-two layout-gap-four">
            <div>
              <label for="sched-count" class="display-block type-small type-semibold text-main space-bottom-one-half">Gewünschte Anzahl / Tag</label>
              <input
                id="sched-count"
                name="daily_count"
                type="number"
                min="1"
                max="48"
                value="${config.daily_count}"
                class="widtheight-full control-height space-x-three space-y-two type-body type-mono type-tabular surface-subtle border-default border-light radius-medium action-focus-none action-focus-ring focus:ring-blue-600"
              />
            </div>
            <div>
              <label for="sched-gap" class="display-block type-small type-semibold text-main space-bottom-one-half">Mindestabstand (Min.)</label>
              <input
                id="sched-gap"
                name="min_gap_minutes"
                type="number"
                min="0"
                max="720"
                value="${config.min_gap_minutes}"
                class="widtheight-full control-height space-x-three space-y-two type-body type-mono type-tabular surface-subtle border-default border-light radius-medium action-focus-none action-focus-ring focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label for="sched-tz" class="display-block type-small type-semibold text-main space-bottom-one-half">IANA-Zeitzone</label>
            <select
              id="sched-tz"
              name="timezone"
              class="widtheight-full control-height space-x-three space-y-two type-body surface-subtle border-default border-light radius-medium action-focus-none action-focus-ring focus:ring-blue-600"
            >${tzOptions.join('')}</select>
          </div>

          <div class="space-padding-top-two layout-flex layout-wrap align-center layout-gap-three">
            <button
              type="submit"
              ${busyAction === 'sync' ? 'disabled' : ''}
              class="layout-grow sm-layout-fixed control-height space-x-five space-y-two-half type-body type-semibold text-inverse surface-accent radius-medium action-hover-accent action-disabled-50 action-transition cursor-action"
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
              class="control-height space-x-four space-y-two-half type-body type-medium text-strong surface-muted radius-medium action-hover-muted action-disabled-50 action-transition cursor-action"
            >Vorschau berechnen</button>
          </div>
        </form>

        <div class="space-top-five space-padding-top-four border-top border-muted layout-flex layout-wrap align-center justify-between layout-gap-two type-small text-secondary">
          <span class="type-tabular">Gewünscht: <strong>${config.daily_count}</strong> · Geplant: <strong>${
            config.planned_count ?? '—'
          }</strong></span>
          ${
            plannedDiffers
              ? '<span class="text-warning type-medium">Durch Mindestabstand begrenzt</span>'
              : ''
          }
        </div>
      </section>

      <section class="lg-layout-span-six surface-white border-default border-light radius-large space-pad-five sm-space-pad-six">
        <div class="layout-flex layout-wrap align-center justify-between layout-gap-three space-padding-bottom-four border-bottom border-muted">
          <div>
            <h2 class="type-large type-bold text-heading">${
              isPreviewTriggers ? 'Berechnete Slot-Vorschau' : 'Geplante Trigger'
            }</h2>
            <p class="type-small text-muted">Anzeige in ${escapeHtml(config.timezone)} und UTC.</p>
          </div>
          <div class="layout-flex align-center layout-gap-two">
            ${
              config.push_enabled
                ? `<button type="button" data-action="send-test-push" ${
                    busyAction === 'test-push' ? 'disabled' : ''
                  } class="control-height space-x-three-half space-y-two type-small type-semibold text-accent-strong surface-accent-subtle radius-medium action-hover-accent-subtle action-disabled-50">Test-Push</button>`
                : ''
            }
          </div>
        </div>
        <div class="space-top-two">${triggerRowsHtml}</div>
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
      <div class="space-y-three border-bottom border-muted last-no-border layout-flex align-center justify-between layout-gap-four type-body">
        <span class="text-main">${escapeHtml(c.label)}</span>
        <span class="type-medium ${c.ok ? 'text-success' : 'text-warning'}">${escapeHtml(c.text)}</span>
      </div>`
    )
    .join('');

  return `
    <div class="layout-grid layout-columns-one lg-layout-columns layout-gap-six align-start">
      <section class="lg-layout-span-six surface-white border-default border-light radius-large space-pad-five sm-space-pad-six">
        <h1 class="type-title sm-type-title type-bold type-tight text-heading">Gerät & Systemprüfung</h1>
        <p class="space-top-one type-body text-secondary">Voraussetzungen gemäß PoC-Spezifikation für plattformübergreifendes Web-Push.</p>
        <div class="space-top-four">${checkRows}</div>
      </section>

      <section class="lg-layout-span-six surface-white border-default border-light radius-large space-pad-five sm-space-pad-six stack-gap-five">
        <div>
          <h2 class="type-large type-bold text-heading">Geräte-Authentifizierung</h2>
          <p class="space-top-one type-small text-muted">Kein Benutzerkonto oder Passwort. Zugriff erfolgt ausschließlich per lokal erzeugtem Bearer-Secret.</p>
          <dl class="space-top-three stack-gap-two type-small">
            <div class="layout-flex layout-column sm-layout-row sm-align-center justify-between layout-gap-one space-y-two border-bottom border-muted">
              <dt class="text-muted">Geräte-ID</dt>
              <dd class="type-mono text-strong text-break-all">${escapeHtml(identity?.device_id || '—')}</dd>
            </div>
            <div class="layout-flex layout-column sm-layout-row sm-align-center justify-between layout-gap-one space-y-two border-bottom border-muted">
              <dt class="text-muted">Geräte-Secret (nur lokal)</dt>
              <dd class="layout-flex align-center layout-gap-two type-mono text-strong">
                <span class="text-break-all">${
                  showSecret
                    ? escapeHtml(identity?.device_secret || '—')
                    : '••••••••••••••••••••••••••••••••'
                }</span>
                <button type="button" data-action="toggle-secret" class="type-sans type-small type-semibold text-accent action-hover-underline compact-control-height space-x-two no-shrink">${
                  showSecret ? 'Verbergen' : 'Anzeigen'
                }</button>
              </dd>
            </div>
          </dl>
        </div>

        <div class="space-padding-top-two border-top border-muted">
          <h3 class="type-body type-bold text-heading">Erinnerungen deaktivieren & löschen</h3>
          <p class="space-top-one type-small text-secondary type-relaxed">
            Entfernt Gerätedatensatz und zukünftige Trigger auf dem Server und meldet die lokale PushSubscription ab. Deine lokalen Formulareinträge bleiben erhalten.
          </p>
          <div class="space-top-three layout-flex layout-wrap align-center layout-gap-two">
            ${
              confirmDeleteDevice
                ? `<button type="button" data-action="confirm-delete-device" class="control-height space-x-four space-y-two type-small type-semibold text-inverse surface-danger radius-medium action-hover-danger">Jetzt endgültig löschen</button>
                   <button type="button" data-action="cancel-delete-device" class="control-height space-x-three space-y-two type-small type-medium text-secondary action-hover-subtle radius-medium">Abbrechen</button>`
                : `<button type="button" data-action="ask-delete-device" ${
                    !config?.push_enabled ? 'disabled' : ''
                  } class="control-height space-x-four space-y-two type-small type-semibold text-danger surface-danger-subtle radius-medium action-hover-danger-light action-disabled-40">Erinnerungen deaktivieren</button>`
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
    <div class="position-fixed position-inset layer-modal layout-flex align-center justify-center surface-dark/50 backdrop-small space-pad-four">
      <div class="widtheight-full layout-small radius-large surface-white space-pad-six border-default border-light shadow-extra">
        <h3 class="type-large type-bold text-heading">Auf iPhone / iPad installieren</h3>
        <p class="space-top-two type-body text-secondary type-relaxed">
          1. Tippe in der Safari-Symbolleiste auf <strong>Teilen</strong>.<br />
          2. Wähle <strong>Zum Home-Bildschirm</strong>.<br />
          3. Öffne NotificationPWA vom Home-Bildschirm, um Web-Push zu aktivieren.
        </p>
        <button
          type="button"
          data-action="close-ios-guide"
          class="space-top-five widtheight-full control-height radius-medium surface-dark text-inverse type-body type-semibold action-hover-dark action-transition"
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
        class="control-height space-x-one type-body type-medium text-nowrap no-shrink border-bottom-strong action-transition cursor-action ${
          state.activeTab === t.id
            ? 'border-default-accent text-heading'
            : 'border-topransparent text-secondary action-hover-heading'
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
        class="layout-flex layout-column align-center justify-center control-height space-y-one action-transition ${
          state.activeTab === t.id ? 'text-accent' : 'text-muted action-hover-strong'
        }"
      >
        ${navIconSvg(t.id)}
        <span class="type-caption type-medium type-tight space-top-half">${t.label}</span>
      </button>`
    )
    .join('');

  let viewHtml;
  if (state.activeTab === 'form') viewHtml = renderFormView();
  else if (state.activeTab === 'history') viewHtml = renderHistoryView();
  else if (state.activeTab === 'schedule') viewHtml = renderScheduleView();
  else viewHtml = renderDeviceView();

  const bannerHtml = state.banner
    ? `<div class="space-bottom-five space-x-four space-y-three radius-medium type-body border-default ${
        state.banner.type === 'error'
          ? 'surface-danger-subtle border-danger-light text-danger-dark'
          : 'surface-success-subtle border-success-light text-success-dark'
      }">${escapeHtml(state.banner.message)}</div>`
    : '';

  const offlineHtml = !state.pwa.isOnline
    ? `<div class="position-fixed position-bottom-large md-position-bottom position-left-four layer-modal space-x-three-half space-y-two radius-medium surface-warning text-inverse type-small type-semibold shadow-large">
         Offline-Modus – lokale Formularspeicherung aktiv
       </div>`
    : '';

  root.innerHTML = `
    <div class="page-min-height layout-flex layout-column">
      <header class="position-sticky position-top-zero layer-header header-height md-nav-height surface-header backdrop-medium border-bottom border-light">
        <div class="layout-wide layout-centered height-full space-x-four sm-space-x-six layout-flex align-center justify-between layout-gap-eight">
          <a href="./" data-action="go-form" class="type-large type-bold type-tight text-heading text-nowrap no-shrink">NotificationPWA</a>
          <nav class="hidden md-layout-flex align-center layout-gap-six" aria-label="Hauptnavigation">
            ${desktopNavHtml}
          </nav>
          <div class="layout-flex align-center no-shrink">
            ${renderInstallActionHtml()}
          </div>
        </div>
      </header>

      <main class="layout-grow layout-wide widtheight-full layout-centered space-x-four sm-space-x-six space-padding-top-six space-padding-bottom-large md-space-bottom">
        ${bannerHtml}
        ${viewHtml}
      </main>

      <nav class="md-hidden position-fixed position-bottom-zero position-left-zero position-right-zero layer-navigation surface-navigation backdrop-medium border-top border-light safe-area-bottom" aria-label="Mobile Navigation">
        <div class="layout-grid layout-columns-four nav-height align-center">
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
    console.debug('Benutzeraktion:', action, target.getAttribute('data-tab') || '');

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
        console.info('Lokaler Check-in gelöscht');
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
      a.download = `notificationpwa-export-${new Date().toISOString().slice(0, 10)}.json`;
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
      void saveDraft(state.draft).catch((error) => {
        console.error('Entwurf konnte nicht gespeichert werden:', error);
        setBanner('error', 'Der Entwurf konnte nicht lokal gespeichert werden.');
      });
      const statusEl = document.getElementById('draft-status-text');
      if (statusEl) {
        statusEl.textContent = state.draft.has_user_input
          ? 'Entwurf aktiv · lokal gesichert'
          : 'Bereit für neuen Eintrag';
      }
    } else if (el.id === 'input-note') {
      state.draft.note = el.value;
      state.draft.has_user_input = Boolean(state.draft.activity.trim() || el.value.trim());
      void saveDraft(state.draft).catch((error) => {
        console.error('Entwurf konnte nicht gespeichert werden:', error);
        setBanner('error', 'Der Entwurf konnte nicht lokal gespeichert werden.');
      });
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
  console.info('Lokale Gerätedaten, Konfiguration und Einträge laden');
  state.identity = await ensureDeviceIdentity();
  state.config = await getScheduleConfig();
  state.draft = await getDraft();
  state.entries = await listEntries();
  state.capabilities = detectPushCapabilities();
  console.info('Lokale Daten geladen', { entries: state.entries.length, push_enabled: state.config.push_enabled });
  console.info('Push-Fähigkeiten:', state.capabilities);

  initPwaLifecycle(handlePushOpenForm, waitForDraftWrites);
  subscribePwaState((pwaState) => {
    state.pwa = pwaState;
    state.capabilities = detectPushCapabilities();
    render();
  });

  // Check if opened directly from push notification (?from=push)
  const params = new URLSearchParams(window.location.search);
  if (params.get('from') === 'push') {
    if (await handlePushOpenForm()) {
      window.history.replaceState({}, '', new URL('../', import.meta.url));
    }
  }

  // Sync trigger list from server if push is enabled and subscription exists
  if (state.config.push_enabled) {
    try {
      const sub = await getActivePushSubscription();
      if (sub) {
        console.info('Push-Synchronisierung beim Start');
        const remote = await fetchDeviceTriggers(state.identity);
        if (remote) {
          state.triggers = remote.triggers || [];
          state.config = await saveScheduleConfig({
            ...state.config,
            planned_count: remote.device?.planned_count ?? state.config.planned_count,
          });
        } else {
          console.info('Gerät auf dem Server nicht gefunden: erneute Registrierung');
          // Re-register ephemeral backend state if server restarted
          const res = await syncDeviceWithServer(
            state.identity,
            state.config,
            sub.toJSON()
          );
          state.triggers = res.triggers || [];
        }
      } else {
        console.warn('Push lokal aktiviert, aber kein Browser-Abonnement vorhanden');
      }
    } catch (error) {
      console.warn('Push-Synchronisierung beim Start fehlgeschlagen; lokale App bleibt verfügbar:', error);
    }
  }

  setupEventListeners();
  render();
  console.info('App bereit');
}

void bootstrap();
