import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * The nearest scrollable ancestor of `rootRef`, or null.
 *
 * The app has one scroll surface (the shell's `mainScrollRef` in App), and pages
 * render inside it without being handed it. A virtualised list needs that element:
 * react-virtuoso sizes its window from the *scroll container's* viewport, and without
 * it Virtuoso measures against `window` and renders every row. Rather than plumb the
 * ref down, a page walks up from its own root — there is exactly one scrolling
 * ancestor, and this finds whatever it is.
 *
 * Resolved in a layout effect (the element exists by then), and again whenever the
 * layout can change under a mounted page: the shell's scroll div is `overflow: hidden`
 * in the desktop layout and `auto` in the mobile one, so a page opened in landscape
 * finds no scroller until the phone is turned back to portrait.
 */
export function useScrollParent(rootRef: RefObject<HTMLElement | null>): HTMLElement | null {
    const [scrollParent, setScrollParent] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        const resolve = () => {
            let el: HTMLElement | null = rootRef.current?.parentElement ?? null;
            while (el) {
                const overflowY = getComputedStyle(el).overflowY;
                if (overflowY === 'auto' || overflowY === 'scroll') break;
                el = el.parentElement;
            }
            setScrollParent(el);
        };
        resolve();
        // Layout modes are classes on <body> and <html>; media queries follow resize.
        const observer = new MutationObserver(resolve);
        const classOnly = { attributes: true, attributeFilter: ['class'] };
        observer.observe(document.body, classOnly);
        observer.observe(document.documentElement, classOnly);
        window.addEventListener('resize', resolve);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', resolve);
        };
    }, [rootRef]);
    return scrollParent;
}
