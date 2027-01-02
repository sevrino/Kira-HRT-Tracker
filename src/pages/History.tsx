import { useDeviceTimeZone } from '../hooks/useDeviceTimeZone';
import { addCalendarDays, doseDayKeyIn, isDoseDayNextCalendarDay, recordInstant } from '../../shared/timezone';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { createPortal } from 'react-dom';
import { GroupedVirtuoso } from 'react-virtuoso';
import Icon from '../components/Icon';
import { Check, Trash2, ListChecks, Plus } from '../icons';
import { DoseEvent, Route, Ester, ExtraKey, getToE2Factor, isTestosteroneEster, isAntiandrogen, isUnmodelledCompound, type PkEngineId } from '../../logic';
import { formatTime } from '../utils/helpers';
import { toYmd, fromYmd } from '../utils/hrtStart';
import { TimePage } from '../components/TimePage';
import { useDialog } from '../contexts/DialogContext';
import DoseForm from '../components/DoseForm';
import { categoryForEster, modeOf } from '../components/dose_form/catalog';
import { Icon as SpriteIcon } from '../ui/SvgDefs';
import BloodVial from '../components/BloodVial';
import { useHRTMode } from '../contexts/HRTModeContext';
import { FullScreenSheet } from '../ui/FullScreenSheet';
import { useBackHandler } from '../utils/native/nativeBack';
import { DoseTemplate } from '../components/DoseFormModal';
import { DoseDayGroup } from '../hooks/useAppData';
import { useScrollParent } from '../hooks/useScrollParent';
import { FloatingToolbar, FloatingToolbarAction } from '../ui/proto';
import type { ShellFab } from '../ui/PrototypeShell';
import { rememberTransformSource } from '../ui/ContainerTransform';
import { isNativeApp } from '../utils/native/platform';
import { templateToEvent } from '../utils/templateToEvent';

const HISTORY_ROUTE_ICON_ID: Partial<Record<Route, string>> = {
    [Route.oral]: 'pill',
    [Route.sublingual]: 'pill',
    [Route.gel]: 'gel',
    [Route.patchApply]: 'patch',
    [Route.patchRemove]: 'peel',
    [Route.injection]: 'syringe',
};

// Trim trailing zeros so wear durations read "3.5" / "7" rather than "3.50".
const formatWearDays = (days: number): string =>
    (Math.round(days * 100) / 100).toString();

/** Which span of days the list shows: a preset, or the two date rows. */
type RangePreset = 'all' | '7d' | '30d' | 'custom';

/** Which records the list shows, in the active HRT mode's own vocabulary. */
type RecordFilter = 'all' | 'e2' | 'aa' | 't' | 'cycle';

interface HistoryRowProps {
    ev: DoseEvent;
    zone: string;
    isSelected: boolean;
    isFuture: boolean;
    /** Minutes past midnight a dose-day starts; `0` files everything on its own day. */
    doseDayCutoff: number;
    selectMode: boolean;
    radius: string;
    t: (key: string) => string;
    onToggle: (id: string) => void;
}

const ROUTE_ICON_ID: Record<string, string> = {
    [Route.oral]: 'pill',
    [Route.sublingual]: 'tongue',
    [Route.gel]: 'gel',
    [Route.injection]: 'syr',
    [Route.patchApply]: 'patch',
    [Route.patchRemove]: 'peel',
    [Route.nasal]: 'nasal',
    [Route.pellet]: 'pellet',
};

const HistoryRow: React.FC<HistoryRowProps> = ({
    ev, zone, isSelected, isFuture, doseDayCutoff, selectMode, radius, t, onToggle,
}) => {
    const { isTransmasc } = useHRTMode();
    const rowCategory = categoryForEster(modeOf(isTransmasc), ev.ester);
    const iconTone = rowCategory === 'aa' || rowCategory === 'cycle'
        ? 'am'
        : rowCategory === 'progest' || rowCategory === 'hair'
            ? 'sec'
            : 'p';
    const title = ev.route === Route.patchRemove ? t('route.patchRemove') : t(`ester.${ev.ester}`);
    const amountLabel = ev.extras?.[ExtraKey.releaseRateUGPerDay]
        ? `${ev.extras[ExtraKey.releaseRateUGPerDay]} µg/d`
        : ev.route !== Route.patchRemove
            ? `${ev.doseMG.toFixed(2)} mg`
            : null;
    const detail: string[] = [t(`route.${ev.route}`)];
    if (!ev.extras?.[ExtraKey.releaseRateUGPerDay] && ev.route !== Route.patchRemove) {
        if (ev.ester !== Ester.E2 && !isAntiandrogen(ev.ester) && !isTestosteroneEster(ev.ester) && !isUnmodelledCompound(ev.ester)) {
            detail.push(`≈ ${(ev.doseMG * getToE2Factor(ev.ester)).toFixed(2)} mg E2`);
        }
        if (isTestosteroneEster(ev.ester) && ev.ester !== Ester.T) {
            detail.push(`≈ ${(ev.doseMG * getToE2Factor(ev.ester)).toFixed(2)} mg T`);
        }
    }
    if (ev.route === Route.patchApply && typeof ev.extras?.[ExtraKey.patchWearH] === 'number' && ev.extras[ExtraKey.patchWearH]! > 0) {
        detail.push(`${formatWearDays(ev.extras[ExtraKey.patchWearH]! / 24)} ${t('unit.day_short')}`);
    }

    // Filed under the day before because the clock had already turned over when it
    // was taken. The marker names the day the dose actually happened on, so a late
    // dose stays distinguishable from one taken the following evening.
    const isNextDay = doseDayCutoff > 0 && isDoseDayNextCalendarDay(zone, recordInstant(ev), doseDayCutoff);

    return (
        <div style={{ paddingBottom: 3 }}>
            <div
                role="button"
                tabIndex={0}
                aria-pressed={selectMode ? isSelected : undefined}
                onClick={(event) => {
                    rememberTransformSource(event.currentTarget);
                    onToggle(ev.id);
                }}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        rememberTransformSource(event.currentTarget);
                        onToggle(ev.id);
                    }
                }}
                className="li"
                style={{
                    borderRadius: radius,
                    width: '100%',
                    textAlign: 'left',
                    background: isSelected && selectMode ? 'var(--pric)' : undefined,
                    color: isSelected && selectMode ? 'var(--onpric)' : undefined,
                }}
            >
                {/* The leading slot keeps the route glyph's 50px box in both
                    modes, so entering selection never shortens the row. The glyph
                    and the checkbox cross-fade inside it instead of one replacing
                    the other. */}
                <span className={`lead${selectMode ? ' sel' : ''}`} aria-hidden="true">
                    <span className={`ic ${iconTone}`}>
                        <SpriteIcon id={ROUTE_ICON_ID[ev.route] ?? 'pill'} />
                    </span>
                    <span className={`sel-box${isSelected ? ' on' : ''}`}>
                        {isSelected ? <Icon icon={Check} size={22} strokeWidth={2.6} /> : null}
                    </span>
                </span>
                <div className="t">
                    <b>
                        {title}
                        {isFuture ? <span className="chip" style={{ background: 'var(--secc)', color: 'var(--onsecc)', padding: '3px 8px' }}>{t('timeline.future')}</span> : null}
                        {isNextDay ? <span className="chip soft" style={{ padding: '3px 8px' }}>{t('timeline.next_day')}</span> : null}
                    </b>
                    <span className="s">{detail.join(' · ')}</span>
                </div>
                <div className="r">
                    {amountLabel ? (
                        <b style={isSelected && selectMode ? { color: 'inherit' } : undefined}>{amountLabel}</b>
                    ) : null}
                    <span className="s" style={isSelected && selectMode ? { color: 'inherit', opacity: 0.85 } : undefined}>
                        {formatTime(new Date(recordInstant(ev)), zone)}
                    </span>
                </div>
            </div>
        </div>
    );
};

const MemoHistoryRow = React.memo(HistoryRow);

/** Virtuoso's group-header container. The library makes it sticky by default;
 *  the prototype's date label scrolls with its group, and pinning it at `top: 0`
 *  covered the card above (and clipped the first row under it). */
const DayHeaderContainer = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
    (props, ref) => (
        <div
            {...props}
            ref={ref}
            style={{ ...props.style, position: 'static', top: 'auto', zIndex: 'auto' }}
        />
    ),
);
DayHeaderContainer.displayName = 'DayHeaderContainer';
const VIRTUOSO_COMPONENTS = { TopItemList: DayHeaderContainer };

interface HistoryProps {
    t: (key: string) => string;
    isQuickAddOpen: boolean;
    setIsQuickAddOpen: (isOpen: boolean) => void;
    doseTemplates: DoseTemplate[];
    onSaveEvent: (e: DoseEvent) => void;
    onDeleteEvent: (id: string) => void;
    onDeleteEvents: (ids: string[]) => void;
    onSaveTemplate: (t: DoseTemplate) => void;
    onDeleteTemplate: (id: string) => void;
    groupedEvents: DoseDayGroup[];
    /** Minutes past midnight a dose-day starts; `0` files every record on its own day. */
    doseDayCutoff: number;
    /** Whether opt-in advanced gel modeling controls are shown in DoseForm. */
    gelAdvanced?: boolean;
    isSignedIn?: boolean;
    embedded?: boolean;
    onToolbarChange?: (toolbar: ShellFab['toolbar']) => void;
}

// Remember dismissal for the current app session without adding localStorage keys.
let backupBannerDismissedInSession = false;

const History: React.FC<HistoryProps> = ({
    t,
    isQuickAddOpen,
    setIsQuickAddOpen,
    doseTemplates,
    onSaveEvent,
    onDeleteEvent,
    onDeleteEvents,
    onSaveTemplate,
    onDeleteTemplate,
    groupedEvents,
    doseDayCutoff,
    gelAdvanced = false,
    isSignedIn = false,
    embedded = false,
    onToolbarChange,
}) => {
    const { isTransmasc } = useHRTMode();
    const { showDialog } = useDialog();
    const zone = useDeviceTimeZone();
    const rootRef = React.useRef<HTMLDivElement>(null);
    const scrollParent = useScrollParent(rootRef);
    const [rightScrollEl, setRightScrollEl] = useState<HTMLDivElement | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [filter, setFilter] = useState<RecordFilter>('all');
    // The filter values are mode-specific: an `aa` selection has no button (and
    // no meaning) after switching to masculinising HRT.
    useEffect(() => {
        setFilter('all');
    }, [isTransmasc]);

    // The list's own time span. A preset resolves to a concrete pair of
    // `YYYY-MM-DD` bounds; "custom" leaves them to the two date rows. Both
    // bounds are inclusive and compare against the day groups' own keys, so
    // the dose-day cutoff is inherited from the grouping rather than being
    // redone here — a record filed under the 29th stays with the 29th.
    const [rangePreset, setRangePreset] = useState<RangePreset>('all');
    const [rangeFrom, setRangeFrom] = useState<string | null>(null);
    const [rangeTo, setRangeTo] = useState<string | null>(null);
    const [rangeEditor, setRangeEditor] = useState<'from' | 'to' | null>(null);
    const [selectMode, setSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    // A record the new filter hides must not stay selected for deletion.
    useEffect(() => {
        setSelectedIds(new Set());
    }, [filter, rangeFrom, rangeTo]);
    const [backupBannerDismissed, setBackupBannerDismissed] = useState(backupBannerDismissedInSession);
    const [isDesktop, setIsDesktop] = useState(() =>
        typeof document !== 'undefined' && document.body.classList.contains('desktop'),
    );
    useEffect(() => {
        const update = () => setIsDesktop(document.body.classList.contains('desktop'));
        update();
        const mo = new MutationObserver(update);
        mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        return () => mo.disconnect();
    }, []);
    const listScrollParent = (isDesktop || embedded) ? (rightScrollEl ?? scrollParent) : scrollParent;

    const allRecords = React.useMemo(() => groupedEvents.flatMap(g => g.events), [groupedEvents]);
    const totalRecords = allRecords.length;
    const isAndroidApp = isNativeApp() && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
    const showBackupBanner = isAndroidApp && !isSignedIn && totalRecords > 0 && !backupBannerDismissed;
    const nowH = Date.now() / 3600000;

    // Keep Virtuoso's viewport offsetTop honest when the fixed overlay closes,
    // the filter changes, or the backup banner alters the height above it.
    useEffect(() => {
        if (!listScrollParent) return;
        let animId: number;
        const start = performance.now();
        const tick = () => {
            listScrollParent.dispatchEvent(new Event('scroll'));
            if (performance.now() - start < 350) animId = requestAnimationFrame(tick);
        };
        animId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(animId);
    }, [isQuickAddOpen, filter, rangeFrom, rangeTo, showBackupBanner, listScrollParent]);

    const timeFiltered = React.useMemo(() => {
        if (!rangeFrom && !rangeTo) return groupedEvents;
        return groupedEvents.filter(g => g.key !== 'invalid-date'
            && (!rangeFrom || g.key >= rangeFrom)
            && (!rangeTo || g.key <= rangeTo));
    }, [groupedEvents, rangeFrom, rangeTo]);

    const groups = React.useMemo(() => {
        if (filter === 'all') return timeFiltered;
        const band = modeOf(isTransmasc);
        return timeFiltered
            .map(g => ({
                ...g,
                events: g.events.filter(ev => {
                    const cat = categoryForEster(band, ev.ester);
                    if (filter === 'e2' || filter === 't') return cat === 'hrt';
                    if (filter === 'aa') return cat === 'aa';
                    return cat === 'cycle';
                }),
            }))
            .filter(g => g.events.length > 0);
    }, [timeFiltered, filter, isTransmasc]);

    const allEvents = React.useMemo(() => groups.flatMap(g => g.events), [groups]);
    /** How the active span reads, or null when nothing is filtered. */
    const rangeLabel = React.useMemo(() => {
        if (!rangeFrom && !rangeTo) return null;
        if (rangeFrom && rangeTo) return `${rangeFrom} – ${rangeTo}`;
        return rangeFrom ? `≥ ${rangeFrom}` : `≤ ${rangeTo}`;
    }, [rangeFrom, rangeTo]);

    /** A preset resolves to a concrete span; "custom" keeps whatever the rows hold. */
    const applyRangePreset = (preset: RangePreset): void => {
        setRangePreset(preset);
        if (preset === 'all') { setRangeFrom(null); setRangeTo(null); return; }
        if (preset === 'custom') return;
        const days = preset === '7d' ? 7 : 30;
        // Calendar arithmetic rather than milliseconds: subtracting
        // 7*86400000 across a DST fall-back lands an hour earlier on the wall
        // clock.
        //
        // The bounds are dose-day keys because that is what `groups` is keyed
        // by; plain calendar dates let the cutoff drop an early-morning record
        // off the far edge. From `zone`, so the edges match the keys they are
        // matched against.
        //
        // -(days - 1), not -days: "last 7 days" counts today.
        const now = Date.now();
        const today = doseDayKeyIn(zone, now, doseDayCutoff);
        setRangeFrom(addCalendarDays(today, -(days - 1)));
        setRangeTo(today);
    };

    const presetLabel = (id: RangePreset): string => {
        if (id === 'all') return t('chart.range_all');
        if (id === 'custom') return t('timeline.filter_custom');
        if (id === '7d') return t('timeline.filter_7d');
        return t('timeline.filter_30d');
    };
    const editingEvent = React.useMemo(
        () => (editingId ? allEvents.find(e => e.id === editingId) ?? null : null),
        [allEvents, editingId],
    );

    /**
     * What the editing sheet renders, which is not the same as what is selected.
     *
     * Deleting the open record empties `editingEvent` on the same frame the sheet
     * starts closing, and an empty sheet collapses to its header while it fades —
     * the form vanishing under the animation. Holding the last event keeps the
     * content in place for the exit; it is only ever rendered inside a sheet that
     * is already on its way out.
     */
    const lastEditingEvent = React.useRef<DoseEvent | null>(null);
    if (editingEvent) lastEditingEvent.current = editingEvent;
    const sheetEvent = editingEvent ?? lastEditingEvent.current;

    const bounds = React.useMemo(() => {
        const first = new Set<number>();
        const last = new Set<number>();
        let index = 0;
        for (const group of groups) {
            if (group.events.length === 0) continue;
            first.add(index);
            last.add(index + group.events.length - 1);
            index += group.events.length;
        }
        return { first, last };
    }, [groups]);

    const toggleRow = React.useCallback((id: string) => {
        if (selectMode) {
            setSelectedIds(prev => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
            });
        } else {
            setEditingId(prev => (prev === id ? null : id));
        }
    }, [selectMode]);

    const handleQuickSave = (e: DoseEvent) => {
        onSaveEvent(e);
        setIsQuickAddOpen(false);
        if (listScrollParent && listScrollParent.scrollTop > 0) {
            listScrollParent.scrollTo({ top: 0, behavior: 'smooth' });
        }
    };

    const enterSelectMode = () => {
        setSelectMode(true);
        setSelectedIds(new Set());
        setEditingId(null);
        if (isQuickAddOpen) setIsQuickAddOpen(false);
    };

    const exitSelectMode = () => {
        setSelectMode(false);
        setSelectedIds(new Set());
    };

    // System back leaves selection mode instead of navigating away with the
    // selection still lit — the rows stay highlighted and the view the gesture
    // lands on is not where the reader was heading.
    useBackHandler(selectMode, () => {
        exitSelectMode();
        return true;
    });

    const toggleSelectAll = () => {
        setSelectedIds(prev =>
            prev.size === allEvents.length ? new Set() : new Set(allEvents.map(e => e.id)),
        );
    };

    const handleDeleteSelected = () => {
        if (!selectedIds.size) return;
        const msg = t('timeline.batch_delete_confirm').replace('{n}', String(selectedIds.size))
            + (rangeLabel ? ' ' + t('timeline.batch_delete_scope').replace('{range}', rangeLabel) : '');
        showDialog('confirm', msg, () => {
            onDeleteEvents([...selectedIds]);
            exitSelectMode();
        });
    };

    const toolbarActionsRef = React.useRef({ toggleSelectAll, handleDeleteSelected });
    toolbarActionsRef.current = { toggleSelectAll, handleDeleteSelected };

    useEffect(() => {
        if (!onToolbarChange) return;
        onToolbarChange({
            open: selectMode,
            label: t('timeline.select'),
            actions: [
                {
                    icon: <Icon icon={ListChecks} size={17} />,
                    label: t('timeline.select_all'),
                    onClick: () => toolbarActionsRef.current.toggleSelectAll(),
                },
                {
                    icon: <Icon icon={Trash2} size={17} />,
                    label: t('btn.delete'),
                    onClick: () => toolbarActionsRef.current.handleDeleteSelected(),
                    disabled: selectedIds.size === 0,
                },
            ],
        });
    }, [onToolbarChange, selectMode, selectedIds.size, t]);

    useEffect(() => {
        if (!onToolbarChange) return;
        return () => onToolbarChange(undefined);
    }, [onToolbarChange]);

    // The portrait dock changes height with the language, filters and selection
    // actions, so the list reserves the measured height below its last row.
    const dockRef = useRef<HTMLDivElement | null>(null);
    useLayoutEffect(() => {
        const dock = dockRef.current;
        const page = rootRef.current;
        if (isDesktop || !dock || !page) return;
        const observer = new ResizeObserver(() => {
            page.style.setProperty('--history-dock-h', `${dock.offsetHeight}px`);
        });
        observer.observe(dock);
        return () => observer.disconnect();
    }, [isDesktop]);

    const summaryCard = (
        <div
            ref={dockRef}
            className={`card history-floating-dock-card${embedded ? ' is-embedded' : ''}${filter !== 'all' ? ' filter-active' : ''}`}
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: embedded ? 8 : 10,
                padding: embedded ? '12px 14px' : '12px 14px',
                borderRadius: embedded ? 26 : 28,
            }}
        >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: embedded ? 6 : 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                    <div
                        style={{
                            fontSize: embedded ? 19 : 28,
                            fontWeight: 800,
                            lineHeight: 1,
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                        }}
                    >
                        {allEvents.length}{' '}
                        <small style={{ fontSize: embedded ? 12 : 14, fontWeight: 600, color: 'var(--var)', whiteSpace: 'nowrap' }}>
                            {t('timeline.records')}
                        </small>
                    </div>
                    {embedded ? (
                        <span
                            className={`chip history-dock-count-chip${selectMode ? ' is-open' : ''}`}
                            aria-live="polite"
                            aria-hidden={!selectMode}
                        >
                            {selectedIds.size} / {allEvents.length}
                        </span>
                    ) : selectMode ? (
                        <span
                            className="chip"
                            aria-live="polite"
                            style={{
                                padding: '4px 9px',
                                background: 'var(--secc)',
                                color: 'var(--onsecc)',
                            }}
                        >
                            {selectedIds.size} / {allEvents.length}
                        </span>
                    ) : null}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: embedded ? 5 : 6, flex: 'none', marginLeft: 'auto' }}>
                    {totalRecords > 0 ? (
                        <button
                            type="button"
                            onClick={selectMode ? exitSelectMode : enterSelectMode}
                            className={`btn t${embedded ? ' history-dock-select-btn' : ''}`}
                            data-m
                            style={{
                                ['--mo' as string]: '14px',
                                minWidth: 0,
                                height: embedded ? 30 : 36,
                                padding: embedded ? '0 9px' : '0 12px',
                                fontSize: embedded ? 11.5 : undefined,
                                gap: embedded ? 4 : undefined,
                            }}
                        >
                            <Icon icon={ListChecks} size={embedded ? 14 : 16} />
                            <span key={selectMode ? 'cancel' : 'select'} className="m3e-swap">
                                {selectMode ? t('btn.cancel') : t('timeline.select')}
                            </span>
                        </button>
                    ) : null}
                    {embedded ? (
                        <button
                            type="button"
                            className={`history-floating-add-btn history-dock-add-wrap${selectMode ? ' is-hidden' : ''}`}
                            onClick={() => setIsQuickAddOpen(true)}
                            aria-label={t('timeline.add_title')}
                            aria-hidden={selectMode}
                            tabIndex={selectMode ? -1 : 0}
                        >
                            <Icon icon={Plus} size={14} />
                            <span>{t('btn.add')}</span>
                        </button>
                    ) : !selectMode ? (
                        <button
                            type="button"
                            className="history-floating-add-btn"
                            onClick={() => setIsQuickAddOpen(true)}
                            aria-label={t('timeline.add_title')}
                        >
                            <Icon icon={Plus} size={16} />
                            <span>{t('timeline.add_title')}</span>
                        </button>
                    ) : null}
                </div>
            </div>
            {embedded ? (
                <div className={`history-dock-modes${selectMode ? ' is-select' : ''}`}>
                    <div
                        className="history-dock-collapse is-select"
                        aria-hidden={!selectMode}
                        inert={!selectMode}
                    >
                        <div className="history-dock-collapse-inner">
                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
                                <button
                                    type="button"
                                    onClick={toggleSelectAll}
                                    className="btn t"
                                    data-m
                                    tabIndex={selectMode ? 0 : -1}
                                    style={{ ['--mo' as string]: '14px', width: '100%', height: 34, padding: '0 10px', fontSize: 12, gap: 5, justifyContent: 'center' }}
                                >
                                    <Icon icon={ListChecks} size={15} />
                                    <span>{t('timeline.select_all')}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleDeleteSelected}
                                    disabled={selectedIds.size === 0}
                                    className="btn"
                                    data-m
                                    tabIndex={selectMode ? 0 : -1}
                                    style={{
                                        ['--mo' as string]: '14px',
                                        width: '100%',
                                        height: 34,
                                        padding: '0 10px',
                                        fontSize: 12,
                                        gap: 5,
                                        justifyContent: 'center',
                                        background: selectedIds.size > 0 ? 'var(--errc)' : undefined,
                                        color: selectedIds.size > 0 ? 'var(--onerrc)' : undefined,
                                        opacity: selectedIds.size === 0 ? 0.5 : 1,
                                    }}
                                >
                                    <Icon icon={Trash2} size={15} />
                                    <span>{t('btn.delete')}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                    <div
                        className="history-dock-collapse is-filters"
                        aria-hidden={selectMode}
                        inert={selectMode}
                    >
                        <div className="history-dock-collapse-inner">
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                <div className="cg" style={{ marginTop: 0 }}>
                                    {(isTransmasc
                                        ? [
                                            { value: 'all' as const, label: t('chart.range_all') },
                                            { value: 't' as const, label: t('m3e.cat.hrt_ftm') },
                                            { value: 'cycle' as const, label: t('m3e.cat.cycle') },
                                        ]
                                        : [
                                            { value: 'all' as const, label: t('chart.range_all') },
                                            { value: 'e2' as const, label: t('m3e.cat.hrt_mtf') },
                                            { value: 'aa' as const, label: t('m3e.cat.aa') },
                                        ]).map(option => (
                                        <button type="button" key={option.value} tabIndex={selectMode ? -1 : 0} className={filter === option.value ? 'on' : ''} onClick={() => setFilter(option.value)}>
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                                {!isDesktop && (
                                    <>
                                        <div className="cg history-dock-range" style={{ marginTop: 0 }}>
                                            {(['all', '7d', '30d', 'custom'] as RangePreset[]).map(id => (
                                                <button
                                                    type="button"
                                                    key={id}
                                                    tabIndex={selectMode ? -1 : 0}
                                                    className={rangePreset === id ? 'on' : ''}
                                                    onClick={() => applyRangePreset(id)}
                                                >
                                                    {id === 'all' ? t('chart.range_all') : t(`timeline.filter_short.${id}`)}
                                                </button>
                                            ))}
                                        </div>
                                        {rangePreset === 'custom' ? (
                                            <div className="cg history-dock-range-custom" style={{ marginTop: 0 }}>
                                                {(['from', 'to'] as const).map(end => (
                                                    <button
                                                        type="button"
                                                        key={end}
                                                        tabIndex={selectMode ? -1 : 0}
                                                        onClick={() => setRangeEditor(end)}
                                                    >
                                                        {(end === 'from' ? rangeFrom : rangeTo)
                                                            ?? (end === 'from' ? t('timeline.filter_from') : t('timeline.filter_to'))}
                                                    </button>
                                                ))}
                                            </div>
                                        ) : null}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            ) : (
                <>
                    {selectMode && !isDesktop ? (
                        <div className="history-dock-select" role="toolbar" aria-label={t('timeline.select')}>
                            <button type="button" className="btn t" onClick={toggleSelectAll} disabled={allEvents.length === 0}>
                                <Icon icon={ListChecks} size={16} />
                                {t('timeline.select_all')}
                            </button>
                            <button type="button" className="btn t danger" onClick={handleDeleteSelected} disabled={selectedIds.size === 0}>
                                <Icon icon={Trash2} size={16} />
                                {t('btn.delete')}
                            </button>
                        </div>
                    ) : null}
                    <div className="cg history-dock-type" style={{ marginTop: 0 }}>
                        {(isTransmasc
                            ? [
                                { value: 'all' as const, label: t('chart.range_all') },
                                { value: 't' as const, label: t('m3e.cat.hrt_ftm') },
                                { value: 'cycle' as const, label: t('m3e.cat.cycle') },
                            ]
                            : [
                                { value: 'all' as const, label: t('chart.range_all') },
                                { value: 'e2' as const, label: t('m3e.cat.hrt_mtf') },
                                { value: 'aa' as const, label: t('m3e.cat.aa') },
                            ]).map(option => (
                            <button type="button" key={option.value} className={filter === option.value ? 'on' : ''} onClick={() => setFilter(option.value)}>
                                {option.label}
                            </button>
                        ))}
                    </div>
                    <div className="cg history-dock-range" style={{ marginTop: 0 }}>
                        {(['all', '7d', '30d', 'custom'] as RangePreset[]).map(id => (
                            <button
                                type="button"
                                key={id}
                                className={rangePreset === id ? 'on' : ''}
                                onClick={() => applyRangePreset(id)}
                            >
                                {presetLabel(id)}
                            </button>
                        ))}
                    </div>
                    {rangePreset === 'custom' ? (
                        <div className="cg history-dock-range-custom" style={{ marginTop: 0 }}>
                            {(['from', 'to'] as const).map(end => (
                                <button
                                    type="button"
                                    key={end}
                                    onClick={() => setRangeEditor(end)}
                                >
                                    {(end === 'from' ? rangeFrom : rangeTo)
                                        ?? (end === 'from' ? t('timeline.filter_from') : t('timeline.filter_to'))}
                                </button>
                            ))}
                        </div>
                    ) : null}
                </>
            )}
        </div>
    );

    return (
        <div className={`pg on long relative history-page${embedded ? ' is-embedded' : ''}`} id={embedded ? undefined : 'p1'} ref={rootRef}>
            {!isDesktop && !embedded && typeof document !== 'undefined' && createPortal(summaryCard, document.body)}
            {embedded ? summaryCard : null}
            <FullScreenSheet bare open={isQuickAddOpen} onClose={() => setIsQuickAddOpen(false)} onReopen={() => setIsQuickAddOpen(true)} title={t('timeline.add_title')}>
                <DoseForm
                    key={isQuickAddOpen ? 'open' : 'closed'}
                    eventToEdit={null}
                    onSave={handleQuickSave}
                    onCancel={() => setIsQuickAddOpen(false)}
                    onDelete={() => { }}
                    templates={doseTemplates}
                    onSaveTemplate={onSaveTemplate}
                    onDeleteTemplate={onDeleteTemplate}
                    events={allRecords}
                    gelAdvanced={gelAdvanced}
                />
            </FullScreenSheet>

            <FullScreenSheet bare open={!!editingEvent} onClose={() => setEditingId(null)} onReopen={() => setEditingId(sheetEvent?.id ?? null)} title={t('modal.dose.edit_title')}>
                {sheetEvent && (
                    <DoseForm
                        key={sheetEvent.id}
                        eventToEdit={sheetEvent}
                        onSave={(e) => { onSaveEvent(e); setEditingId(null); }}
                        onCancel={() => setEditingId(null)}
                        onDelete={(id) => { onDeleteEvent(id); setEditingId(null); }}
                        templates={doseTemplates}
                        onSaveTemplate={onSaveTemplate}
                        onDeleteTemplate={onDeleteTemplate}
                        events={allRecords}
                        gelAdvanced={gelAdvanced}
                    />
                )}
            </FullScreenSheet>

            <TimePage
                open={rangeEditor !== null}
                mode="date"
                title={t('timeline.filter_title')}
                showRestoreNow={false}
                initialDate={fromYmd((rangeEditor === 'to' ? rangeTo : rangeFrom) ?? '')}
                onClose={() => setRangeEditor(null)}
                onConfirm={picked => {
                    const day = toYmd(picked);
                    if (rangeEditor === 'to') setRangeTo(day); else setRangeFrom(day);
                    setRangeEditor(null);
                }}
            />

            {isDesktop ? <h1 className="history-page-title">{t('nav.history')}</h1> : null}

            <div className="d-grid records-grid">
                <div className="d-col history-side-panel">
                    {isDesktop && (
                        <div className="card history-template-card">
                            <div className="history-template-head">
                                <span>{t('timeline.templates_title')}</span>
                                {doseTemplates.length > 0 && (
                                    <span className="history-template-count">{doseTemplates.length}</span>
                                )}
                            </div>
                            {doseTemplates.length === 0 ? (
                                <div className="history-template-empty">
                                    <span>{t('timeline.templates_empty')}</span>
                                </div>
                            ) : (
                                <div className="history-template-list">
                                    {doseTemplates.map(template => {
                                        const routeIcon = HISTORY_ROUTE_ICON_ID[template.route] ?? 'pill';
                                        const amount = template.route === Route.patchRemove
                                            ? null
                                            : template.extras?.[ExtraKey.releaseRateUGPerDay]
                                                ? `${template.extras[ExtraKey.releaseRateUGPerDay]} µg/d`
                                                : `${template.doseMG} mg`;
                                        return (
                                            <button
                                                key={template.id}
                                                type="button"
                                                className="history-template-item tap"
                                                onClick={() => {
                                                    const ev = templateToEvent(template, uuidv4(), Date.now() / 3600000);
                                                    onSaveEvent(ev);
                                                }}
                                            >
                                                <span className="history-template-item-main">
                                                    <span className="history-template-icon" aria-hidden="true">
                                                        <SpriteIcon id={routeIcon} />
                                                    </span>
                                                    <span className="history-template-name">{template.name}</span>
                                                </span>
                                                {amount && <span className="history-template-dose">{amount}</span>}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                    {isDesktop ? summaryCard : null}
                    {showBackupBanner ? (
                        <div
                            className="card"
                            role="status"
                            style={{
                                background: 'var(--warnc)',
                                color: 'var(--onterc)',
                                padding: '10px 12px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                            }}
                        >
                            <p className="sub" style={{ margin: 0, color: 'inherit', lineHeight: 1.45 }}>
                                {t('timeline.backup_warning')}
                            </p>
                            <button
                                type="button"
                                className="icon-del"
                                onClick={() => {
                                    backupBannerDismissedInSession = true;
                                    setBackupBannerDismissed(true);
                                }}
                                aria-label={t('btn.close')}
                                style={{ color: 'inherit', width: 32, height: 32 }}
                            >
                                <SpriteIcon id="x" />
                            </button>
                        </div>
                    ) : null}
                </div>

                <div className="d-col" ref={setRightScrollEl} style={{ minWidth: 0 }}>
                    {groups.length === 0 ? (
                        <div className="card">
                            <div className="empty" style={{ padding: '36px 0' }}>
                                <BloodVial level={0} mode={isTransmasc ? 'transmasc' : 'transfem'} size={64} />
                                <p style={{ marginTop: 10 }}>{t('timeline.empty')}</p>
                            </div>
                        </div>
                    ) : (
                        <GroupedVirtuoso
                            key={embedded ? 'emb' : isDesktop ? 'desk' : 'mob'}
                            customScrollParent={listScrollParent ?? undefined}
                            components={VIRTUOSO_COMPONENTS}
                            groupCounts={groups.map(g => g.events.length)}
                            groupContent={(index) => (
                                /* The date label is a group header, and Virtuoso measures
                                   its offsetHeight — which excludes margins. A margin here
                                   made the header's painted box overlap the first row by
                                   ~10px, flattening its top corners ("顶端被削平").
                                   Padding is part of the measured height, so the gap is
                                   inside the header instead. */
                                <div
                                    className="lab"
                                    style={{ background: 'var(--bg)', margin: 0, padding: index === 0 ? '4px 8px 4px' : '10px 8px 4px' }}
                                >
                                    {groups[index].label}
                                </div>
                            )}
                            itemContent={(index) => {
                                const ev = allEvents[index];
                                if (!ev) return null;
                                const isFirst = bounds.first.has(index);
                                const isLast = bounds.last.has(index);
                                const radius = isFirst && isLast
                                    ? '26px'
                                    : isFirst
                                        ? '26px 26px 8px 8px'
                                        : isLast
                                            ? '8px 8px 26px 26px'
                                            : '8px';
                                return (
                                    <MemoHistoryRow
                                        ev={ev}
                                        zone={zone}
                                        isSelected={selectedIds.has(ev.id)}
                                        isFuture={ev.timeH > nowH}
                                        doseDayCutoff={doseDayCutoff}
                                        selectMode={selectMode}
                                        radius={radius}
                                        t={t}
                                        onToggle={toggleRow}
                                    />
                                );
                            }}
                            className="relative"
                        />
                    )}
                </div>
            </div>

            {!onToolbarChange && !embedded ? (
                <FloatingToolbar open={selectMode} label={t('timeline.select')}>
                    <FloatingToolbarAction icon={<Icon icon={ListChecks} size={17} />} label={t('timeline.select_all')} onClick={toggleSelectAll} />
                    <FloatingToolbarAction icon={<Icon icon={Trash2} size={17} />} label={t('btn.delete')} onClick={handleDeleteSelected} disabled={selectedIds.size === 0} />
                </FloatingToolbar>
            ) : null}
        </div>
    );
};

export default History;

