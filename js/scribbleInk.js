/** @module {"owns":"shared scribble palette, width, and stroke-hit erase helpers", "related":["noteAttachmentsUi.js","quickScribble.js","canvasBrushes.js"]} */

export const SCRIBBLE_COLOR_CUSTOM_DEFAULT = '#ffaa00';
export const SCRIBBLE_COLOR_CUSTOM_INDEX = 3;
/** Mutable palette: pink → green → cyan + one custom (index 3). */
export const SCRIBBLE_COLORS = ['#ff00ff', '#00ff00', '#00ffff', SCRIBBLE_COLOR_CUSTOM_DEFAULT];

export const SCRIBBLE_WIDTH_MIN = 1;
export const SCRIBBLE_WIDTH_MAX = 48;
export const SCRIBBLE_WIDTH_DEFAULT = 6;

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeScribbleHex(value) {
    const v = String(value || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase();
    if (/^[0-9a-fA-F]{6}$/.test(v)) return `#${v.toLowerCase()}`;
    return '';
}

/**
 * @param {unknown} index
 * @returns {number}
 */
export function normalizeScribbleColorIndex(index) {
    const n = Number(index);
    const len = SCRIBBLE_COLORS.length;
    if (!len) return 0;
    if (!Number.isFinite(n)) return 0;
    return ((Math.round(n) % len) + len) % len;
}

/**
 * @param {unknown} hex
 * @returns {string} active custom color
 */
export function setScribbleCustomColor(hex) {
    const next = normalizeScribbleHex(hex) || SCRIBBLE_COLOR_CUSTOM_DEFAULT;
    SCRIBBLE_COLORS[SCRIBBLE_COLOR_CUSTOM_INDEX] = next;
    return next;
}

/**
 * @param {unknown} index
 * @returns {string}
 */
export function getScribbleColor(index) {
    return SCRIBBLE_COLORS[normalizeScribbleColorIndex(index)];
}

/**
 * @param {unknown} value
 * @returns {number}
 */
export function clampScribbleWidth(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return SCRIBBLE_WIDTH_DEFAULT;
    return Math.min(SCRIBBLE_WIDTH_MAX, Math.max(SCRIBBLE_WIDTH_MIN, Math.round(n)));
}

/**
 * @param {unknown} current
 * @param {number} delta
 * @returns {number}
 */
export function stepScribbleWidth(current, delta) {
    const step = Number(delta);
    return clampScribbleWidth(clampScribbleWidth(current) + (Number.isFinite(step) ? step : 0));
}

/**
 * Hit-test a stroke against a point in the same coordinate space as stroke.points.
 * Optional scaleX/scaleY map normalized points into layout/viewport space.
 * @param {{ points?: Array<{x?: number, y?: number}>, width?: number }|null|undefined} stroke
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {{ scaleX?: number, scaleY?: number }} [opts]
 * @returns {boolean}
 */
export function scribbleStrokeHitsPoint(stroke, x, y, radius, opts = {}) {
    const pts = stroke?.points;
    if (!Array.isArray(pts) || !pts.length) return false;
    const sx = Number(opts.scaleX);
    const sy = Number(opts.scaleY);
    const scaleX = Number.isFinite(sx) && sx > 0 ? sx : 1;
    const scaleY = Number.isFinite(sy) && sy > 0 ? sy : 1;
    const half = (Number(stroke.width) || SCRIBBLE_WIDTH_DEFAULT) * 0.5;
    const r = (Number(radius) || 0) + half;
    if (!(r > 0)) return false;
    return pts.some((pt) => {
        const px = (Number(pt?.x) || 0) * scaleX;
        const py = (Number(pt?.y) || 0) * scaleY;
        return Math.hypot(px - x, py - y) <= r;
    });
}

/**
 * Drop strokes that pass under the eraser tip.
 * @param {Array<{ points?: Array<{x?: number, y?: number}>, width?: number }>} strokes
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {{ scaleX?: number, scaleY?: number }} [opts]
 * @returns {typeof strokes}
 */
export function eraseScribbleStrokesAt(strokes, x, y, radius, opts = {}) {
    if (!Array.isArray(strokes) || !strokes.length) return Array.isArray(strokes) ? strokes : [];
    return strokes.filter((stroke) => !scribbleStrokeHitsPoint(stroke, x, y, radius, opts));
}

/** Minimum side (CSS px) for an armed scribble crop rectangle to count as picked. */
export const SCRIBBLE_CROP_MIN_SIDE = 8;

/**
 * Squared-distance acceptance test for a new stroke point — the live thinning
 * guard (same idea as drawingBoard/input.js, which compares against
 * `pointSpacingForStyle`). The first point after a press always lands.
 * @param {{x:number,y:number}|null|undefined} prev
 * @param {{x:number,y:number}} pt
 * @param {number} minDist
 * @returns {boolean}
 */
export function shouldAcceptScribblePoint(prev, pt, minDist) {
    if (!prev || !pt) return !!pt;
    const dx = (Number(pt.x) || 0) - (Number(prev.x) || 0);
    const dy = (Number(pt.y) || 0) - (Number(prev.y) || 0);
    const min = Number(minDist) || 0;
    return dx * dx + dy * dy >= min * min;
}

/**
 * Build a crop rect from a drag's two corners (either order). Returns null
 * when either side is under `minSide` — a click, not a crop.
 * @param {{x:number,y:number}} a
 * @param {{x:number,y:number}} b
 * @param {number} [minSide]
 * @returns {{x:number,y:number,width:number,height:number}|null}
 */
export function normalizeScribbleRect(a, b, minSide = SCRIBBLE_CROP_MIN_SIDE) {
    if (!a || !b) return null;
    const x1 = Number(a.x);
    const y1 = Number(a.y);
    const x2 = Number(b.x);
    const y2 = Number(b.y);
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    const min = Number(minSide) || 0;
    if (width < min || height < min) return null;
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), width, height };
}

/**
 * Clamp a crop rect into a viewport of `vw`×`vh` (CSS px). Returns null when
 * nothing usable remains inside.
 * @param {{x:number,y:number,width:number,height:number}|null} rect
 * @param {number} vw
 * @param {number} vh
 * @returns {{x:number,y:number,width:number,height:number}|null}
 */
export function clampScribbleRect(rect, vw, vh) {
    if (!rect) return null;
    const widthMax = Number(vw);
    const heightMax = Number(vh);
    if (!Number.isFinite(widthMax) || !Number.isFinite(heightMax) || widthMax <= 0 || heightMax <= 0) {
        return null;
    }
    const x = Math.max(0, Math.min(Number(rect.x) || 0, widthMax));
    const y = Math.max(0, Math.min(Number(rect.y) || 0, heightMax));
    const width = Math.min(Math.max(0, Number(rect.width) || 0), widthMax - x);
    const height = Math.min(Math.max(0, Number(rect.height) || 0), heightMax - y);
    if (!(width > 0) || !(height > 0)) return null;
    return { x, y, width, height };
}
