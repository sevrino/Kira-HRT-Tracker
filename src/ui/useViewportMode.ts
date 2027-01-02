import { useEffect, useState } from 'react';

function readDesktop(breakpoint: number, forceMobile: boolean): boolean {
    const landscapeViewport = window.innerWidth > window.innerHeight;
    const deviceOrientation = window.screen.orientation?.type;
    const landscapeDevice = deviceOrientation
        ? deviceOrientation.startsWith('landscape')
        : landscapeViewport;
    return !forceMobile && window.innerWidth >= breakpoint && landscapeViewport && landscapeDevice;
}

function readForceMobile(): boolean {
    const params = new URLSearchParams(window.location.search);
    return params.has('mobile') || params.get('mode') === 'mobile';
}

/**
 * The prototype has two shells, selected by a `desktop` class on `<body>`: a
 * bottom bar on narrow or portrait screens and a horizontal header on wide
 * landscape screens. A Fold's inner display is wide enough in CSS pixels to
 * cross the desktop width threshold while still being held in portrait;
 * keeping that layout stacked makes the chart and controls easier to use there.
 *
 * Returns whether the desktop shell is active.
 */
export function useViewportMode(breakpoint = 760): boolean {
    const [isDesktop, setIsDesktop] = useState(() => readDesktop(breakpoint, readForceMobile()));
    useEffect(() => {
        const apply = () => {
            const forceMobile = readForceMobile();
            const desktop = readDesktop(breakpoint, forceMobile);
            setIsDesktop(desktop);
            document.body.classList.toggle('desktop', desktop);
            document.documentElement.classList.toggle('desktop', desktop);
            document.documentElement.classList.toggle('force-mobile', forceMobile && window.innerWidth >= breakpoint);
        };
        apply();
        window.addEventListener('resize', apply);
        window.addEventListener('orientationchange', apply);
        return () => {
            window.removeEventListener('resize', apply);
            window.removeEventListener('orientationchange', apply);
        };
    }, [breakpoint]);
    return isDesktop;
}
