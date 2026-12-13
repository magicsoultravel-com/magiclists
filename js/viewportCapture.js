/** @module {"owns":"best-effort viewport PNG capture for scribble copy (faithful html/body clone rasterized via foreignObject, live canvas/blob media inlined), optionally cropped to a CSS-px rect", "related":["quickScribble.js","clipboard.js"]} */

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
/** Canvases are only snapshotted when they hold at least this area. */
const CANVAS_SNAPSHOT_MIN_AREA = 1;

/**
 * Collect CSS text from same-origin stylesheets (cross-origin sheets are skipped).
 * @returns {string}
 */
function collectDocumentCss() {
    let css = '';
    const sheets = document.styleSheets || [];
    for (let i = 0; i < sheets.length; i += 1) {
        const sheet = sheets[i];
        try {
            const rules = sheet.cssRules || sheet.rules;
            if (!rules) continue;
            for (let j = 0; j < rules.length; j += 1) {
                css += `${rules[j].cssText}\n`;
            }
        } catch {
            // Cross-origin stylesheet — ignore.
        }
    }
    return css;
}

/**
 * Capture-only stylesheet, appended after the collected app CSS so it wins
 * ties. It (a) restores the definite-height flex chain inside the clone —
 * the live page gets it from `html,body{height:100%}` + the shell's flex:1
 * chain, which a bare `<div>` wrapper breaks, collapsing absolutely-positioned
 * layers like `#tools-desktop` (the calendar panel) to zero height — and
 * (b) freezes animation/transition state at the captured frame.
 * @param {{w:number,h:number}} viewport
 * @returns {string}
 */
export function buildCaptureCss({ w, h }) {
    return [
        'html,body{height:100% !important;margin:0 !important;padding:0 !important;}',
        'body{display:flex !important;flex-direction:column !important;min-height:0 !important;}',
        `.workspace-shell{height:${h}px !important;flex:0 0 ${h}px !important;min-height:0 !important;}`,
        // The app boots with an inline <style> for #app-boot (index.html); the
        // overlay is display:none by then, but the collected CSS above does not
        // include that inline sheet, so keep it hidden defensively.
        '#app-boot{display:none !important;}',
        '*,*::before,*::after{animation:none !important;transition:none !important;}'
    ].join('\n');
}

/**
 * Copy one element's attributes (except `style`) onto another. Used to carry
 * `<html data-app-theme …>` / `<body class …>` state into the clone so
 * `html[data-…]` theme selectors and JS-set CSS variables apply as on screen.
 * @param {Element} from
 * @param {Element} to
 */
export function copyElementAttrs(from, to) {
    if (!from?.attributes || !to) return;
    for (const attr of Array.from(from.attributes)) {
        if (attr.name === 'style') continue;
        try {
            to.setAttribute(attr.name, attr.value);
        } catch {
            // Namespace-qualified attrs (xmlns etc.) can throw — skip them.
        }
    }
}

/**
 * Copy scroll offsets from a live element to its clone (matched by index in
 * document order). The clone otherwise re-lays-out every scroller at 0, so
 * scrolled board/tool regions capture from the wrong position.
 * @param {Element} liveRoot
 * @param {Element} cloneRoot
 */
export function copyScrollPositions(liveRoot, cloneRoot) {
    if (!liveRoot || !cloneRoot) return;
    const liveEls = liveRoot.querySelectorAll('*');
    const cloneEls = cloneRoot.querySelectorAll('*');
    const count = Math.min(liveEls.length, cloneEls.length);
    for (let i = 0; i < count; i += 1) {
        const live = liveEls[i];
        const clone = cloneEls[i];
        if (live.scrollLeft || live.scrollTop) {
            clone.scrollLeft = live.scrollLeft || 0;
            clone.scrollTop = live.scrollTop || 0;
        }
    }
}

/**
 * Snapshot a live `<canvas>` as a data URL for the clone. A cloned canvas has
 * no bitmap in an SVG image context, so without this the drawing board and
 * note canvases capture blank. Returns null for empty/tainted/oversize.
 * @param {HTMLCanvasElement} canvas
 * @param {{maxPixels?: number}} [opts]
 * @returns {string|null}
 */
export function canvasToDataUrl(canvas, { maxPixels = 16_000_000 } = {}) {
    if (!canvas || !(canvas.width >= CANVAS_SNAPSHOT_MIN_AREA) || !(canvas.height >= CANVAS_SNAPSHOT_MIN_AREA)) {
        return null;
    }
    if (canvas.width * canvas.height > maxPixels) return null;
    try {
        return canvas.toDataURL('image/png');
    } catch {
        return null;
    }
}

/**
 * Replace every live `<canvas>` in the clone with an `<img>` carrying its
 * bitmap, matched by document-order index. Canvases that snapshot as null
 * are removed (an empty canvas paints nothing anyway).
 * @param {Element} liveRoot
 * @param {Element} cloneRoot
 * @param {Document} doc
 */
export function replaceCanvases(liveRoot, cloneRoot, doc) {
    if (!liveRoot || !cloneRoot || !doc) return;
    const liveCanvases = liveRoot.querySelectorAll('canvas');
    const cloneCanvases = cloneRoot.querySelectorAll('canvas');
    const count = Math.min(liveCanvases.length, cloneCanvases.length);
    for (let i = count - 1; i >= 0; i -= 1) {
        const cloneCanvas = cloneCanvases[i];
        const url = canvasToDataUrl(liveCanvases[i]);
        if (!url) {
            cloneCanvas.remove?.();
            continue;
        }
        const img = doc.createElementNS(XHTML_NS, 'img');
        img.setAttribute('src', url);
        if (cloneCanvas.getAttribute('class')) img.setAttribute('class', cloneCanvas.getAttribute('class'));
        if (cloneCanvas.getAttribute('style')) img.setAttribute('style', cloneCanvas.getAttribute('style'));
        if (cloneCanvas.getAttribute('id')) img.setAttribute('id', `${cloneCanvas.getAttribute('id')}-capture`);
        const rect = liveCanvases[i].getBoundingClientRect?.();
        if (rect && rect.width > 0 && rect.height > 0) {
            img.setAttribute('width', String(Math.round(rect.width)));
            img.setAttribute('height', String(Math.round(rect.height)));
        }
        cloneCanvas.replaceWith?.(img);
    }
}

/**
 * Fetch a blob: URL as a data URL (SVG-as-image documents cannot load blob:
 * subresources). Returns null on any failure or when the blob is too large
 * to inline responsibly.
 * @param {string} url
 * @param {{maxBytes?: number}} [opts]
 * @returns {Promise<string|null>}
 */
export async function blobUrlToDataUrl(url, { maxBytes = 32 * 1024 * 1024 } = {}) {
    if (typeof url !== 'string' || !url.startsWith('blob:')) return null;
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        if (blob.size > maxBytes) return null;
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

/** Attribute names that may carry a blob: media URL. */
const BLOB_ATTR_NAMES = ['src', 'href', 'poster', 'data-src'];

/**
 * Inline blob: media URLs in a clone as data URLs (async counterpart of
 * `replaceCanvases`). Failed/oversize URLs resolve to '' (unavailable anyway).
 * @param {Element} cloneRoot
 */
export async function inlineBlobUrls(cloneRoot) {
    if (!cloneRoot) return;
    const jobs = [];
    const cache = new Map();
    const queue = (el, name, value) => {
        if (typeof value !== 'string' || !value.startsWith('blob:')) return;
        if (!cache.has(value)) cache.set(value, blobUrlToDataUrl(value));
        jobs.push(cache.get(value).then((dataUrl) => {
            try {
                el.setAttribute(name, dataUrl || '');
            } catch { /* detached clone node */ }
        }));
    };
    for (const el of cloneRoot.querySelectorAll('*')) {
        for (const name of BLOB_ATTR_NAMES) {
            const value = el.getAttribute?.(name);
            if (value) queue(el, name, value);
        }
        const styleAttr = el.getAttribute?.('style');
        if (styleAttr && styleAttr.includes('blob:')) {
            queue(el, 'style', styleAttr);
        }
    }
    const rootStyle = cloneRoot.getAttribute?.('style');
    if (rootStyle && rootStyle.includes('blob:')) queue(cloneRoot, 'style', rootStyle);
    if (jobs.length) await Promise.allSettled(jobs);
}

/**
 * XML-safe serialization of a (cloned) element. `innerHTML` is HTML, not XML
 * (unclosed `<img>`/`<input>` voids), and an SVG image rejects the whole
 * document on parse error — so serialize through XMLSerializer instead.
 * Falls back to innerHTML when XMLSerializer is unavailable.
 * @param {Element} el
 * @returns {string}
 */
export function serializeXml(el) {
    if (!el) return '';
    try {
        // `globalThis` so the identifier scan sees a property access, and so
        // non-browser hosts (node tests) without the global still work.
        const Serializer = globalThis.XMLSerializer;
        if (typeof Serializer === 'function') {
            return new Serializer().serializeToString(el);
        }
    } catch { /* fall through */ }
    return el.innerHTML || '';
}

/**
 * Capture the visible viewport as a PNG blob (DOM foreignObject + optional overlay canvas).
 * Best-effort: complex CSS, cross-origin media, and some filters may not render perfectly.
 *
 * @param {{
 *   exclude?: Element|null,
 *   overlayCanvas?: HTMLCanvasElement|null,
 *   hideDuringCapture?: Element|null,
 *   rect?: {x:number,y:number,width:number,height:number}|null
 * }} [opts] `rect` is a CSS-px region of the viewport; when given, only that
 *   region of the composited raster (base + ink) is returned.
 * @returns {Promise<Blob|null>}
 */
export async function captureViewportPngBlob(opts = {}) {
    const exclude = opts.exclude || null;
    const hideEl = opts.hideDuringCapture || null;
    const overlay = opts.overlayCanvas || null;
    const rect = opts.rect || null;

    const w = Math.max(1, Math.round(window.innerWidth || document.documentElement?.clientWidth || 1));
    const h = Math.max(1, Math.round(window.innerHeight || document.documentElement?.clientHeight || 1));
    const dpr = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1));
    const scrollX = window.scrollX || document.documentElement?.scrollLeft || 0;
    const scrollY = window.scrollY || document.documentElement?.scrollTop || 0;

    const prevVisibility = hideEl ? hideEl.style.visibility : null;
    if (hideEl) hideEl.style.visibility = 'hidden';

    try {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const cssText = collectDocumentCss() + buildCaptureCss({ w, h });
        const body = document.body;
        const htmlEl = document.documentElement;
        const bodyClone = body.cloneNode(true);

        // Prepare the clone before serializing: drop script/boot chrome and
        // the scribble overlay itself, then fix up live-only state that a
        // clone cannot carry (scroll offsets, canvas bitmaps, blob: URLs).
        bodyClone.querySelectorAll('script, noscript').forEach((el) => el.remove());
        bodyClone.querySelector('#app-boot')?.remove();
        if (exclude?.id) {
            bodyClone.querySelector(`#${CSS.escape(exclude.id)}`)?.remove();
        }
        bodyClone.querySelectorAll('[data-qs-chrome]').forEach((el) => el.remove());
        copyScrollPositions(body, bodyClone);
        replaceCanvases(body, bodyClone, document);
        await inlineBlobUrls(bodyClone);

        const bodyStyle = getComputedStyle(body);
        const htmlStyle = getComputedStyle(htmlEl);
        const bg = bodyStyle.backgroundColor || htmlStyle.backgroundColor || '#ffffff';

        // Build a faithful html/body document inside the foreignObject rather
        // than a bare <div>: the app's layout is a flex chain anchored on
        // `html,body{height:100%}` (base.css) and its themes/JS-set CSS
        // variables hang off <html data-…> attributes. Both must survive into
        // the serialized clone, or layers like #tools-desktop (inset:0 inside
        // the flex-driven #desktop-surface) collapse to zero height — the
        // calendar panel vanished from captures exactly this way.
        const doc = document.implementation.createHTMLDocument('capture');
        const htmlClone = doc.documentElement;
        copyElementAttrs(htmlEl, htmlClone);
        const headClone = doc.createElementNS(XHTML_NS, 'head');
        const styleEl = doc.createElementNS(XHTML_NS, 'style');
        styleEl.textContent = cssText.replace(/<\/style>/gi, '<\\/style>');
        headClone.appendChild(styleEl);
        htmlClone.appendChild(headClone);
        // Move the prepared body clone in; carry body's own attrs (class,
        // inline vars) that the theme sheets key off.
        const clonedBody = doc.importNode(bodyClone, true);
        copyElementAttrs(body, clonedBody);
        const bodyBg = bodyStyle.backgroundColor;
        if (bodyBg) clonedBody.style.backgroundColor = bodyBg;
        htmlClone.appendChild(clonedBody);

        // The page normally doesn't scroll (body is a fixed-height flex
        // column); only when it somehow did, shift the clone by that amount.
        const needsShift = scrollX || scrollY;
        const xhtml = needsShift
            ? `<div xmlns="${XHTML_NS}" style="width:${w}px;height:${h}px;overflow:hidden;margin:0;padding:0;background:${bg};"><div style="width:${Math.max(body.scrollWidth, w)}px;height:${Math.max(body.scrollHeight, h)}px;transform:translate(${-scrollX}px,${-scrollY}px);transform-origin:0 0;">${serializeXml(htmlClone)}</div></div>`
            : serializeXml(htmlClone);

        const svg = [
            `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">`,
            `<foreignObject x="0" y="0" width="${w}" height="${h}">`,
            xhtml,
            '</foreignObject></svg>'
        ].join('');

        const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
        let img = null;
        try {
            img = await loadImage(url);
        } catch {
            img = null;
        } finally {
            URL.revokeObjectURL(url);
        }

        // Never hand back an ink-only raster labelled as success: when the
        // base layer failed to rasterize, report failure so the caller can
        // tell the user instead of copying a misleading image.
        if (!img) return null;

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        try {
            ctx.drawImage(img, 0, 0, w, h);
        } catch {
            return null;
        }

        if (overlay && overlay.width && overlay.height) {
            try {
                ctx.drawImage(overlay, 0, 0, w, h);
            } catch { /* ignore */ }
        }

        return await canvasToPngBlob(cropCanvasToRect(canvas, rect, dpr, w, h));
    } catch {
        return null;
    } finally {
        if (hideEl) hideEl.style.visibility = prevVisibility || '';
    }
}

/**
 * Sub-crop a composited viewport canvas to a CSS-px rect. The full viewport
 * is still rasterized first (the foreignObject capture is viewport-sized), so
 * this only shrinks the output — ink outside the rect is excluded for free.
 * Returns the source canvas untouched when there is no usable rect.
 * @param {HTMLCanvasElement} canvas
 * @param {{x:number,y:number,width:number,height:number}|null} rect
 * @param {number} dpr
 * @param {number} w viewport width in CSS px
 * @param {number} h viewport height in CSS px
 * @returns {HTMLCanvasElement}
 */
function cropCanvasToRect(canvas, rect, dpr, w, h) {
    if (!rect) return canvas;
    const x = Math.max(0, Math.min(Number(rect.x) || 0, w));
    const y = Math.max(0, Math.min(Number(rect.y) || 0, h));
    const width = Math.min(Math.max(0, Number(rect.width) || 0), w - x);
    const height = Math.min(Math.max(0, Number(rect.height) || 0), h - y);
    if (!(width > 0) || !(height > 0)) return canvas;
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(width * dpr));
    out.height = Math.max(1, Math.round(height * dpr));
    const ctx = out.getContext('2d');
    if (!ctx) return canvas;
    try {
        ctx.drawImage(canvas, x * dpr, y * dpr, width * dpr, height * dpr, 0, 0, out.width, out.height);
    } catch {
        return canvas;
    }
    return out;
}

/**
 * @param {string} url
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('viewport image load failed'));
        img.src = url;
    });
}

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<Blob|null>}
 */
function canvasToPngBlob(canvas) {
    return new Promise((resolve) => {
        try {
            canvas.toBlob((blob) => resolve(blob || null), 'image/png');
        } catch {
            resolve(null);
        }
    });
}
