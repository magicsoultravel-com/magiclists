/**
 * @module {"owns":"per-desktop background override — resolves and paints the active desktop's material, colour and image","related":["desktopManager.js","themeSurfaces.js","desktopBackground.js","mediaLibrary.js","displayOptions.js"],"events":["desktop:changed","desktop:appearance_changed","desktop:count_changed","theme:surfaces_changed","app:theme_changed","media:library_changed"]}
 *
 * The app-wide desktop material (`themeSurfaces.js`) and the theme's desktop
 * colour (`desktopBackground.js`) stay the default for every desktop. This module
 * lets a single desktop opt out of that default:
 *
 *   - **image** — a media-library picture painted on the canvas (css/themes.css,
 *                 gated on `html[data-has-desktop-image="1"]`), which wins over
 *                 the material and swallows its ambience;
 *   - **colour** — the same `--desktop-bg` token the theme picker writes, so the
 *                 sidebar, cabinet and focus surfaces follow along;
 *   - **material** — any desktop material, or `theme` / `none`, exactly like the
 *                 global picker.
 *
 * Precedence is image > colour > material > app default, resolved by
 * `resolveDesktopAppearance()`. Painting is idempotent and event-driven: switching
 * desktops, editing an override, changing a global material or theme and deleting
 * a media item all funnel through `repaint()`.
 */

import { DesktopManager } from './desktopManager.js';
import { DesktopBackground } from './desktopBackground.js';
import {
    getSurfaceSelection,
    paintSurface,
    resolveSurface,
    SURFACE_NONE,
    SURFACE_CHANGED_EVENT
} from './themeSurfaces.js';
import { getObjectUrl, releaseObjectUrl, MEDIA_LIBRARY_CHANGED } from './mediaLibrary.js';

/**
 * The four picture fits and the exact CSS each produces. css/themes.css reads the
 * two variables painted below and pins `background-position: center center` for
 * all of them, so this table is the whole mapping.
 *
 *   fill    — cover, crops the edges to fill the screen (default; photos)
 *   fit     — contain, shows the whole picture, the desktop colour shows through
 *   stretch — 100% 100%, exactly the viewport, distorts (wallpapers sized to screen)
 *   tile    — auto, natural size repeated (seamless patterns / textures)
 */
export const DESKTOP_IMAGE_FIT_CSS = {
    fill: { size: 'cover', repeat: 'no-repeat' },
    fit: { size: 'contain', repeat: 'no-repeat' },
    stretch: { size: '100% 100%', repeat: 'no-repeat' },
    tile: { size: 'auto', repeat: 'repeat' }
};

/** The media item currently claimed for the canvas (`{ id, url }`). */
let _painted = null;
/** Bumped on every fresh claim so a slow `getObjectUrl` cannot win a race. */
let _claimToken = 0;
/** Set when the library changed: the painted picture may have been deleted. */
let _imageDirty = false;
let _bound = false;

/** The material the app-wide desktop picker resolves to right now. */
function globalDesktopMaterial() {
    return resolveSurface('desktop', getSurfaceSelection('desktop'));
}

/**
 * What one desktop should paint. Pure: no DOM, no storage writes.
 *
 * @param {number} desktopId
 * @param {object|null} [appearance] stored override; omitted reads from the manager
 * @returns {{surface: string, color: string|null, imageId: string|null, imageFit: string, inherited: boolean}}
 */
export function resolveDesktopAppearance(desktopId, appearance) {
    const record = appearance === undefined
        ? DesktopManager.getDesktopAppearance(desktopId)
        : appearance;
    if (!record) {
        return {
            surface: globalDesktopMaterial(),
            color: null,
            imageId: null,
            imageFit: 'fill',
            inherited: true
        };
    }
    return {
        surface: record.imageId
            ? SURFACE_NONE
            : (record.surface ? resolveSurface('desktop', record.surface) : globalDesktopMaterial()),
        color: record.color || null,
        imageId: record.imageId || null,
        imageFit: record.imageFit || 'fill',
        inherited: false
    };
}

/** Paint (or clear) the image layer. `url === null` removes the attribute. */
function paintImageLayer(url, fit) {
    const root = document.documentElement;
    if (!url) {
        if (root.dataset.hasDesktopImage) delete root.dataset.hasDesktopImage;
        root.style.removeProperty('--desktop-image');
        root.style.removeProperty('--desktop-image-size');
        root.style.removeProperty('--desktop-image-repeat');
        return;
    }
    const css = DESKTOP_IMAGE_FIT_CSS[fit] || DESKTOP_IMAGE_FIT_CSS.fill;
    root.style.setProperty('--desktop-image', `url("${url}")`);
    root.style.setProperty('--desktop-image-size', css.size);
    root.style.setProperty('--desktop-image-repeat', css.repeat);
    root.dataset.hasDesktopImage = '1';
}

/** Release the media claim held for the canvas, if any. */
function dropPaintedImage() {
    if (!_painted) return;
    releaseObjectUrl(_painted.id, 'blob');
    _painted = null;
}

/**
 * Colour goes through the same `--desktop-bg` token the theme picker owns, so the
 * canvas, sidebar, cabinet and focus surfaces tint together. `null` restores the
 * user's own desktop colour.
 */
function paintColor(color) {
    if (!color) {
        DesktopBackground.applyStored();
        return;
    }
    document.documentElement.style.setProperty('--desktop-bg', color);
    if (document.body) document.body.style.backgroundColor = color;
}

async function paintImage(imageId, fit) {
    if (!imageId) {
        paintImageLayer(null);
        dropPaintedImage();
        return;
    }
    if (!_imageDirty && _painted && _painted.id === imageId) {
        /* Same picture, maybe a new fit — no extra claim. */
        paintImageLayer(_painted.url, fit);
        return;
    }
    _imageDirty = false;
    const token = ++_claimToken;
    let url = null;
    try {
        url = await getObjectUrl(imageId, 'blob');
    } catch {
        url = null;
    }
    if (token !== _claimToken) {
        /* A newer desktop / override already claimed its own picture. */
        if (url) releaseObjectUrl(imageId, 'blob');
        return;
    }
    if (!url) {
        /* Chosen from the library, then deleted — fall back to the material. */
        paintImageLayer(null);
        dropPaintedImage();
        return;
    }
    const previous = _painted;
    _painted = { id: imageId, url };
    paintImageLayer(url, fit);
    /* Always drop the old claim: this call owns a fresh reference. */
    if (previous) releaseObjectUrl(previous.id, 'blob');
}

/**
 * Repaint the active desktop. Cheap and idempotent — every listener below can
 * call it without tracking what changed.
 */
export function repaint() {
    if (typeof document === 'undefined' || !document.documentElement) return null;
    const appearance = resolveDesktopAppearance(DesktopManager.getActiveDesktop());
    paintSurface('desktop', appearance.surface);
    paintColor(appearance.color);
    void paintImage(appearance.imageId, appearance.imageFit);
    return appearance;
}

/** Bind the events that can change what the active desktop paints. */
export function initDesktopAppearance() {
    if (_bound) {
        repaint();
        return;
    }
    _bound = true;
    const onRepaint = () => repaint();
    [
        'desktop:changed',
        'desktop:appearance_changed',
        'desktop:count_changed',
        SURFACE_CHANGED_EVENT,
        'app:theme_changed'
    ].forEach((name) => window.addEventListener(name, onRepaint));
    window.addEventListener(MEDIA_LIBRARY_CHANGED, () => {
        /* The library may have deleted the picture we are holding — re-claim it
           so a removed image falls back instead of painting a dead blob URL. */
        _imageDirty = true;
        repaint();
    });
    repaint();
}

export const DesktopAppearance = {
    init: initDesktopAppearance,
    repaint,
    resolve: resolveDesktopAppearance,
    /** The desktop currently on screen plus its resolved appearance. */
    current() {
        const desktopId = DesktopManager.getActiveDesktop();
        return { desktopId, ...resolveDesktopAppearance(desktopId) };
    }
};
