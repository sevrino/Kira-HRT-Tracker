import { useEffect, useState } from 'react';

type Fold = { kind: 'none' } | { kind: 'tabletop' | 'book'; hinge: string };

interface SegmentedViewport { segments?: readonly DOMRectReadOnly[] | null }

/**
 * Where the hinge crosses the page. Browsers that split the viewport report the
 * exact line. Others only say the device is folded, so the hinge direction is
 * read from the screen's shape: a flip phone is long and folds across its long
 * side, a book-style foldable is nearly square and folds along its upright one.
 */
function readFold(): Fold {
    const splitRows = window.matchMedia('(vertical-viewport-segments: 2)').matches;
    const splitColumns = window.matchMedia('(horizontal-viewport-segments: 2)').matches;
    if (splitRows || splitColumns) {
        const second = (window as Window & { viewport?: SegmentedViewport }).viewport?.segments?.[1];
        return splitRows
            ? { kind: 'tabletop', hinge: second ? `${second.top}px` : '50dvh' }
            : { kind: 'book', hinge: second ? `${second.left}px` : '50vw' };
    }

    if (!window.matchMedia('(device-posture: folded)').matches) return { kind: 'none' };
    const { width, height } = window.screen;
    const isFlipPhone = Math.max(width, height) / Math.min(width, height) > 1.6;
    const isPortrait = height > width;
    const isTabletop = isFlipPhone === isPortrait;
    // A window on one half of the screen does not reach the hinge.
    const reachesHinge = isTabletop
        ? window.innerHeight > height * 0.65
        : window.innerWidth > width * 0.65;
    if (!reachesHinge) return { kind: 'none' };
    return isTabletop ? { kind: 'tabletop', hinge: '50dvh' } : { kind: 'book', hinge: '50vw' };
}

/**
 * Publishes the hinge to foldable.css as a class on `<html>` and `--hinge`.
 * Returns whether the device is in the tabletop posture.
 */
export function useFoldPosture(): boolean {
    const [isTabletop, setIsTabletop] = useState(() => readFold().kind === 'tabletop');
    useEffect(() => {
        const root = document.documentElement;
        const apply = () => {
            const fold = readFold();
            setIsTabletop(fold.kind === 'tabletop');
            root.classList.toggle('fold-tabletop', fold.kind === 'tabletop');
            root.classList.toggle('fold-book', fold.kind === 'book');
            if (fold.kind === 'none') root.style.removeProperty('--hinge');
            else root.style.setProperty('--hinge', fold.hinge);
        };
        const queries = [
            '(vertical-viewport-segments: 2)',
            '(horizontal-viewport-segments: 2)',
            '(device-posture: folded)',
        ].map(query => window.matchMedia(query));
        apply();
        window.addEventListener('resize', apply);
        queries.forEach(query => query.addEventListener('change', apply));
        return () => {
            window.removeEventListener('resize', apply);
            queries.forEach(query => query.removeEventListener('change', apply));
        };
    }, []);
    return isTabletop;
}
