import type { CSSProperties, MouseEvent, ReactNode, RefObject } from 'react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './SvgDefs';
import { useTranslation } from '../contexts/LanguageContext';
import { FloatingToolbar, FloatingToolbarAction } from './proto/FloatingToolbar';
import { rememberTransformSource } from './ContainerTransform';
import { hasViewBack, onBackGesture, overlayFollowsGesture, useBackHandler } from '../utils/native/nativeBack';
import { springTo, SPRING } from '../utils/spring';
import type { LandscapeNavSide } from '../constants';

/**
 * The Material predictive-back pose at full progress, read off the system's own
 * back-to-home animation (a page card scaling to ~0.86 with a deep corner radius
 * over a dimmed surround).
 */
const SCALE = 0.14;
const RADIUS_PX = 44;
const SHIFT_PX = 12;
/** How dark the surround gets. The destination page would be there natively. */
const SCRIM = 0.35;

/**
 * The page-level half of predictive back.
 *
 * `AdaptiveSheet` moves itself when a sheet is the surface being dismissed; this
 * covers every other back — a sub-page popping to its parent, a category closing
 * inside Settings. Without it the gesture ran, the page changed, and nothing on
 * screen had moved in between: the reported "预测性返回现在只支持了底部菜单".
 *
 * The shell leans toward the finger's edge and returns with the spring on cancel.
 * The commit is deliberately not animated here — the view change is React work
 * that lands a frame after the finger lifts, and animating a page that is about
 * to be replaced reads as a second, unrelated motion.
 */
function useShellPeek(
    scrollRef: RefObject<HTMLDivElement | null>,
    phoneRef: RefObject<HTMLDivElement | null>,
) {
    const settle = useRef<(() => void) | null>(null);
    const progress = useRef(0);
    const edge = useRef(-1);

    useEffect(() => {
        /*
         * The page content leans, not the shell.
         *
         * The first version translated `.phone`, which carried the bottom
         * navigation and the FAB along with the page — chrome moving under a
         * back gesture reads as the whole app being shoved around, which is the
         * reported "连底部tab都会动". The tab bar is the frame, not the picture;
         * only the picture moves.
         */
        const el = () =>
            scrollRef.current
            ?? phoneRef.current?.querySelector<HTMLElement>(':scope > .scroll')
            ?? null;

        /*
         * The Material predictive-back pose, driven straight from the platform's
         * progress: the page scales into a rounded card leaning toward the
         * finger's edge, over a dim. The same three properties every frame, all
         * compositor work — no layout, no re-render.
         *
         * What it cannot reproduce is what the system shows *around* the card:
         * the destination page. This app mounts one view at a time, so behind
         * the card is `--back-scrim`, a dim, rather than the screen being left.
         */
        const apply = (value: number) => {
            progress.current = value;
            const target = el();
            const shell = phoneRef.current;
            if (!target || !shell) return;
            if (value <= 0) {
                target.style.transform = '';
                target.style.borderRadius = '';
                target.style.background = '';
                target.style.willChange = '';
                shell.style.setProperty('--back-scrim', '0');
                return;
            }
            const dx = edge.current * value * SHIFT_PX;
            target.style.willChange = 'transform';
            target.style.transform = `translate3d(${dx}px,0,0) scale(${1 - SCALE * value})`;
            const radiusProgress = 1 - (1 - value) * (1 - value);
            target.style.borderRadius = `${RADIUS_PX * radiusProgress}px`;
            target.style.background = 'var(--bg)';
            shell.style.setProperty('--back-scrim', String(value * SCRIM));
        };

        return onBackGesture({
            onStart: e => {
                edge.current = e === 1 ? 1 : -1;
                settle.current?.();
                settle.current = null;
                apply(0);
            },
            onProgress: p => {
                // A sheet on top is the surface following the finger; at the root
                // the system's own back-to-home preview is. Neither wants the
                // page leaning under them. Page-internal states (a Settings
                // category) register as overlays too but move nothing, so there
                // this is the only feedback the gesture gives.
                if (overlayFollowsGesture() || !hasViewBack()) {
                    apply(0);
                    return;
                }
                apply(p);
            },
            onCancel: () => {
                settle.current = springTo(progress.current, 0, apply, {
                    config: SPRING.SHEET,
                });
            },
        });
    }, [scrollRef, phoneRef]);

    // The commit reaches the peek only as the same `hrt-back` that pops the view;
    // nothing else resets the pose, and a page left as a scaled card after the
    // view has changed is worse than no preview at all.
    useEffect(() => {
        const reset = () => {
            settle.current?.();
            settle.current = null;
            progress.current = 0;
            const target = scrollRef.current
                ?? phoneRef.current?.querySelector<HTMLElement>(':scope > .scroll');
            if (!target) return;
            target.style.transform = '';
            target.style.borderRadius = '';
            target.style.background = '';
            target.style.willChange = '';
            phoneRef.current?.style.setProperty('--back-scrim', '0');
        };
        window.addEventListener('hrt-back', reset);
        return () => window.removeEventListener('hrt-back', reset);
    }, [scrollRef, phoneRef]);

    // Unmount must not leave the page stranded sideways.
    useEffect(() => () => {
        settle.current?.();
        settle.current = null;
        const el = scrollRef.current ?? phoneRef.current?.querySelector<HTMLElement>(':scope > .scroll');
        if (el) {
            el.style.transform = '';
            el.style.borderRadius = '';
            el.style.background = '';
            el.style.willChange = '';
        }
        phoneRef.current?.style.setProperty('--back-scrim', '0');
    }, [scrollRef, phoneRef]);
}

/** The prototype's five tabs, in its order. */
export type ShellTab = 'home' | 'history' | 'lab' | 'settings' | 'account';

const TAB_ICON: Record<ShellTab, string> = {
    home: 'home',
    history: 'list',
    lab: 'chart',
    settings: 'set',
    account: 'user',
};

export interface ShellItem {
    id: string;
    label: string;
}

export interface ShellFabToolbarAction {
    icon?: ReactNode;
    id?: string;
    label: string;
    title?: string;
    onClick: () => void;
    onDelete?: () => void;
    deleteLabel?: string;
    deleteArmedLabel?: string;
    deleteArmed?: boolean;
    disabled?: boolean;
    danger?: boolean;
}

export interface ShellFab {
    label: string;
    icon: string;
    onClick?: () => void;
    /** When present the FAB opens the `#fm` speed dial instead of acting. */
    menu?: { label: string; icon: string; onClick: () => void }[];
    /** When present and open, the FAB expands into an inline action toolbar. */
    toolbar?: {
        open: boolean;
        label: string;
        actions: ShellFabToolbarAction[];
        emptyMessage?: string;
    };
}

/**
 * The prototype shell: `.phone` > `.scroll` + `.nav` + `#fab`.
 *
 * Every piece of geometry comes from `src/m3e.css`, which is the prototype's own
 * stylesheet; this component only supplies the markup the prototype's script
 * would otherwise build by hand. `body.desktop` (set by `useViewportMode`)
 * moves the destinations into the chosen floating landscape dock.
 */
export function PrototypeShell({
    items,
    activeId,
    onNavigate,
    navSide,
    foldSplit = false,
    scrollRef,
    fab,
    children,
}: {
    items: ShellItem[];
    activeId: string;
    onNavigate: (id: string) => void;
    navSide: LandscapeNavSide;
    foldSplit?: boolean;
    scrollRef?: RefObject<HTMLDivElement | null>;
    /** Omitted on Settings and Account, which have no page-level primary action. */
    fab?: ShellFab | null;
    children: ReactNode;
}) {
    const { t } = useTranslation();
    const [menuOpen, setMenuOpen] = useState(false);
    const [navDrawerOpen, setNavDrawerOpen] = useState(false);
    const navRef = useRef<HTMLDivElement | null>(null);
    const navBackdropRef = useRef<HTMLDivElement | null>(null);
    const navHintRef = useRef<HTMLSpanElement | null>(null);
    const navGestureRef = useRef<{ startX: number; startY: number; startT: number; pointerId: number; dragged: boolean } | null>(null);
    const navSuppressHandleClickRef = useRef(false);
    const applyNavDrawerDrag = (offsetY: number, progress: number, updateHint = false) => {
        const nav = navRef.current;
        const backdrop = navBackdropRef.current;
        const hint = navHintRef.current;
        const clamped = Math.max(0, Math.min(1, progress));
        if (nav) {
            nav.style.transition = 'none';
            nav.style.visibility = 'visible';
            nav.style.pointerEvents = 'none';
            nav.style.opacity = String(Math.max(0.2, clamped));
            nav.style.transform = `translate3d(0, ${offsetY}px, 0)`;
        }
        if (backdrop) {
            backdrop.style.transition = 'none';
            backdrop.style.opacity = String(clamped);
        }
        if (updateHint && hint) {
            hint.style.transition = 'none';
            hint.style.transform = `translate3d(0, ${-Math.min(24, clamped * 30)}px, 0)`;
            hint.style.opacity = String(Math.max(0, 1 - clamped * 1.45));
        }
    };
    const applyNavSideDrawerDrag = (offsetX: number, progress: number, dir: -1 | 1) => {
        const nav = navRef.current;
        const backdrop = navBackdropRef.current;
        const hint = navHintRef.current;
        const clamped = Math.max(0, Math.min(1, progress));
        if (nav) {
            nav.style.transition = 'none';
            nav.style.visibility = 'visible';
            nav.style.pointerEvents = 'none';
            nav.style.opacity = String(Math.max(0.2, clamped));
            nav.style.transform = `translate3d(${offsetX}px, -50%, 0)`;
        }
        if (backdrop) {
            backdrop.style.transition = 'none';
            backdrop.style.opacity = String(clamped);
        }
        if (hint) {
            hint.style.transition = 'none';
            hint.style.transform = `translate3d(${dir * Math.min(20, clamped * 26)}px, 0, 0)`;
            hint.style.opacity = String(Math.max(0, 1 - clamped * 1.45));
        }
    };
    const clearNavDrawerDrag = () => {
        const nav = navRef.current;
        const backdrop = navBackdropRef.current;
        const hint = navHintRef.current;
        if (nav) {
            nav.style.transition = '';
            nav.style.visibility = '';
            nav.style.pointerEvents = '';
            nav.style.opacity = '';
            nav.style.transform = '';
        }
        if (backdrop) {
            backdrop.style.transition = '';
            backdrop.style.opacity = '';
        }
        if (hint) {
            hint.style.transition = '';
            hint.style.transform = '';
            hint.style.opacity = '';
        }
    };
    const navDragRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        mode: 'pending' | 'slide' | 'close';
        previewIndex: number;
    } | null>(null);
    const suppressNavClickRef = useRef(false);
    const [navSlidePos, setNavSlidePos] = useState<number | null>(null);
    const [navPreviewIndex, setNavPreviewIndex] = useState<number | null>(null);
    const hasMenu = Boolean(fab?.menu?.length);
    const hasToolbar = Boolean(fab?.toolbar);
    const barOpen = Boolean(fab?.toolbar?.open);
    const [barLayout, setBarLayout] = useState<{ mode: 'grid' | 'horizontal'; width: number; height: number; columns: number; hideNav: boolean }>({ mode: 'horizontal', width: 300, height: 84, columns: 1, hideNav: false });
    const [restWidth, setRestWidth] = useState<number | null>(null);
    const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
    const phoneRef = useRef<HTMLDivElement | null>(null);
    const fallbackScrollRef = useRef<HTMLDivElement | null>(null);
    useShellPeek(scrollRef ?? fallbackScrollRef, phoneRef);

    useLayoutEffect(() => {
        if (!hasToolbar) {
            setRestWidth(null);
            return;
        }
        const btn = primaryBtnRef.current;
        if (!btn) return;
        const w = Math.ceil(btn.getBoundingClientRect().width);
        if (w > 0) setRestWidth(w);
    }, [hasToolbar, fab?.label]);

    useLayoutEffect(() => {
        if (activeId !== 'home' || !hasToolbar) {
            return;
        }
        const actionCount = fab?.toolbar?.actions.length ?? 0;
        const empty = Boolean(fab?.toolbar?.emptyMessage);
        let frame = 0;
        const updateLayout = () => {
            const phone = phoneRef.current;
            const button = primaryBtnRef.current;
            if (!phone || !button) {
                setBarLayout({ mode: 'horizontal', width: empty ? 300 : 96 + 116 * actionCount, height: 84, columns: 1, hideNav: false });
                return;
            }
            const phoneRect = phone.getBoundingClientRect();
            const buttonRect = button.getBoundingClientRect();
            const desktop = document.body.classList.contains('desktop');
            const margin = desktop ? 8 : 16;
            const maxWidth = Math.max(84, Math.min(
                phoneRect.width - margin * 2,
                navSide === 'right'
                    ? buttonRect.right - phoneRect.left - margin
                    : phoneRect.right - margin - buttonRect.left,
            ));
            const horizontalWidth = Math.min(maxWidth, empty ? 300 : 96 + 116 * actionCount);
            const setHorizontal = () => {
                setBarLayout(current => current.mode === 'horizontal' && current.width === horizontalWidth && current.height === 84 && !current.hideNav
                    ? current
                    : { mode: 'horizontal', width: horizontalWidth, height: 84, columns: 1, hideNav: false });
            };
            if (!desktop) {
                setHorizontal();
                return;
            }
            const nav = phone.querySelector<HTMLElement>('.nav');
            if (!nav) {
                setHorizontal();
                return;
            }
            const columns = Math.max(1, Math.floor((maxWidth - 84 - 12) / 116));
            if (actionCount <= columns) {
                setHorizontal();
                return;
            }
            const navRect = nav.getBoundingClientRect();
            const rootLeft = navSide === 'right' ? buttonRect.right - maxWidth : buttonRect.left;
            const rootRight = rootLeft + maxWidth;
            const overlapsNav = rootLeft < navRect.right && rootRight > navRect.left;
            const screenLimit = Math.max(84, Math.min(window.innerHeight * 0.8, window.innerHeight - 48));
            const navLimit = overlapsNav && buttonRect.top >= navRect.bottom
                ? buttonRect.bottom - navRect.bottom - 12
                : overlapsNav
                    ? 84
                    : screenLimit;
            const availableHeight = Math.max(84, Math.min(screenLimit, navLimit));
            const gridHeight = 84 + 72 * Math.ceil(actionCount / columns);
            const next = gridHeight <= availableHeight
                ? { mode: 'grid' as const, width: maxWidth, height: gridHeight, columns, hideNav: false }
                : { mode: 'grid' as const, width: maxWidth, height: Math.min(gridHeight, screenLimit), columns, hideNav: overlapsNav };
            setBarLayout(current => current.mode === next.mode && current.width === next.width && current.height === next.height && current.columns === next.columns && current.hideNav === next.hideNav ? current : next);
        };
        const scheduleLayout = () => {
            window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(updateLayout);
        };
        updateLayout();
        scheduleLayout();
        window.addEventListener('resize', scheduleLayout);
        window.addEventListener('orientationchange', scheduleLayout);
        return () => {
            window.cancelAnimationFrame(frame);
            window.removeEventListener('resize', scheduleLayout);
            window.removeEventListener('orientationchange', scheduleLayout);
        };
    }, [activeId, fab?.toolbar?.actions.length, fab?.toolbar?.emptyMessage, hasToolbar, navSide]);

    // System back closes the speed-dial. Without this the gesture fell through
    // to the view handler and navigated with the menu still floating — and since
    // the shell outlives every page, the expanded menu survived the navigation
    // and re-appeared on the page the user came back to. Closing it on navigation
    // covers the same surprise for every other path (a navigation tap).
    useBackHandler(menuOpen, () => {
        setMenuOpen(false);
        return true;
    });
    useBackHandler(activeId !== 'home' && navDrawerOpen, () => {
        setNavDrawerOpen(false);
        return true;
    });
    useBackHandler(activeId === 'home' && hasToolbar && barOpen, () => {
        fab?.onClick?.();
        return true;
    });
    useEffect(() => {
        setMenuOpen(false);
        setNavDrawerOpen(false);
    }, [activeId]);
    useEffect(() => {
        const close = () => setNavDrawerOpen(false);
        window.addEventListener('hrt-close-nav-drawer', close);
        return () => window.removeEventListener('hrt-close-nav-drawer', close);
    }, []);
    useEffect(() => {
        if (!navDrawerOpen) return;
        window.dispatchEvent(new CustomEvent('hrt-close-quick-panel'));
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setNavDrawerOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [navDrawerOpen]);

    const onFabClick = (e: MouseEvent<HTMLButtonElement>) => {
        // Measure the outer `.fab` pill (which owns the surface color and radius),
        // not the transparent `.fab-primary` button inside a morphing toolbar FAB.
        rememberTransformSource(e.currentTarget.closest<HTMLElement>('.fab') ?? e.currentTarget);
        if (hasMenu) {
            setMenuOpen(open => !open);
            return;
        }
        fab?.onClick?.();
    };
    const hideNavigation = activeId === 'home' && barOpen && barLayout.hideNav;

    return (
        <div className={`phone nav-side-${navSide}${activeId === 'home' ? ' home-shell' : ''}${foldSplit ? ' fold-split-nav' : ''}${(activeId !== 'home' || foldSplit) && navDrawerOpen ? ' nav-drawer-open' : ''}${hideNavigation ? ' quick-dose-nav-hidden' : ''}`} ref={phoneRef}>
            <div className="scroll" ref={scrollRef ?? fallbackScrollRef}>
                {children}
            </div>

            {/* The prototype's speed-dial list, anchored above/left of the FAB.
                `#fm` holds the `.fmi` buttons directly — the stagger in the
                stylesheet keys off `#fm.on .fmi:nth-child(n)`. */}
            {hasMenu ? (
                <div className={`scrim${menuOpen ? ' on' : ''}`} onClick={() => setMenuOpen(false)} aria-hidden="true" style={{ zIndex: 10 }} />
            ) : null}

            {hasMenu ? (
                <div id="fm" className={menuOpen ? 'on' : ''}>
                    {fab!.menu!.map(item => (
                        <button
                            key={item.label}
                            className="fmi"
                            data-fm={item.icon}
                            onClick={(e) => {
                                rememberTransformSource(e.currentTarget);
                                setMenuOpen(false);
                                item.onClick();
                            }}
                        >
                            <Icon id={item.icon} />
                            {item.label}
                        </button>
                    ))}
                </div>
            ) : null}

            {fab ? (
                hasToolbar ? (
                    <>
                        <div
                            className={`fab on${activeId === 'home' ? ' fab-quick-dose fab-morph' : ''} fab-bar-morph${activeId === 'home' ? ` bar-${barLayout.mode}` : ''}${barOpen ? ` bar-open${activeId === 'home' ? ' open' : ''}` : ''}`}
                            style={restWidth ? ({
                                '--fab-rest-w': `${restWidth}px`,
                                '--fab-open-w': `${barLayout.width}px`,
                                '--fab-open-h': `${barLayout.height}px`,
                                '--fab-columns': `${barLayout.columns}`,
                            } as CSSProperties) : undefined}
                        >
                            <button
                                ref={primaryBtnRef}
                                type="button"
                                className="fab-primary"
                                data-m
                                style={{ '--mo': '16px' } as CSSProperties}
                                onClick={onFabClick}
                                aria-label={fab.label}
                                aria-expanded={activeId === 'home' ? barOpen : undefined}
                                aria-hidden={barOpen && activeId !== 'home' || undefined}
                                tabIndex={barOpen && activeId !== 'home' ? -1 : 0}
                            >
                                <span className="fab-ico" aria-hidden="true">
                                    <Icon id={fab.icon} />
                                    {activeId === 'home' ? <Icon id="tube" /> : null}
                                </span>
                                <span className="fab-txt-wrap">
                                    <span className="fab-txt">{fab.label}</span>
                                </span>
                            </button>
                            {activeId === 'home' ? (
                                <div
                                    className="fab-bar-actions"
                                    role="toolbar"
                                    aria-label={fab.toolbar!.label}
                                    aria-hidden={!barOpen || undefined}
                                >
                                    {fab.toolbar!.actions.length === 0 ? (
                                        <span className="fab-bar-empty">{fab.toolbar!.emptyMessage}</span>
                                    ) : fab.toolbar!.actions.map(action => {
                                        const key = action.id ?? action.title ?? action.label;
                                        const button = (
                                            <button
                                                type="button"
                                                className={`fab-bar-btn${action.danger ? ' danger' : ''}`}
                                                onClick={action.onClick}
                                                disabled={action.disabled || !barOpen}
                                                tabIndex={barOpen ? 0 : -1}
                                                aria-label={action.title ?? action.label}
                                                title={action.title}
                                            >
                                                {action.icon}
                                                <span>{action.label}</span>
                                            </button>
                                        );
                                        return (
                                            <div key={key} className="fab-bar-item">
                                                {button}
                                                {action.onDelete ? (
                                                    <button
                                                        type="button"
                                                        className={`fab-bar-delete${action.deleteArmed ? ' armed' : ''}`}
                                                        onClick={action.onDelete}
                                                        disabled={action.disabled || !barOpen}
                                                        tabIndex={barOpen ? 0 : -1}
                                                        aria-label={action.deleteArmed ? action.deleteArmedLabel : action.deleteLabel}
                                                        title={action.deleteArmed ? action.deleteArmedLabel : action.deleteLabel}
                                                    >
                                                        <Icon id="x" />
                                                    </button>
                                                ) : null}
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : null}
                        </div>
                        {activeId === 'home' ? null : (
                            <FloatingToolbar open={barOpen} label={fab.toolbar!.label} className="desktop-only">
                                {fab.toolbar!.actions.map(action => (
                                    <FloatingToolbarAction
                                        key={action.label}
                                        icon={action.icon}
                                        label={action.label}
                                        onClick={action.onClick}
                                        disabled={action.disabled}
                                        danger={action.danger}
                                    />
                                ))}
                            </FloatingToolbar>
                        )}
                    </>
                ) : (
                    <button
                        className={`fab on${activeId === 'home' ? ' fab-quick-dose' : ''}${hasMenu ? ' fab-morph' : ''}${hasMenu && menuOpen ? ' open' : ''}`}
                        data-m
                        style={{ '--mo': '16px' } as never}
                        onClick={onFabClick}
                        aria-label={fab.label}
                        aria-expanded={hasMenu ? menuOpen : undefined}
                    >
                        {/* Both glyphs stay mounted so the crossfade can run: the plus
                            turns into the close mark rather than being swapped. */}
                        <span className="fab-ico" aria-hidden="true">
                            <Icon id={fab.icon} />
                            {hasMenu ? <Icon id="x" /> : null}
                        </span>
                        {/* The label collapses to its own width through a grid track,
                            so the pill shrinks to a 56px square without a magic number. */}
                        <span className="fab-txt-wrap">
                            <span className="fab-txt">{fab.label}</span>
                        </span>
                    </button>
                )
            ) : null}

            {(activeId !== 'home' || foldSplit) && (
                <>
                    <button
                        type="button"
                        className="nav-drawer-zone"
                        tabIndex={navDrawerOpen ? -1 : 0}
                        aria-expanded={navDrawerOpen}
                        aria-label={t('nav.menu')}
                        onClick={() => {
                            if (navSuppressHandleClickRef.current) {
                                navSuppressHandleClickRef.current = false;
                                return;
                            }
                            setNavDrawerOpen(open => !open);
                        }}
                        onPointerDown={(e) => {
                            navSuppressHandleClickRef.current = false;
                            navGestureRef.current = { startX: e.clientX, startY: e.clientY, startT: Date.now(), pointerId: e.pointerId, dragged: false };
                        }}
                        onPointerMove={(e) => {
                            const g = navGestureRef.current;
                            if (!g || g.pointerId !== e.pointerId) return;
                            const isSide = document.body.classList.contains('desktop') || foldSplit;
                            if (isSide) {
                                const isRight = e.currentTarget.closest('.phone')?.classList.contains('nav-side-right') ?? false;
                                const dx = e.clientX - g.startX;
                                if (!g.dragged && Math.abs(dx) > 6) {
                                    g.dragged = true;
                                    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
                                }
                                if (g.dragged && !navDrawerOpen) {
                                    const dragIn = isRight ? -dx : dx;
                                    if (dragIn > 0) {
                                        const travel = (navRef.current?.offsetWidth || 56) + 24;
                                        const signedTravel = isRight ? travel : -travel;
                                        const offsetX = dragIn <= travel
                                            ? signedTravel + (isRight ? -dragIn : dragIn)
                                            : (isRight ? -Math.min(14, (dragIn - travel) * 0.22) : Math.min(14, (dragIn - travel) * 0.22));
                                        const progress = Math.min(1, dragIn / travel);
                                        applyNavSideDrawerDrag(offsetX, progress, isRight ? -1 : 1);
                                    } else {
                                        clearNavDrawerDrag();
                                    }
                                }
                                return;
                            }
                            const dy = e.clientY - g.startY;
                            if (!g.dragged && Math.abs(dy) > 6) {
                                g.dragged = true;
                                try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
                            }
                            if (g.dragged && !navDrawerOpen) {
                                if (dy < 0) {
                                    const travel = (navRef.current?.offsetHeight || 64) + 32;
                                    const dragUp = -dy;
                                    const offsetY = dragUp <= travel ? travel - dragUp : -Math.min(18, (dragUp - travel) * 0.22);
                                    const progress = Math.min(1, dragUp / travel);
                                    applyNavDrawerDrag(offsetY, progress, true);
                                } else {
                                    clearNavDrawerDrag();
                                }
                            }
                        }}
                        onPointerUp={(e) => {
                            const g = navGestureRef.current;
                            navGestureRef.current = null;
                            if (!g || g.pointerId !== e.pointerId || !g.dragged) return;
                            try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                            const isSide = document.body.classList.contains('desktop') || foldSplit;
                            const dt = Math.max(1, Date.now() - g.startT);
                            if (isSide) {
                                const isRight = e.currentTarget.closest('.phone')?.classList.contains('nav-side-right') ?? false;
                                const dx = e.clientX - g.startX;
                                const dragIn = isRight ? -dx : dx;
                                const velocity = Math.abs(dx) / dt;
                                clearNavDrawerDrag();
                                if (Math.abs(dx) >= 10) {
                                    navSuppressHandleClickRef.current = true;
                                    if (dragIn > 0 && (dragIn >= 32 || (dragIn >= 14 && velocity >= 0.35))) {
                                        setNavDrawerOpen(true);
                                    } else if (dragIn < 0) {
                                        setNavDrawerOpen(false);
                                    }
                                }
                                return;
                            }
                            const dy = e.clientY - g.startY;
                            const velocity = Math.abs(dy) / dt;
                            clearNavDrawerDrag();
                            if (Math.abs(dy) >= 10) {
                                navSuppressHandleClickRef.current = true;
                                if (dy < 0 && (-dy >= 34 || (-dy >= 14 && velocity >= 0.35))) {
                                    setNavDrawerOpen(true);
                                } else if (dy > 0) {
                                    setNavDrawerOpen(false);
                                }
                            }
                        }}
                        onPointerCancel={() => { navGestureRef.current = null; clearNavDrawerDrag(); }}
                    >
                        <span ref={navHintRef} className="nav-drawer-hint" aria-hidden="true" />
                    </button>

                    <div
                        ref={navBackdropRef}
                        className={`nav-drawer-backdrop${navDrawerOpen ? ' is-open' : ''}`}
                        aria-hidden={!navDrawerOpen}
                        onClick={() => setNavDrawerOpen(false)}
                    />
                </>
            )}

            {(() => {
                const mobileItems = items.filter(item => item.id !== 'settings');
                const mobileCount = Math.max(1, mobileItems.length);
                const rawActiveIdx = mobileItems.findIndex(item => item.id === activeId);
                const activeIdx = rawActiveIdx >= 0 ? rawActiveIdx : 0;
                const displayPos = navSlidePos !== null ? navSlidePos : activeIdx;
                const highlightedIdx = navPreviewIndex !== null ? navPreviewIndex : activeIdx;

                const isVerticalNav = () => document.body.classList.contains('desktop') || foldSplit;

                const calcPos = (clientX: number, clientY: number) => {
                    const el = navRef.current;
                    if (!el) return activeIdx;
                    const rect = el.getBoundingClientRect();
                    if (isVerticalNav()) {
                        const innerHeight = Math.max(1, rect.height - 8);
                        const slotHeight = innerHeight / mobileCount;
                        const raw = (clientY - rect.top - 4 - slotHeight / 2) / slotHeight;
                        return Math.max(0, Math.min(mobileCount - 1, raw));
                    }
                    const innerWidth = Math.max(1, rect.width - 8);
                    const slotWidth = innerWidth / mobileCount;
                    const raw = (clientX - rect.left - 4 - slotWidth / 2) / slotWidth;
                    return Math.max(0, Math.min(mobileCount - 1, raw));
                };

                return (
                    <div
                        ref={navRef}
                        className={`nav${navSlidePos !== null ? ' is-sliding' : ''}`}
                        onPointerDown={(e) => {
                            suppressNavClickRef.current = false;
                            navDragRef.current = {
                                pointerId: e.pointerId,
                                startX: e.clientX,
                                startY: e.clientY,
                                mode: 'pending',
                                previewIndex: activeIdx,
                            };
                        }}
                        onPointerMove={(e) => {
                            const d = navDragRef.current;
                            if (!d || d.pointerId !== e.pointerId) return;
                            const dx = e.clientX - d.startX;
                            const dy = e.clientY - d.startY;
                            const vertical = isVerticalNav();
                            if (d.mode === 'pending') {
                                if (vertical) {
                                    if (Math.abs(dy) > 6 && Math.abs(dy) >= Math.abs(dx)) {
                                        d.mode = 'slide';
                                        suppressNavClickRef.current = true;
                                        try {
                                            e.currentTarget.setPointerCapture(e.pointerId);
                                        } catch {
                                            // Ignore synthetic pointers that cannot be captured
                                        }
                                    }
                                } else if (Math.abs(dx) > 6 && Math.abs(dx) >= Math.abs(dy)) {
                                    d.mode = 'slide';
                                    suppressNavClickRef.current = true;
                                    try {
                                        e.currentTarget.setPointerCapture(e.pointerId);
                                    } catch {
                                        // Ignore synthetic pointers that cannot be captured
                                    }
                                } else if (activeId !== 'home' && navDrawerOpen && dy > 10 && dy > Math.abs(dx)) {
                                    d.mode = 'close';
                                    suppressNavClickRef.current = true;
                                    try {
                                        e.currentTarget.setPointerCapture(e.pointerId);
                                    } catch {
                                        // Ignore synthetic pointers that cannot be captured
                                    }
                                }
                            }
                            if (d.mode === 'slide') {
                                const pos = calcPos(e.clientX, e.clientY);
                                const idx = Math.max(0, Math.min(mobileCount - 1, Math.round(pos)));
                                d.previewIndex = idx;
                                setNavSlidePos(pos);
                                setNavPreviewIndex(idx);
                            } else if (d.mode === 'close') {
                                const travel = (navRef.current?.offsetHeight || 64) + 32;
                                const offsetY = dy > 0 ? Math.min(travel, dy) : Math.max(-14, dy * 0.16);
                                const progress = dy > 0 ? Math.max(0, 1 - dy / travel) : 1;
                                applyNavDrawerDrag(offsetY, progress);
                            }
                        }}
                        onPointerUp={(e) => {
                            const d = navDragRef.current;
                            navDragRef.current = null;
                            if (!d || d.pointerId !== e.pointerId) return;
                            if (d.mode !== 'pending') {
                                try {
                                    e.currentTarget.releasePointerCapture(e.pointerId);
                                } catch {
                                    // Ignore if not captured
                                }
                            }
                            if (d.mode === 'slide') {
                                const target = mobileItems[d.previewIndex];
                                setNavSlidePos(null);
                                setNavPreviewIndex(null);
                                if (target && target.id !== activeId) {
                                    setNavDrawerOpen(false);
                                    onNavigate(target.id);
                                }
                                window.setTimeout(() => { suppressNavClickRef.current = false; }, 0);
                                return;
                            }
                            if (d.mode === 'close') {
                                clearNavDrawerDrag();
                                if (e.clientY - d.startY > 24) {
                                    setNavDrawerOpen(false);
                                }
                            }
                            setNavSlidePos(null);
                            setNavPreviewIndex(null);
                            window.setTimeout(() => { suppressNavClickRef.current = false; }, 0);
                        }}
                        onPointerCancel={() => {
                            navDragRef.current = null;
                            clearNavDrawerDrag();
                            setNavSlidePos(null);
                            setNavPreviewIndex(null);
                            suppressNavClickRef.current = false;
                        }}
                    >
                        <span
                            className="nav-slide-pill"
                            aria-hidden="true"
                            style={{
                                ['--nav-count' as string]: mobileCount,
                                ['--nav-pos' as string]: displayPos,
                            } as CSSProperties}
                        />
                        {items.map(item => {
                            const tab = item.id as ShellTab;
                            const icon = TAB_ICON[tab] ?? 'home';
                            const mIdx = mobileItems.findIndex(m => m.id === item.id);
                            const isHighlighted = navPreviewIndex !== null
                                ? mIdx === highlightedIdx
                                : item.id === activeId;
                            return (
                                <button
                                    key={item.id}
                                    data-nav-id={item.id}
                                    className={isHighlighted ? 'on' : undefined}
                                    aria-label={item.label}
                                    onClick={() => {
                                        if (suppressNavClickRef.current) return;
                                        setNavDrawerOpen(false);
                                        onNavigate(item.id);
                                    }}
                                >
                                    <span className="p">
                                        <Icon id={icon} />
                                    </span>
                                    <span className="nav-label">{item.label}</span>
                                </button>
                            );
                        })}
                    </div>
                );
            })()}
        </div>
    );
}
