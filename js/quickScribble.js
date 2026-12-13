/** @module {"owns":"site-wide freeze scribble overlay — draw / ink-visible / off, armed crop rect for copy", "related":["scribbleInk.js","noteAttachmentsUi.js","canvasBrushes.js","app.js","viewportCapture.js"]} */
import { drawBrushStroke } from './canvasBrushes.js';
import { ColorPicker, PALETTE_UNIFIED } from './colorPicker.js';
import { copyImageBlobToClipboard } from './clipboard.js';
import { POINT_SPACING, THIN_COLLINEAR_EPS, THIN_MIN_DIST } from './drawingBoardCore.js';
import { thinStrokePoints } from './drawingBoard/geometry.js';
import { ACTION_ICONS, CARD_ICONS, DRAWING_ICONS } from './icons.js';
import { showAppToast } from './toast.js';
import { captureViewportPngBlob } from './viewportCapture.js';
import {
    SCRIBBLE_COLORS,
    SCRIBBLE_COLOR_CUSTOM_INDEX,
    SCRIBBLE_WIDTH_DEFAULT,
    SCRIBBLE_WIDTH_MAX,
    SCRIBBLE_WIDTH_MIN,
    clampScribbleRect,
    clampScribbleWidth,
    eraseScribbleStrokesAt,
    getScribbleColor,
    normalizeScribbleColorIndex,
    normalizeScribbleRect,
    setScribbleCustomColor,
    shouldAcceptScribblePoint,
    stepScribbleWidth
} from './scribbleInk.js';

/** @typedef {'off'|'drawing'|'ink'} QuickScribbleMode */

const HISTORY_MAX = 80;
const DRAG_MARGIN = 8;
/** Cap the ink layer at DPR 2 — matching viewportCapture, so capture compositing stays 1:1. */
const MAX_DPR = 2;
/** Live point spacing for the pen brush, mirroring drawingBoard's POINT_SPACING.pen. */
const POINT_MIN_DIST = POINT_SPACING.pen ?? 1.5;

/** @type {QuickScribbleMode} */
let mode = 'off';
/** @type {'pen'|'eraser'} */
let tool = 'pen';
let colorIndex = 0;
let width = SCRIBBLE_WIDTH_DEFAULT;
/** @type {Array<{ color: string, width: number, points: Array<{x:number,y:number,p:number}> }>} */
let strokes = [];
/** @type {{ color: string, width: number, points: Array<{x:number,y:number,p:number}> }|null} */
let activeStroke = null;
let erasing = false;
/** Snapshot of strokes at erase-gesture start (null when not erasing). */
let eraseBaseline = null;
let rootEl = null;
let canvasEl = null;
let barEl = null;
let chromeEl = null;
let cropEl = null;
let bound = false;
let resizeBound = false;
let copying = false;

/**
 * Painting model (the lag fix): finished strokes are baked once into an
 * offscreen committed canvas; the visible canvas is committed ink + the live
 * stroke only. A drag stamps just the new segment per animation frame
 * (rAF-batched) instead of repainting every stroke from its first point on
 * every coalesced pointer event.
 */
let committedCanvas = null;
let committedValid = false;
/** Index into activeStroke.points already stamped onto the visible canvas. */
let livePaintedCount = 0;
/** rAF handle while a live paint is queued; null when idle. */
let paintFrame = 0;
/** Canvas rect cached at press/resize — reading it per point forces layout in the hot path. */
let canvasRect = null;
/** Crop tool armed: the next canvas drag defines the copy rect instead of drawing. */
let cropArmed = false;
/** @type {{x:number,y:number,width:number,height:number}|null} armed copy region (CSS px) */
let cropRect = null;
/** @type {{x:number,y:number}|null} crop drag anchor while defining a rect */
let cropDragStart = null;

/** @type {string[]} */
let undoStack = [];
/** @type {string[]} */
let redoStack = [];

let draggingBar = false;
let barDragOrigin = null;
let barDragPointerId = null;

function cloneStrokes(list) {
    return JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));
}

function trimHistory(stack) {
    while (stack.length > HISTORY_MAX) stack.shift();
}

function pushHistory() {
    undoStack.push(JSON.stringify(strokes));
    trimHistory(undoStack);
    redoStack = [];
    syncHistoryUI();
}

function clearHistory() {
    undoStack = [];
    redoStack = [];
    syncHistoryUI();
}

function undoStrokes() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify(strokes));
    trimHistory(redoStack);
    strokes = JSON.parse(undoStack.pop());
    activeStroke = null;
    livePaintedCount = 0;
    cancelScheduledPaint();
    paint();
    syncHistoryUI();
}

function redoStrokes() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify(strokes));
    trimHistory(undoStack);
    strokes = JSON.parse(redoStack.pop());
    activeStroke = null;
    livePaintedCount = 0;
    cancelScheduledPaint();
    paint();
    syncHistoryUI();
}

function pressureOf(e) {
    const raw = Number(e?.pressure);
    if (Number.isFinite(raw) && raw > 0) return Math.min(1, raw);
    if (e?.pointerType === 'mouse') return 0.6;
    return 0.5;
}

function refreshCanvasRect() {
    canvasRect = canvasEl?.getBoundingClientRect?.() || null;
    return canvasRect;
}

function pointFromEvent(e) {
    const rect = canvasRect || refreshCanvasRect();
    if (!rect) return null;
    return {
        x: (Number(e?.clientX) || 0) - (rect.left || 0),
        y: (Number(e?.clientY) || 0) - (rect.top || 0)
    };
}

function sizeCanvas() {
    const canvas = canvasEl;
    if (!canvas) return null;
    const w = Math.max(1, Math.round(window.innerWidth || document.documentElement?.clientWidth || 1));
    const h = Math.max(1, Math.round(window.innerHeight || document.documentElement?.clientHeight || 1));
    const dpr = Math.min(MAX_DPR, Math.max(1, Number(window.devicePixelRatio) || 1));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        committedValid = false;
    }
    return { canvas, dpr, w, h };
}

function ensureCommittedCanvas(sized) {
    if (!committedCanvas) {
        committedCanvas = document.createElement('canvas');
        committedValid = false;
    }
    if (committedCanvas.width !== sized.canvas.width || committedCanvas.height !== sized.canvas.height) {
        committedCanvas.width = sized.canvas.width;
        committedCanvas.height = sized.canvas.height;
        committedValid = false;
    }
    return committedCanvas;
}

/** Bake every committed stroke into the offscreen canvas (once per change, not per move). */
function bakeCommitted(sized) {
    const off = ensureCommittedCanvas(sized);
    const ctx = off.getContext?.('2d');
    if (!ctx) return off;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, off.width, off.height);
    ctx.scale(sized.dpr, sized.dpr);
    for (const stroke of strokes) {
        const pts = Array.isArray(stroke?.points) ? stroke.points : [];
        if (!pts.length) continue;
        drawBrushStroke(ctx, {
            points: pts,
            color: stroke.color,
            width: Math.max(1, Number(stroke.width) || width || SCRIBBLE_WIDTH_DEFAULT),
            style: 'pen'
        });
    }
    ctx.restore();
    committedValid = true;
    return off;
}

function strokesEqual(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

/** Full repaint: committed bake + live stroke. Cold paths only (undo/redo/erase/resize/commit). */
function paint() {
    const sized = sizeCanvas();
    if (!sized) return;
    const { canvas, dpr } = sized;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return;
    const off = bakeCommitted(sized);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0);
    ctx.scale(dpr, dpr);
    if (activeStroke?.points?.length) {
        drawBrushStroke(ctx, {
            points: activeStroke.points,
            color: activeStroke.color,
            width: Math.max(1, Number(activeStroke.width) || width || SCRIBBLE_WIDTH_DEFAULT),
            style: 'pen'
        });
        livePaintedCount = activeStroke.points.length;
    } else {
        livePaintedCount = 0;
    }
    ctx.restore();
}

/**
 * Stamp only the not-yet-painted tail of the live stroke. The committed ink
 * is already on the visible canvas, so a drag never repaints old strokes.
 * Falls back to a full paint when the base is stale (resize mid-drag, …).
 */
function paintLiveStroke() {
    const pts = activeStroke?.points;
    if (!pts?.length) return;
    const sized = sizeCanvas();
    if (!sized || !committedValid || livePaintedCount > pts.length) {
        paint();
        return;
    }
    const ctx = sized.canvas.getContext?.('2d');
    if (!ctx) return;
    const from = Math.max(0, livePaintedCount - 1);
    const segment = pts.slice(from);
    ctx.save();
    ctx.setTransform(sized.dpr, 0, 0, sized.dpr, 0, 0);
    drawBrushStroke(ctx, {
        points: segment,
        color: activeStroke.color,
        width: Math.max(1, Number(activeStroke.width) || width || SCRIBBLE_WIDTH_DEFAULT),
        style: 'pen'
    });
    ctx.restore();
    livePaintedCount = pts.length;
}

/** Queue one live paint per animation frame, however many pointer events arrived. */
function schedulePaintLive() {
    if (paintFrame) return;
    const raf = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (fn) => { fn(); return 0; };
    paintFrame = raf(() => {
        paintFrame = 0;
        if (mode === 'drawing' && activeStroke?.points?.length) paintLiveStroke();
    }) || 0;
}

function cancelScheduledPaint() {
    if (paintFrame && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(paintFrame);
    }
    paintFrame = 0;
}

function eraseAtEvent(e) {
    const pt = pointFromEvent(e);
    if (!pt) return;
    const radius = clampScribbleWidth(width);
    const next = eraseScribbleStrokesAt(strokes, pt.x, pt.y, radius);
    if (next.length !== strokes.length) {
        strokes = next;
        cancelScheduledPaint();
        paint();
    }
}

/** Commit the live stroke into `strokes` (no bake — the next full paint does that once). */
function commitActiveStroke() {
    if (!activeStroke?.points?.length) {
        activeStroke = null;
        livePaintedCount = 0;
        return;
    }
    activeStroke.points = thinStrokePoints(
        activeStroke.points,
        Math.max(THIN_MIN_DIST, POINT_MIN_DIST * 0.75),
        THIN_COLLINEAR_EPS
    );
    strokes.push(activeStroke);
    activeStroke = null;
    livePaintedCount = 0;
}

function appendPoint(e) {
    const pt = pointFromEvent(e);
    if (!pt || !activeStroke) return;
    const prev = activeStroke.points[activeStroke.points.length - 1];
    if (!shouldAcceptScribblePoint(prev, pt, prev ? POINT_MIN_DIST : 0)) return;
    activeStroke.points.push({ x: pt.x, y: pt.y, p: pressureOf(e) });
    schedulePaintLive();
}

function syncWidthUI() {
    width = clampScribbleWidth(width);
    const label = barEl?.querySelector?.('[data-qs-width]') || null;
    if (label) label.textContent = `${width}px`;
    const smaller = barEl?.querySelector?.('[data-qs-smaller]') || null;
    const larger = barEl?.querySelector?.('[data-qs-larger]') || null;
    if (smaller) smaller.disabled = width <= SCRIBBLE_WIDTH_MIN;
    if (larger) larger.disabled = width >= SCRIBBLE_WIDTH_MAX;
}

function syncToolUI() {
    const eraser = barEl?.querySelector?.('[data-qs-eraser]') || null;
    if (eraser) {
        const on = tool === 'eraser' && !cropArmed;
        eraser.classList.toggle('is-active', on);
        eraser.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    rootEl?.classList.toggle('is-erasing', mode === 'drawing' && tool === 'eraser' && !cropArmed);
}

function syncCropUI() {
    const btn = barEl?.querySelector?.('[data-qs-crop]') || null;
    if (btn) {
        const on = cropArmed || !!cropRect;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.title = cropRect ? 'Crop (Copy uses this region)' : 'Crop copy region';
        btn.setAttribute('aria-label', btn.title);
    }
    rootEl?.classList.toggle('is-cropping', mode === 'drawing' && cropArmed);
    if (!cropEl) return;
    const rect = cropRect;
    if (!rect) {
        cropEl.hidden = true;
        return;
    }
    cropEl.hidden = mode !== 'drawing';
    cropEl.style.left = `${rect.x}px`;
    cropEl.style.top = `${rect.y}px`;
    cropEl.style.width = `${rect.width}px`;
    cropEl.style.height = `${rect.height}px`;
}

function setCrop(rect) {
    cropRect = rect;
    syncCropUI();
}

function clearCrop(paintAfter = false) {
    cropRect = null;
    cropDragStart = null;
    if (cropArmed) {
        cropArmed = false;
        syncUI();
        if (paintAfter) paint();
        return;
    }
    syncCropUI();
    if (paintAfter) paint();
}

function syncColorUI() {
    barEl?.querySelectorAll?.('[data-qs-color]')?.forEach?.((btn) => {
        const idx = Number(btn?.dataset?.qsColor);
        const active = idx === colorIndex && tool === 'pen';
        btn.classList.toggle('is-active', active);
        if (active) btn.setAttribute('aria-pressed', 'true');
        else btn.removeAttribute('aria-pressed');
        if (idx === SCRIBBLE_COLOR_CUSTOM_INDEX) {
            btn.style.setProperty('--doodle-color', getScribbleColor(SCRIBBLE_COLOR_CUSTOM_INDEX));
        } else if (Number.isFinite(idx) && SCRIBBLE_COLORS[idx]) {
            btn.style.setProperty('--doodle-color', SCRIBBLE_COLORS[idx]);
        }
    });
}

function syncHistoryUI() {
    const undoBtn = barEl?.querySelector?.('[data-qs-undo]') || null;
    const redoBtn = barEl?.querySelector?.('[data-qs-redo]') || null;
    if (undoBtn) undoBtn.disabled = undoStack.length === 0;
    if (redoBtn) redoBtn.disabled = redoStack.length === 0;
}

function syncUI() {
    if (!rootEl) return;
    rootEl.dataset.mode = mode;
    rootEl.classList.toggle('is-off', mode === 'off');
    rootEl.classList.toggle('is-drawing', mode === 'drawing');
    rootEl.classList.toggle('is-ink', mode === 'ink');
    rootEl.hidden = mode === 'off';
    if (canvasEl) {
        canvasEl.style.pointerEvents = mode === 'drawing' ? 'auto' : 'none';
    }
    if (barEl) {
        barEl.hidden = mode !== 'drawing';
    }
    syncWidthUI();
    syncToolUI();
    syncCropUI();
    syncColorUI();
    syncHistoryUI();
    syncFab();
}

function syncFab() {
    const fab = document.getElementById('fab-scribble');
    const sidebarBtn = document.getElementById('btn-quick-scribble');
    const active = mode === 'drawing' || mode === 'ink';
    const title = mode === 'drawing'
        ? 'Done scribbling (keep ink)'
        : mode === 'ink' ? 'Resume scribble' : 'Scribble';
    for (const el of [fab, sidebarBtn]) {
        if (!el) continue;
        el.classList.toggle('is-active', active);
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', active ? 'true' : 'false');
        el.title = title;
        el.setAttribute('aria-label', title);
    }
}

function setCropArmed(next) {
    cropArmed = !!next && mode === 'drawing';
    if (cropArmed) {
        cropRect = null;
        cropDragStart = null;
    }
    syncUI();
}

function openCustomColorPicker() {
    const chip = barEl?.querySelector?.(`[data-qs-color="${SCRIBBLE_COLOR_CUSTOM_INDEX}"]`) || null;
    if (!chip) return;
    ColorPicker.open({
        anchor: chip,
        presets: PALETTE_UNIFIED,
        value: getScribbleColor(SCRIBBLE_COLOR_CUSTOM_INDEX),
        align: 'center',
        onSelect: (hex) => {
            setScribbleCustomColor(hex);
            syncColorUI();
        }
    });
}

function setTool(next) {
    tool = next === 'eraser' ? 'eraser' : 'pen';
    cropArmed = false;
    cropDragStart = null;
    if (tool === 'pen') ColorPicker.close();
    syncUI();
}

/**
 * @param {unknown} index
 * @param {{ openPicker?: boolean }} [opts]
 */
function setColor(index, opts = {}) {
    const next = normalizeScribbleColorIndex(index);
    const wasActive = next === colorIndex && tool === 'pen';
    colorIndex = next;
    tool = 'pen';
    cropArmed = false;
    cropDragStart = null;
    syncUI();
    const wantPicker = !!opts.openPicker
        || (wasActive && next === SCRIBBLE_COLOR_CUSTOM_INDEX);
    if (wantPicker && next === SCRIBBLE_COLOR_CUSTOM_INDEX) {
        openCustomColorPicker();
    } else if (next !== SCRIBBLE_COLOR_CUSTOM_INDEX) {
        ColorPicker.close();
    }
}

function clearInk() {
    if (!strokes.length && !activeStroke) return;
    pushHistory();
    strokes = [];
    activeStroke = null;
    livePaintedCount = 0;
    cancelScheduledPaint();
    paint();
}

function resetBarPosition() {
    const chrome = chromeEl;
    if (!chrome) return;
    chrome.classList.remove('is-dragged');
    chrome.style.left = '';
    chrome.style.top = '';
    chrome.style.right = '';
    chrome.style.bottom = '';
    chrome.style.transform = '';
}

function clampBarPosition(x, y) {
    const chrome = chromeEl;
    if (!chrome) return { x, y };
    const rect = chrome.getBoundingClientRect();
    const w = rect.width || chrome.offsetWidth || 1;
    const h = rect.height || chrome.offsetHeight || 1;
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    return {
        x: Math.max(DRAG_MARGIN, Math.min(x, vw - w - DRAG_MARGIN)),
        y: Math.max(DRAG_MARGIN, Math.min(y, vh - h - DRAG_MARGIN))
    };
}

function applyBarPosition(x, y) {
    const chrome = chromeEl;
    if (!chrome) return;
    const pos = clampBarPosition(x, y);
    chrome.classList.add('is-dragged');
    chrome.style.left = `${pos.x}px`;
    chrome.style.top = `${pos.y}px`;
    chrome.style.right = 'auto';
    chrome.style.bottom = 'auto';
    chrome.style.transform = 'none';
}

function setMode(next) {
    if (next === mode) {
        syncUI();
        return;
    }
    cancelScheduledPaint();
    if (mode === 'drawing' && activeStroke?.points?.length) {
        commitActiveStroke();
    }
    activeStroke = null;
    livePaintedCount = 0;
    erasing = false;
    eraseBaseline = null;
    cropArmed = false;
    cropDragStart = null;
    mode = next;
    if (mode === 'off') {
        strokes = [];
        cropRect = null;
        clearHistory();
        ColorPicker.close();
        resetBarPosition();
    }
    if (mode === 'drawing') {
        resetBarPosition();
    }
    if (mode === 'ink') {
        resetBarPosition();
        ColorPicker.close();
    }
    if (mode !== 'off') {
        if (cropRect) {
            cropRect = clampScribbleRect(cropRect, window.innerWidth || 0, window.innerHeight || 0);
        }
        paint();
    } else if (canvasEl) {
        const ctx = canvasEl.getContext?.('2d');
        ctx?.clearRect(0, 0, canvasEl.width, canvasEl.height);
    }
    refreshCanvasRect();
    syncUI();
}

async function copyViewportSnapshot() {
    if (copying || mode !== 'drawing') return;
    copying = true;
    const copyBtn = barEl?.querySelector?.('[data-qs-copy]') || null;
    cancelScheduledPaint();
    // An in-progress crop drag never armed a rect — drop the draft, keep any prior one.
    cropDragStart = null;
    if (copyBtn) copyBtn.disabled = true;
    try {
        if (activeStroke?.points?.length) {
            commitActiveStroke();
            paint();
        }
        const rect = cropRect
            ? clampScribbleRect(cropRect, window.innerWidth || 0, window.innerHeight || 0)
            : null;
        const blob = await captureViewportPngBlob({
            exclude: rootEl,
            overlayCanvas: canvasEl,
            hideDuringCapture: chromeEl,
            rect
        });
        if (!blob) {
            showAppToast('Could not capture viewport');
            return;
        }
        const ok = await copyImageBlobToClipboard(blob);
        showAppToast(ok ? 'Snapshot copied to clipboard' : 'Could not copy snapshot');
    } catch {
        showAppToast('Could not copy snapshot');
    } finally {
        copying = false;
        if (copyBtn) copyBtn.disabled = false;
    }
}

function ensureDom() {
    if (rootEl) return rootEl;
    rootEl = document.createElement('div');
    rootEl.id = 'quick-scribble';
    rootEl.className = 'quick-scribble is-off';
    rootEl.hidden = true;
    rootEl.setAttribute('aria-hidden', 'true');
    rootEl.innerHTML = `
        <canvas class="quick-scribble__canvas" data-qs-canvas></canvas>
        <div class="quick-scribble__crop" data-qs-crop-rect hidden aria-hidden="true"></div>
        <div class="quick-scribble__chrome" data-qs-chrome>
            <div class="quick-scribble__bar" data-qs-bar hidden>
                <button type="button" class="media-lightbox__doodle-tool quick-scribble__grab" data-qs-grab title="Drag toolbar" aria-label="Drag toolbar">${CARD_ICONS.drag}</button>
                <button type="button" class="media-lightbox__doodle-dot is-active" data-qs-color="0" style="--doodle-color:#ff00ff" title="Pink" aria-label="Pink pen" aria-pressed="true"></button>
                <button type="button" class="media-lightbox__doodle-dot" data-qs-color="1" style="--doodle-color:#00ff00" title="Green" aria-label="Green pen"></button>
                <button type="button" class="media-lightbox__doodle-dot" data-qs-color="2" style="--doodle-color:#00ffff" title="Cyan" aria-label="Cyan pen"></button>
                <button type="button" class="media-lightbox__doodle-dot media-lightbox__doodle-dot--custom" data-qs-color="3" style="--doodle-color:#ffaa00" title="Custom color" aria-label="Custom pen color">${CARD_ICONS.color}</button>
                <button type="button" class="media-lightbox__doodle-tool" data-qs-eraser title="Eraser" aria-label="Eraser" aria-pressed="false">${DRAWING_ICONS.eraser}</button>
                <span class="media-lightbox__doodle-size" aria-label="Pen size">
                    <button type="button" class="media-lightbox__doodle-size-btn" data-qs-smaller title="Decrease pen size" aria-label="Decrease pen size">${ACTION_ICONS.minus}</button>
                    <span class="media-lightbox__doodle-size-value" data-qs-width aria-live="polite">6px</span>
                    <button type="button" class="media-lightbox__doodle-size-btn" data-qs-larger title="Increase pen size" aria-label="Increase pen size">${ACTION_ICONS.plus}</button>
                </span>
                <button type="button" class="media-lightbox__doodle-tool" data-qs-undo title="Undo scribble" aria-label="Undo scribble" disabled>${ACTION_ICONS.undo}</button>
                <button type="button" class="media-lightbox__doodle-tool" data-qs-redo title="Redo scribble" aria-label="Redo scribble" disabled>${ACTION_ICONS.redo}</button>
                <button type="button" class="media-lightbox__doodle-tool" data-qs-crop title="Crop copy region" aria-label="Crop copy region" aria-pressed="false">${DRAWING_ICONS.crop}</button>
                <button type="button" class="media-lightbox__doodle-tool" data-qs-copy title="Copy viewport snapshot" aria-label="Copy viewport snapshot">${CARD_ICONS.copy}</button>
                <button type="button" class="media-lightbox__doodle-tool" data-qs-clear title="Clear scribbles" aria-label="Clear scribbles">${CARD_ICONS.delete}</button>
                <button type="button" class="media-lightbox__doodle-tool quick-scribble__done" data-qs-done title="Done — keep ink, unfreeze" aria-label="Done — keep ink, unfreeze">${CARD_ICONS.save}</button>
                <button type="button" class="media-lightbox__doodle-tool quick-scribble__exit" data-qs-exit title="Exit and flush scribbles" aria-label="Exit and flush scribbles">${ACTION_ICONS.drawingExit}</button>
            </div>
        </div>
    `;
    document.body.appendChild(rootEl);
    canvasEl = rootEl.querySelector('[data-qs-canvas]');
    barEl = rootEl.querySelector('[data-qs-bar]');
    chromeEl = rootEl.querySelector('[data-qs-chrome]');
    cropEl = rootEl.querySelector('[data-qs-crop-rect]');
    return rootEl;
}

function bindBarDrag() {
    const grab = barEl?.querySelector?.('[data-qs-grab]');
    if (!grab || !chromeEl) return;

    grab.addEventListener('pointerdown', (e) => {
        if (mode !== 'drawing') return;
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = chromeEl.getBoundingClientRect();
        draggingBar = true;
        barDragPointerId = e.pointerId;
        barDragOrigin = {
            px: e.clientX,
            py: e.clientY,
            left: rect.left,
            top: rect.top
        };
        chromeEl.classList.add('is-dragging');
        grab.classList.add('is-dragging');
        try { grab.setPointerCapture(e.pointerId); } catch { /* noop */ }
        applyBarPosition(rect.left, rect.top);
    });

    grab.addEventListener('pointermove', (e) => {
        if (!draggingBar || e.pointerId !== barDragPointerId || !barDragOrigin) return;
        e.preventDefault();
        const dx = e.clientX - barDragOrigin.px;
        const dy = e.clientY - barDragOrigin.py;
        applyBarPosition(barDragOrigin.left + dx, barDragOrigin.top + dy);
    });

    const endDrag = (e) => {
        if (!draggingBar) return;
        if (e && barDragPointerId != null && e.pointerId !== barDragPointerId) return;
        draggingBar = false;
        barDragOrigin = null;
        barDragPointerId = null;
        chromeEl?.classList.remove('is-dragging');
        grab.classList.remove('is-dragging');
    };
    grab.addEventListener('pointerup', endDrag);
    grab.addEventListener('pointercancel', endDrag);
}

function bindEvents() {
    if (bound || !rootEl) return;
    bound = true;

    bindBarDrag();

    rootEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-qs-grab]')) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        const colorBtn = e.target.closest('[data-qs-color]');
        if (colorBtn) {
            e.preventDefault();
            e.stopPropagation();
            const idx = Number(colorBtn.dataset?.qsColor);
            const already = idx === colorIndex && tool === 'pen';
            setColor(idx, { openPicker: already && idx === SCRIBBLE_COLOR_CUSTOM_INDEX });
            return;
        }
        if (e.target.closest('[data-qs-eraser]')) {
            e.preventDefault();
            e.stopPropagation();
            setTool(tool === 'eraser' ? 'pen' : 'eraser');
            return;
        }
        if (e.target.closest('[data-qs-smaller]')) {
            e.preventDefault();
            e.stopPropagation();
            width = stepScribbleWidth(width, -1);
            syncWidthUI();
            return;
        }
        if (e.target.closest('[data-qs-larger]')) {
            e.preventDefault();
            e.stopPropagation();
            width = stepScribbleWidth(width, 1);
            syncWidthUI();
            return;
        }
        if (e.target.closest('[data-qs-undo]')) {
            e.preventDefault();
            e.stopPropagation();
            undoStrokes();
            return;
        }
        if (e.target.closest('[data-qs-redo]')) {
            e.preventDefault();
            e.stopPropagation();
            redoStrokes();
            return;
        }
        if (e.target.closest('[data-qs-crop]')) {
            e.preventDefault();
            e.stopPropagation();
            setCropArmed(!cropArmed);
            return;
        }
        if (e.target.closest('[data-qs-copy]')) {
            e.preventDefault();
            e.stopPropagation();
            void copyViewportSnapshot();
            return;
        }
        if (e.target.closest('[data-qs-clear]')) {
            e.preventDefault();
            e.stopPropagation();
            clearInk();
            return;
        }
        if (e.target.closest('[data-qs-done]')) {
            e.preventDefault();
            e.stopPropagation();
            ColorPicker.close();
            setMode(strokes.length || activeStroke?.points?.length ? 'ink' : 'off');
            return;
        }
        if (e.target.closest('[data-qs-exit]')) {
            e.preventDefault();
            e.stopPropagation();
            exit();
        }
    });

    canvasEl?.addEventListener('pointerdown', (e) => {
        if (mode !== 'drawing') return;
        if (e.button !== undefined && e.button !== 0) return;
        try { canvasEl.setPointerCapture(e.pointerId); } catch { /* noop */ }
        refreshCanvasRect();
        if (cropArmed) {
            cropDragStart = pointFromEvent(e);
            e.preventDefault();
            return;
        }
        if (tool === 'eraser') {
            erasing = true;
            activeStroke = null;
            eraseBaseline = cloneStrokes(strokes);
            eraseAtEvent(e);
            e.preventDefault();
            return;
        }
        if (activeStroke?.points?.length) commitActiveStroke();
        pushHistory();
        activeStroke = {
            color: getScribbleColor(colorIndex),
            width: clampScribbleWidth(width),
            points: []
        };
        livePaintedCount = 0;
        appendPoint(e);
        e.preventDefault();
    });

    canvasEl?.addEventListener('pointermove', (e) => {
        if (mode !== 'drawing') return;
        if (cropDragStart) {
            const cur = pointFromEvent(e);
            if (cur) {
                setCrop({
                    x: Math.min(cropDragStart.x, cur.x),
                    y: Math.min(cropDragStart.y, cur.y),
                    width: Math.abs(cur.x - cropDragStart.x),
                    height: Math.abs(cur.y - cropDragStart.y)
                });
            }
            e.preventDefault();
            return;
        }
        if (tool === 'eraser' && erasing) {
            const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
            for (const sub of events.length ? events : [e]) eraseAtEvent(sub);
            e.preventDefault();
            return;
        }
        if (!activeStroke) return;
        const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
        for (const sub of events.length ? events : [e]) appendPoint(sub);
        e.preventDefault();
    });

    const endStroke = () => {
        if (cropDragStart) {
            cropDragStart = null;
            // The move handler already kept cropRect synced; a sub-min drag clears it.
            if (cropRect && (cropRect.width < 8 || cropRect.height < 8)) {
                setCrop(null);
            }
            syncCropUI();
            return;
        }
        if (erasing) {
            erasing = false;
            if (eraseBaseline != null) {
                const before = eraseBaseline;
                eraseBaseline = null;
                if (!strokesEqual(before, strokes)) {
                    undoStack.push(JSON.stringify(before));
                    trimHistory(undoStack);
                    redoStack = [];
                    syncHistoryUI();
                }
            }
            return;
        }
        if (!activeStroke) return;
        if (activeStroke.points.length) commitActiveStroke();
        else if (undoStack.length) {
            // Empty stroke — drop the history push from pointerdown.
            undoStack.pop();
            syncHistoryUI();
        }
        activeStroke = null;
        livePaintedCount = 0;
        cancelScheduledPaint();
        paint();
    };
    canvasEl?.addEventListener('pointerup', endStroke);
    canvasEl?.addEventListener('pointercancel', endStroke);

    if (!resizeBound) {
        resizeBound = true;
        window.addEventListener('resize', () => {
            if (mode === 'off') return;
            if (chromeEl?.classList.contains('is-dragged')) {
                const rect = chromeEl.getBoundingClientRect();
                applyBarPosition(rect.left, rect.top);
            }
            cancelScheduledPaint();
            refreshCanvasRect();
            if (cropRect) {
                cropRect = clampScribbleRect(cropRect, window.innerWidth || 0, window.innerHeight || 0);
            }
            paint();
            syncCropUI();
        });
        document.addEventListener('keydown', (e) => {
            if (mode !== 'drawing') return;
            const mod = e.ctrlKey || e.metaKey;
            if (mod && !e.altKey) {
                const key = String(e.key || '').toLowerCase();
                if (key === 'z' && e.shiftKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    redoStrokes();
                    return;
                }
                if (key === 'y') {
                    e.preventDefault();
                    e.stopPropagation();
                    redoStrokes();
                    return;
                }
                if (key === 'z') {
                    e.preventDefault();
                    e.stopPropagation();
                    undoStrokes();
                    return;
                }
            }
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            // Esc clears the crop first; otherwise it unfreezes and keeps ink.
            if (cropDragStart || cropRect) {
                clearCrop(true);
                return;
            }
            ColorPicker.close();
            setMode(strokes.length || activeStroke?.points?.length ? 'ink' : 'off');
        }, true);
    }
}

/**
 * Enter drawing (freeze) mode, or resume from ink-visible.
 */
export function enter() {
    ensureDom();
    bindEvents();
    setMode('drawing');
    rootEl?.setAttribute('aria-hidden', 'false');
}

/**
 * Unfreeze and keep ink visible (or exit if empty).
 */
export function done() {
    if (mode !== 'drawing') return;
    ColorPicker.close();
    setMode(strokes.length || activeStroke?.points?.length ? 'ink' : 'off');
    if (mode === 'off') rootEl?.setAttribute('aria-hidden', 'true');
}

/**
 * Flush strokes and leave scribble entirely.
 */
export function exit() {
    ColorPicker.close();
    setMode('off');
    rootEl?.setAttribute('aria-hidden', 'true');
}

/**
 * FAB click: Off → Drawing; Drawing → Ink (or Off if empty); Ink → Drawing.
 */
export function toggleFromFab() {
    ensureDom();
    bindEvents();
    if (mode === 'off') {
        enter();
        return;
    }
    if (mode === 'drawing') {
        done();
        return;
    }
    enter();
}

export function getMode() {
    return mode;
}

export function init() {
    ensureDom();
    bindEvents();
    syncUI();
}

export const QuickScribble = {
    init,
    enter,
    done,
    exit,
    toggleFromFab,
    getMode
};
