/** @module {"owns":"note item schema, normalizeItemForSave, createNoteId", "related":["richText.js","sheet.js"]} */
import { stripRichText } from './richText.js';
import { normalizeTileSize } from './tileGeometry.js';
import { resolveNoteTemplate, sheetFirstCellText, sheetHasContent, sheetIsActive } from './sheet.js';
import { stepsToParentOrder, reconcileChecklistCompletion } from './checklistSteps.js';
import { DesktopManager } from './desktopManager.js';
import { createEmptyDocument, migrateDocument } from './canvasDocument.js';
import { noteCanvasHasContent } from './noteFieldOwnership.js';
import { plannerHasContent } from './planner.js';
import { normalizeCardSurface } from './themeSurfaces.js';

export function deriveNoteTitle({ title = '', content = '', steps = [], sheet = null, noteTemplate = '' } = {}) {
    const trimmedTitle = stripRichText(title).trim();
    if (trimmedTitle) return trimmedTitle;

    if (resolveNoteTemplate({ noteTemplate }) === 'sheet' && sheetHasContent(sheet)) {
        const first = sheetFirstCellText(sheet);
        if (first) return first.slice(0, 72);
    }

    const contentLine = stripRichText(content)
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
    if (contentLine) return contentLine.slice(0, 72);

    for (const step of steps || []) {
        const text = stripRichText(step?.text || '').trim();
        if (!text) continue;
        const label = text.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
        return (label || text).slice(0, 72);
    }

    return 'Untitled';
}

export function createNoteId() {
    return `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Create an empty canvas document for a note.
 * Uses infinite canvas mode so media and drawings can be placed freely.
 * @returns {object}
 */
export function createEmptyNoteCanvas() {
    return createEmptyDocument('infinite');
}

/**
 * Normalize a raw note canvas payload into a valid canvasDocument v2 document.
 * Returns a fresh empty note canvas if the input is missing or invalid.
 * @param {unknown} raw
 * @returns {object}
 */
export function normalizeNoteCanvas(raw) {
    if (!raw || typeof raw !== 'object') return createEmptyNoteCanvas();
    return migrateDocument(raw);
}

let stepIdSeq = 0;

export function createStepId() {
    stepIdSeq += 1;
    return `step_${Date.now()}_${stepIdSeq}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Ensure every checklist step has an id. Existing ids are preserved; missing
 * ids are generated. Step order, text and completion state are never modified.
 * This is a non-destructive repair (see api.js repairDatabase invariant).
 *
 * @param {Array} steps - checklist step objects
 * @returns {{ steps: Array, added: number }}
 */
export function ensureStepIds(steps) {
    if (!Array.isArray(steps)) return { steps: [], added: 0 };
    let added = 0;
    const next = steps.map((step) => {
        if (step && typeof step === 'object' && step.id) return step;
        added += 1;
        return { ...step, id: createStepId() };
    });
    return { steps: next, added };
}

/**
 * Ensure every checklist step has a valid `level` property. Existing levels
 * are preserved; missing or invalid levels default to 0. Step order, text,
 * completion state, and ids are never modified.
 * This is a non-destructive repair (see api.js repairDatabase invariant).
 *
 * @param {Array} steps - checklist step objects
 * @returns {{ steps: Array, added: number }}
 */
export function ensureStepLevels(steps) {
    if (!Array.isArray(steps)) return { steps: [], added: 0 };
    let added = 0;
    const next = steps.map((step) => {
        if (step && typeof step === 'object' && typeof step.level === 'number') return step;
        added += 1;
        return { ...step, level: 0 };
    });
    return { steps: next, added };
}

export function nowInSeconds() {
    return Math.floor(Date.now() / 1000);
}

export function getCreatedTimestamp(item) {
    if (item?.created_at !== undefined) return item.created_at;
    if (item?.updated_at !== undefined) return item.updated_at;
    if (item?.id && typeof item.id === 'string') {
        const idMatch = item.id.match(/_(\d+)_/);
        if (idMatch) {
            const idTimestamp = Number(idMatch[1]);
            if (!Number.isNaN(idTimestamp)) return Math.floor(idTimestamp / 1000);
        }
    }
    return nowInSeconds();
}

export function getUpdatedTimestamp(item) {
    return item?.updated_at !== undefined ? item.updated_at : getCreatedTimestamp(item);
}

export function createDefaultNote({ startDateTime, ...overrides } = {}) {
    const timestamp = nowInSeconds();
    return {
        id: createNoteId(),
        owner_id: 'admin',
        visibility: 'private',
        type: 'note',
        title: '',
        content: '',
        status: 'active',
        categories: [],
        backgroundColor: '',
        // Per-note background material override: '' = follow the app default,
        // 'none' = flat, otherwise a card material id (js/themeSurfaces.js).
        cardSurface: '',
        startDateTime: startDateTime || defaultStartDateTimeNow(),
        endDateTime: '',
        isRecurring: false,
        hideFromCalendar: false,
        hiddenFromBoard: false,
        attachments: [],
        canvas: null,
        planner: null,
        focus: null,
        steps: [],
        editorBodyLayout: 'both',
        tileSize: 'large',
        desktopId: DesktopManager.getActiveDesktop(),
        created_at: timestamp,
        updated_at: timestamp,
        ...overrides
    };
}

export function noteHasSavableContent({
    title = '',
    content = '',
    steps = [],
    sheet = null,
    noteTemplate = '',
    attachments = [],
    canvas = null,
    planner = null
} = {}) {
    if (stripRichText(title).trim()) return true;
    if (stripRichText(content).trim()) return true;
    if (sheetIsActive({ noteTemplate }) && sheetHasContent(sheet)) return true;
    if ((steps || []).some((step) => stripRichText(step?.text || '').trim())) return true;
    if (Array.isArray(attachments) && attachments.length > 0) return true;
    if (noteCanvasHasContent(canvas)) return true;
    if (plannerHasContent(planner)) return true;
    return false;
}

export function formatLocalDateTimeParts(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return {
        date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
        time: `${pad(date.getHours())}:${pad(date.getMinutes())}`
    };
}

export function defaultStartDateTimeNow() {
    const { date, time } = formatLocalDateTimeParts();
    return `${date}T${time}`;
}

export function formatLocalDate(date = new Date()) {
    return formatLocalDateTimeParts(date).date;
}

export function formatLocalTime(date = new Date()) {
    return formatLocalDateTimeParts(date).time;
}

export function parseStoredDateTime(value) {
    if (!value) return { date: '', time: '' };
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { date: value, time: '' };
    if (value.includes('T')) {
        const [date, timePart] = value.split('T');
        return { date: date || '', time: timePart ? timePart.slice(0, 5) : '' };
    }
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
        return formatLocalDateTimeParts(parsed);
    }
    return { date: '', time: '' };
}

export function combineDateTime(date, time) {
    if (!date) return '';
    return time ? `${date}T${time}` : date;
}

export function normalizeItemForSave(item, { preserveEmptySteps = false } = {}) {
    if (!item) return item;

    const content = String(item.content || '');
    const allSteps = item.steps || [];
    // Canonical position projection: every save refreshes explicit parentId/order
    // metadata so it can never drift from the real step state. level stays the
    // authored indent and is never recalculated.
    const steps = stepsToParentOrder(preserveEmptySteps
        ? [...allSteps]
        : allSteps.filter((step) => stripRichText(step?.text || '').trim()));
    // Canonical completion: a parent's stored flag is derived (done iff its
    // whole subtree is done), so legacy/imported data with a checked parent
    // over open children — or vice versa — heals on the next save.
    reconcileChecklistCompletion(steps);
    const hasTitle = stripRichText(item.title || '').trim();
    const startDateTime = String(item.startDateTime || '').trim()
        ? item.startDateTime
        : defaultStartDateTimeNow();

    // Only derive a title when there is genuinely savable content. Never let
    // deriveNoteTitle overwrite an existing title with 'Untitled' when the
    // note has no content — this protects old imported notes whose empty
    // checklist steps were stripped by a non-preserving save path.
    const hasSavable = hasTitle
        || stripRichText(content).trim()
        || steps.some((step) => stripRichText(step?.text || '').trim())
        || (sheetIsActive({ noteTemplate: item.noteTemplate }) && sheetHasContent(item.sheet));
    const title = hasTitle
        ? item.title
        : (hasSavable
            ? deriveNoteTitle({
                content,
                steps,
                sheet: item.sheet,
                noteTemplate: item.noteTemplate
            })
            : item.title || '');

    return {
        ...item,
        steps,
        type: steps.length > 0 ? 'checklist' : 'note',
        title,
        startDateTime,
        // Always emit the canonical override ('' when inheriting) so clearing
        // a pick survives the spread/Object.assign merges in api.saveItem and
        // the app mutation listener, which never remove an absent key.
        cardSurface: normalizeCardSurface(item.cardSurface),
        tileSize: normalizeTileSize(item.tileSize)
    };
}
