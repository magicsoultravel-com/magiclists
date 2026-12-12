/** @module {"owns":"shared undock/drag/resize/clamp for sidebar panels", "related":["desktopStack.js","popoverPosition.js","sidebarPrefs.js","desktopFloatChrome.js"]} */
import { clampPanelToViewport } from './popoverPosition.js';
import { raiseDesktopElement } from './desktopStack.js';
import { bindFloatResize, mountFloatChrome } from './desktopFloatChrome.js';
import { CARD_ICONS } from './icons.js';

export const SIDEBAR_MODULE_UNDOCKED = 'sidebar-module--undocked';
export const SIDEBAR_MODULE_DRAGGING = 'sidebar-module--dragging';
export const SIDEBAR_MODULE_RESIZING = 'is-resizing';
export const SIDEBAR_MODULE_SIZED = 'is-undock-sized';
export const SIDEBAR_MODULE_DOCK_SEL = '[data-sidebar-dock]';
export const SIDEBAR_MODULE_POPOUT_SEL = '[data-sidebar-popout]';
export const SIDEBAR_MODULE_POPIN_SEL = '[data-sidebar-popin]';
export const SIDEBAR_MODULE_CHROME_IGNORE = `${SIDEBAR_MODULE_DOCK_SEL}, ${SIDEBAR_MODULE_POPOUT_SEL}, ${SIDEBAR_MODULE_POPIN_SEL}`;
export const SIDEBAR_MODULE_RESIZE_SEL = '.ff-resize';

const DRAG_THRESHOLD = 4;
const UNDOCK_MARGIN = 8;
/** Floor for resizable undocked modules; per-module descriptors may raise it. */
export const UNDOCK_MIN_W = 160;
export const UNDOCK_MIN_H = 120;

function viewportBounds() {
    const win = typeof window !== 'undefined' ? window : { innerWidth: 1280, innerHeight: 800 };
    return { left: UNDOCK_MARGIN, top: UNDOCK_MARGIN, right: win.innerWidth - UNDOCK_MARGIN, bottom: win.innerHeight - UNDOCK_MARGIN };
}

/** Clamp a saved/proposed undocked size to the module minimums and the viewport. Exported for tests. */
export function clampUndockSize(w, h, resize) {
    const bounds = viewportBounds();
    const minW = Math.max(UNDOCK_MIN_W, resize?.minW || 0);
    const minH = Math.max(UNDOCK_MIN_H, resize?.minH || 0);
    const maxW = Math.max(minW, bounds.right - bounds.left);
    const maxH = Math.max(minH, bounds.bottom - bounds.top);
    return {
        w: Number.isFinite(w) && w > 0 ? Math.min(Math.max(Math.round(w), minW), maxW) : null,
        h: Number.isFinite(h) && h > 0 ? Math.min(Math.max(Math.round(h), minH), maxH) : null
    };
}

function rootSize(root) {
    return { w: root.offsetWidth || null, h: root.offsetHeight || null };
}

function ensureUndockedInBody(root) {
    if (root.parentElement !== document.body) {
        document.body.appendChild(root);
    }
}

function applyPosition(root, x, y) {
    const clamped = clampPanelToViewport(root, x, y);
    root.style.left = `${clamped.x}px`;
    root.style.top = `${clamped.y}px`;
    return clamped;
}

/**
 * @param {{
 *   getRoot: () => HTMLElement|null,
 *   undockedClass: string,
 *   draggingClass: string,
 *   dockSelector: string,
 *   getHeader: () => HTMLElement|null,
 *   readDock: () => { docked: boolean, x: number|null, y: number|null, scale?: number|null, w?: number|null, h?: number|null },
 *   writeDock: (patch: { docked?: boolean, x?: number|null, y?: number|null, scale?: number|null, w?: number|null, h?: number|null }) => void,
 *   restoreToSidebar: () => void,
 *   onBeforeUndock?: () => void,
 *   onPositionChange?: () => void,
 *   onResize?: () => void,
 *   onStateChange?: () => void,
 *   applyUndockChrome?: (root: HTMLElement) => void,
 *   clearUndockChrome?: (root: HTMLElement) => void,
 *   resize?: { minW?: number, minH?: number, handles?: string[] }|null,
 * }} config
 */
export function initSidebarUndock(config) {
    const {
        getRoot,
        undockedClass,
        draggingClass,
        dockSelector,
        getHeader,
        readDock,
        writeDock,
        restoreToSidebar,
        onBeforeUndock,
        onPositionChange,
        onResize,
        onStateChange,
        applyUndockChrome,
        clearUndockChrome,
        resize = null
    } = config;

    function isUndocked() {
        return getRoot()?.classList.contains(undockedClass) ?? false;
    }

    function updateDockButton() {
        const root = getRoot();
        const btn = root?.querySelector(dockSelector);
        if (!btn) return;
        const undocked = isUndocked();
        btn.innerHTML = undocked ? CARD_ICONS.pin : CARD_ICONS.unpin;
        const label = undocked ? 'Dock in sidebar' : 'Undock to canvas';
        btn.setAttribute('title', label);
        btn.setAttribute('aria-label', label);
    }

    function applyDockedState() {
        const root = getRoot();
        if (!root) return;
        /* Persist the current undocked size (where applicable) so the next
           undock restores it; docked layout itself ignores w/h. */
        const size = resize && isUndocked() ? rootSize(root) : { w: null, h: null };
        root.classList.remove(undockedClass, draggingClass, SIDEBAR_MODULE_RESIZING, SIDEBAR_MODULE_SIZED);
        root.style.left = '';
        root.style.top = '';
        root.style.removeProperty('width');
        root.style.removeProperty('height');
        root.style.removeProperty('z-index');
        root.style.removeProperty('--sidebar-module-width');
        clearUndockChrome?.(root);
        restoreToSidebar();
        writeDock({
            docked: true,
            x: null,
            y: null,
            ...(size.w ? { w: size.w, h: size.h } : {})
        });
    }

    /* Apply a persisted undocked size (clamped) and mark the root sized so CSS
       switches the body to a flex-scrolled region. Null size = auto, as before. */
    function applySavedSize(root, saved) {
        if (!resize || !root) return;
        const size = clampUndockSize(saved?.w, saved?.h, resize);
        if (size.w) root.style.width = `${size.w}px`;
        if (size.h) root.style.height = `${size.h}px`;
        root.classList.toggle(SIDEBAR_MODULE_SIZED, !!(size.w || size.h));
    }

    /* Mount (once) + bind the shared ff-resize chrome for resizable modules.
       Handles stay mounted while docked but inert: CSS hides them and the
       `enabled` gate rejects pointerdowns outside the undocked state. */
    function bindResize() {
        if (!resize) return;
        const root = getRoot();
        if (!root || root.dataset.sidebarUndockResizeBound === 'true') return;
        root.dataset.sidebarUndockResizeBound = 'true';
        mountFloatChrome(root, { resizable: true, mode: 'tool', handles: resize.handles || null });
        bindFloatResize(root, {
            mins: {
                w: Math.max(UNDOCK_MIN_W, resize.minW || 0),
                h: Math.max(UNDOCK_MIN_H, resize.minH || 0)
            },
            getBounds: viewportBounds,
            pointerDelta: (cx, cy, sx, sy) => ({ dx: cx - sx, dy: cy - sy }),
            enabled: isUndocked,
            draggingClass: SIDEBAR_MODULE_RESIZING,
            onBringToFront: () => raiseDesktopElement(root),
            onResize: () => {
                root.classList.add(SIDEBAR_MODULE_SIZED);
                onResize?.();
                onPositionChange?.();
            },
            onEnd: () => {
                const size = rootSize(root);
                if (size.w || size.h) writeDock({ w: size.w, h: size.h });
            }
        });
    }

    function applyUndockedState(persist = true) {
        const root = getRoot();
        if (!root) return;
        const rect = root.getBoundingClientRect();
        const saved = readDock();
        let x = saved.x ?? rect.left;
        let y = saved.y ?? rect.top;

        onBeforeUndock?.();
        ensureUndockedInBody(root);
        root.classList.add(undockedClass);
        root.style.left = `${x}px`;
        root.style.top = `${y}px`;
        root.style.removeProperty('--sidebar-module-width');
        applySavedSize(root, saved);
        applyUndockChrome?.(root);
        const clamped = applyPosition(root, x, y);
        raiseDesktopElement(root);
        onResize?.();

        if (persist) {
            writeDock({
                docked: false,
                x: clamped.x,
                y: clamped.y
            });
        }
    }

    function applyInitialDockState() {
        const root = getRoot();
        if (!root) return;
        const { docked, x, y } = readDock();
        if (docked !== false) {
            updateDockButton();
            onStateChange?.();
            return;
        }

        onBeforeUndock?.();
        ensureUndockedInBody(root);
        root.classList.add(undockedClass);
        applySavedSize(root, readDock());
        applyUndockChrome?.(root);
        if (x != null && y != null) {
            root.style.left = `${x}px`;
            root.style.top = `${y}px`;
            requestAnimationFrame(() => {
                applyPosition(root, x, y);
                raiseDesktopElement(root);
                onResize?.();
            });
        } else {
            applyUndockedState(false);
        }
        updateDockButton();
        onStateChange?.();
    }

    function toggleDock() {
        if (isUndocked()) applyDockedState();
        else applyUndockedState();
        updateDockButton();
        onPositionChange?.();
        onStateChange?.();
    }

    function bindDockButton() {
        document.addEventListener('click', (e) => {
            const btn = e.target.closest(dockSelector);
            if (!btn) return;
            const root = getRoot();
            if (!root?.contains(btn)) return;
            e.stopPropagation();
            toggleDock();
        });
    }

    function bindViewportClamp() {
        window.addEventListener('resize', () => {
            if (!isUndocked()) return;
            const root = getRoot();
            if (!root) return;
            const x = parseFloat(root.style.left) || 0;
            const y = parseFloat(root.style.top) || 0;
            applyPosition(root, x, y);
            onPositionChange?.();
        });
    }

    function beginDrag(e, header, root, { deferred }) {
        const startX = e.clientX;
        const startY = e.clientY;
        const startLeft = parseFloat(root.style.left) || 0;
        const startTop = parseFloat(root.style.top) || 0;
        let dragging = !deferred;
        let moved = false;

        if (!deferred) {
            e.preventDefault();
            e.stopPropagation();
            root.classList.add(draggingClass);
            header.setPointerCapture(e.pointerId);
        }

        const onMove = (ev) => {
            const dx = ev.clientX - startX;
            const dy = ev.clientY - startY;
            if (!dragging) {
                if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
                dragging = true;
                moved = true;
                e.preventDefault();
                root.classList.add(draggingClass);
                try {
                    header.setPointerCapture(e.pointerId);
                } catch {
                    /* already captured or released */
                }
            }
            moved = true;
            applyPosition(root, startLeft + dx, startTop + dy);
            onPositionChange?.();
        };

        const onUp = (ev) => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
            if (!dragging) return;
            dragging = false;
            root.classList.remove(draggingClass);
            try {
                header.releasePointerCapture(ev.pointerId);
            } catch {
                /* not captured */
            }
            if (moved) {
                header.dataset.suppressClick = 'true';
                setTimeout(() => {
                    delete header.dataset.suppressClick;
                }, 0);
                writeDock({
                    x: parseFloat(root.style.left) || 0,
                    y: parseFloat(root.style.top) || 0
                });
            }
        };

        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
    }

    function bindDrag() {
        const header = getHeader();
        if (!header || header.dataset.sidebarUndockBound === 'true') return;
        header.dataset.sidebarUndockBound = 'true';

        header.addEventListener('pointerdown', (e) => {
            if (!isUndocked()) return;
            if (e.target.closest(dockSelector)
                || e.target.closest(SIDEBAR_MODULE_POPOUT_SEL)
                || e.target.closest(SIDEBAR_MODULE_POPIN_SEL)
                || e.target.closest('.collapsable-toggle')) return;
            if (e.target.closest('[data-sidebar-clock-resize]')
                || e.target.closest(SIDEBAR_MODULE_RESIZE_SEL)) return;
            if (e.button !== 0) return;

            const root = getRoot();
            if (!root) return;

            // Defer the drag until the pointer moves past the threshold so a
            // plain click on the header/title can still toggle collapse/expand.
            beginDrag(e, header, root, { deferred: true });
        });
    }

    bindDockButton();
    bindDrag();
    bindResize();
    bindViewportClamp();

    return {
        isUndocked,
        toggleDock,
        applyInitialDockState,
        applyDockedState,
        applyUndockedState,
        updateDockButton
    };
}
