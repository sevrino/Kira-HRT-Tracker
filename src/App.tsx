import { useDeviceTimeZone } from './hooks/useDeviceTimeZone';
import { reportDeviceTimezone } from './services/coreSync';
import { migrateLocalPlanAnchors } from './utils/medPlan/medPlan';
import { deviceTimeContext } from '../shared/timezone';
import { useCallback, useState, useEffect, useMemo, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { SvgDefs } from './ui/SvgDefs';
import { PrototypeShell, type ShellFab } from './ui/PrototypeShell';
import { useViewportMode } from './ui/useViewportMode';
import { useFoldPosture } from './ui/useFoldPosture';
import { usePressMorph } from './ui/usePressMorph';
import { useTranslation, LanguageProvider } from './contexts/LanguageContext';
import { useDialog, DialogProvider } from './contexts/DialogContext';
import { HRTModeProvider, useHRTMode } from './contexts/HRTModeContext';
import ErrorBoundary from './components/ErrorBoundary';
import { APP_VERSION, AppTheme, ChartStyle, KeyColor, LandscapeNavSide, normalizeChartStyle, normalizeKeyColor } from './constants';
import { applyMaterialTheme } from './utils/materialTheme';
import { DoseEvent } from '../logic';
import type { Lang } from './i18n/types';
import { useAppData } from './hooks/useAppData';
import { useBackupImportExport } from './hooks/useBackupImportExport';
import { useAppNavigation, isViewKey, ViewKey } from './hooks/useAppNavigation';
import { useLiveShareSync } from './hooks/useLiveShareSync';
import { useCoreSync } from './hooks/useCoreSync';
import { onAppSettingsApplied } from './utils/appSettings';
import { get as secureGet, set as secureSet, consumeMissingKeyRecovery, rememberOwnerUsername } from './utils/security/secureStore';
import { setAuthLandingIntent, takeAuthLandingIntent } from './utils/authLandingIntent';

import { createPortal } from 'react-dom';
import WeightEditorModal from './components/WeightEditorModal';
import DoseFormModal, { type DoseTemplate } from './components/DoseFormModal';
import Icon from './components/Icon';
import { Activity, Bookmark, CalendarDays, Clock3, Database, Gauge, Globe, HardDrive, Info, Palette, Plus, Scan, SettingsIcon, Share2, Shield, Trash2, Upload, UserCircle } from './icons';
import { Icon as SpriteIcon } from './ui/SvgDefs';
import { AdaptiveSheet, ConnectedButtonGroup, Snackbar } from './ui/proto';
import Switch from './components/Switch';
import ExportSection from './components/ExportSection';
import ImportSection from './components/ImportSection';
import MedPlanSettings from './components/MedPlanSettings';
import { activePatches, patchRemovalEvent, readMedPlans, writeMedPlans, planQuickEntries, plansForMode, planStatuses, MED_PLAN_CHANGED_EVENT } from './utils/medPlan/medPlan';
import { templateToEvent } from './utils/templateToEvent';
import { getShareCopy } from './i18n/share';
import PasswordInputModal from './components/PasswordInputModal';
import DisclaimerModal from './components/DisclaimerModal';
import CoreAuthModal from './components/CoreAuthModal';
import { useCoreSession, CoreSessionProvider } from './hooks/useCoreSession';

// Pages
import Home, { type QuickDoseAction } from './pages/Home';
import History from './pages/History';
import Lab from './pages/Lab';
import CalibrationSettings from './pages/CalibrationSettings';
import Settings, { resetSettingsView } from './pages/Settings';
import Account from './pages/Account';
import CoreAccountSettings from './pages/CoreAccountSettings';
import UpdateNotice from './components/UpdateNotice';
import AnnouncementSheet from './components/AnnouncementSheet';
import BindCredentials from './pages/BindCredentials';
import OAuthLanding from './pages/OAuthLanding';
import PKParamsPage from './pages/PKParams';
import LanguageSettings from './pages/LanguageSettings';
import AppearanceSettings from './pages/AppearanceSettings';
import WeightSettings from './pages/WeightSettings';
import ExportSettings from './pages/ExportSettings';
import ImportSettings from './pages/ImportSettings';
import LicenceSettings from './pages/LicenceSettings';
import DonateSettings from './pages/DonateSettings';
import SupportersList from './pages/SupportersList';
import McpSettings from './pages/McpSettings';
import PublicShare from './pages/PublicShare';
import ShareSettings from './pages/ShareSettings';
import Onboarding, { markOnboardingSeen, shouldShowOnboarding } from './pages/Onboarding';
import HrtMilestoneEffect from './components/HrtMilestoneEffect';
import { armMilestone, clearArmedMilestone, type MilestoneNotice } from './utils/hrtMilestone';
import SplashScreen from './components/SplashScreen';
import { isNativeApp } from './utils/native/platform';
import {
    migrateOldRemindersToPlans,
    reschedulePlanNotifications,
    startPlanWebNotifications,
    registerDoseSource,
    setPlanNotificationLanguage,
    maybePromptExactAlarms,
} from './utils/medPlan/medPlanNotify';
import { installNativeBack, useBackHandler } from './utils/native/nativeBack';
import { installNativeLinkInterceptor } from './utils/native/externalLinks';
import { DoseFormPrewarm } from './ui/DoseFormPrewarm';
import { retryPendingPushUnregister, syncPushRegistration } from './utils/native/pushRegister';
import { isPlanNotificationGranted } from './utils/medPlan/medPlanNotify';

const QUICK_ROUTE_ICON_ID: Record<string, string> = {
    oral: 'pill',
    sublingual: 'tongue',
    gel: 'gel',
    injection: 'syr',
    patchApply: 'patch',
    patchRemove: 'peel',
};

const AppContent = () => {
    const { t, lang, setLang } = useTranslation();
    const { showDialog } = useDialog();
    const { mode, setMode } = useHRTMode();

    // The prototype's two shells (compact bottom bar / horizontal landscape header)
    // and its press morph are document-level behaviours, so they are installed
    // once here rather than in each screen.
    useViewportMode();
    useFoldPosture();
    usePressMorph();

    /**
     * The Application Core session — the only one there is.
     *
     * It holds the key to the records and identifies the account the data layer
     * below is scoped to.
     */
    const coreSession = useCoreSession();

    /**
     * What a provider landing asked for, read once during this first render.
     *
     * State rather than an effect, and read *before* the hooks that consume it, for two
     * reasons: an effect applies the navigation after the first paint, so the user would
     * see Home flash and then Account, and it made correctness depend on declaration
     * order — the effect sat above `setPrefillUsername` and `handleViewChange`.
     *
     * `takeAuthLandingIntent` clears the key as it reads it, so a later manual reload does
     * not drag the user back to the Account tab.
     */
    const [landingIntent] = useState(() => takeAuthLandingIntent());

    const [isCoreAuthOpen, setIsCoreAuthOpen] = useState(false);
    const [prefillUsername, setPrefillUsername] = useState(landingIntent?.username ?? '');
    /**
     * Set when the account page offers the binding screen before the server has refused
     * anything. The mandatory case needs no flag: it comes from the record store itself.
     */
    const [bindRequested, setBindRequested] = useState(false);

    /**
     * Bumped when the binding screen reports success.
     *
     * A bind that returns OK is itself the proof the server now has the credential, and
     * that is a fact this screen knows and the sync engine does not: the sync may be
     * skipped, coalesced, or still running when the promise resolves. Counting the
     * confirmations lets the gate below stop depending on a sync it cannot observe —
     * one bump is enough to leave the screen, and `accountIncomplete` is only consulted
     * before that ever happens.
     */
    const [bindConfirmations, setBindConfirmations] = useState(0);

    // Use Custom Hooks
    const {
        events,
        weight, setWeight,
        labResults,
        doseTemplates,
        simulation,
        calibrationFn,
        calibrationOffsetFn,
        calibrationMethod, setCalibrationMethod,
        calibrationHistoryMode, setCalibrationHistoryMode,
        calibrationRouteIsolation, setCalibrationRouteIsolation,
        aaChartMode, setAaChartMode,
        doseDayCutoff, setDoseDayCutoff,
        hrtStartDate, setHrtStartDate,
        recheckIntervals, setRecheckIntervals,
        ocrModelTier, setOcrModelTier,
        gelAdvanced, setGelAdvanced,
        pendingMilestone,
        calibration,
        calibrateFor,
        currentLevel,
        currentT,
        currentStatus,
        dosePeaks,
        currentTime,
        groupedEvents,
        addEvent, updateEvent, deleteEvent, deleteEvents, clearAllEvents,
        addLabResult, updateLabResult, deleteLabResult, clearLabResults,
        journal, addJournalEntry, updateJournalEntry, deleteJournalEntry,
        dismissedRechecks, dismissRecheck,
        addTemplate, deleteTemplate,
        addQuickDose, deleteQuickDose,
        quickDoses,
        pkParams, setPkParams, clearPkParams,
        medPlan,
        inactiveImportRevision,
        mergeImportedData,
        countInvalidImport,
        countRepairableImport,
        sanitizeImportForOverwrite,
        buildExportPayload,
        applySyncedState,
        scope,
        readyScope,
    } = useAppData(showDialog, coreSession.user?.userId ?? null);

    const safeAreaBridge = (window as unknown as {
        HrtSafeArea?: { hasNativeSplash?: () => boolean; notifySplashReady?: () => void };
    }).HrtSafeArea;
    const nativeSplash = Boolean(safeAreaBridge?.hasNativeSplash?.());

    // The locked cold start plays the splash in index.tsx, before App may mount;
    // the flag keeps this overlay from replaying it on top of the unlock hand-over.
    // On Android, HrtSplashOverlay owns the entire fill + GPU cross-dissolve natively
    // over the already-opaque WebView, so WebView skips any duplicate fade/scale transition.
    const [splashDone, setSplashDone] = useState(
        () => !isNativeApp() || nativeSplash || Boolean((window as unknown as { __HRT_SPLASH_DONE__?: boolean }).__HRT_SPLASH_DONE__),
    );
    const [appRevealed, setAppRevealed] = useState(splashDone);
    const [settingsResetTick, setSettingsResetTick] = useState(0);

    useEffect(() => {
        if (splashDone) document.getElementById('boot-splash')?.remove();
    }, [splashDone]);

    useEffect(() => {
        if (!nativeSplash) return;
        const raf = window.requestAnimationFrame(() => {
            safeAreaBridge?.notifySplashReady?.();
        });
        return () => window.cancelAnimationFrame(raf);
    }, [nativeSplash, safeAreaBridge]);

    // The medication-plan notifier reads today's doses through a getter, not a
    // captured array: the interval registered here must see every re-render's
    // events, so a ref carries the live value across its 60-second ticks.
    const eventsRef = useRef(events);
    eventsRef.current = events;
    /**
     * Tell the reader when this launch had to replace a record key it could not find.
     *
     * `initSecureStore` used to throw in that situation and the app never mounted —
     * a grey screen with nothing on it. It now boots under a new key, and the cost of
     * that recovery is that the records on this device read as empty: the old
     * ciphertext is still in localStorage, sealed under a key that only ever existed
     * in the previous phone's Keystore. Silence here would look exactly like "the app
     * lost my data", which is the impression the grey screen already gave.
     *
     * Read once, at mount: the flag is about this launch, and a later render must not
     * re-raise the dialog after the reader dismissed it.
     */
    useEffect(() => {
        if (!consumeMissingKeyRecovery()) return;
        showDialog('alert', t('boot.key_lost'));
        // Runs once by design — `consumeMissingKeyRecovery` is destructive.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        registerDoseSource(() => eventsRef.current);
        migrateOldRemindersToPlans();
        migrateLocalPlanAnchors(deviceTimeContext());
        void reschedulePlanNotifications().catch(e => console.error('[med-plan] reschedule failed', e));
        startPlanWebNotifications();
        // Users who enabled reminders before the exact-alarm gate existed still run
        // on inexact alarms; ask once per device, on open, while reminders are on.
        void maybePromptExactAlarms({ onceOnly: true }).catch(() => undefined);
        const refresh = () => {
            if (document.visibilityState === 'visible') {
                migrateLocalPlanAnchors(deviceTimeContext());
                void reschedulePlanNotifications().catch(e => console.error('[med-plan] reschedule failed', e));
            }
        };
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('focus', refresh);
        window.addEventListener('hrt-timezone-changed', refresh);
        window.addEventListener('hrt-mode-changed', refresh);
        return () => {
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('hrt-timezone-changed', refresh);
            window.removeEventListener('hrt-mode-changed', refresh);
        };
    }, []);

    const deviceZone = useDeviceTimeZone();
    const authTokenForZone = coreSession.token;
    useEffect(() => {
        if (!authTokenForZone) return;
        const report = () => void reportDeviceTimezone(authTokenForZone, deviceZone).catch(() => undefined);
        report();
        window.addEventListener('online', report);
        return () => window.removeEventListener('online', report);
    }, [authTokenForZone, deviceZone]);
    // Keep the device's FCM token bound to the signed-in account, so a catch-up
    // nudge can reach it. Runs when the account changes: FCM rotates the token
    // rarely, so re-registering is cheap and a missing token (first launch,
    // rotation) is the case that matters. Both transports bind here — native via the
    // Android bridge, web via the Firebase SDK; `syncPushRegistration` is a no-op
    // when notifications are not granted or web push is unconfigured.
    // Replayed regardless of the current session: the record carries the token from
    // the sign-out that failed, so it is the only way that request ever gets made.
    useEffect(() => {
        void retryPendingPushUnregister().catch(() => undefined);
    }, []);

    useEffect(() => {
        if (!coreSession.token) return;
        const refreshRegistration = () => {
            if (document.visibilityState !== 'visible') return;
            void isPlanNotificationGranted()
                .then(granted => granted ? syncPushRegistration(coreSession.token as string) : undefined)
                .catch(() => undefined);
        };
        refreshRegistration();
        document.addEventListener('visibilitychange', refreshRegistration);
        window.addEventListener('hrt-timezone-changed', refreshRegistration);
        return () => {
            document.removeEventListener('visibilitychange', refreshRegistration);
            window.removeEventListener('hrt-timezone-changed', refreshRegistration);
        };
    }, [coreSession.token]);

    /**
     * Re-arm the reminders when the account changes.
     *
     * The plan is per-account now (see `useAppData`), so the previous account's
     * scheduled rings are wrong the moment someone else signs in — they would fire
     * with that account's drug name. This cancels everything this device scheduled
     * and rebuilds from the current account's plans; permission is not requested
     * here, so a switch never raises a prompt on its own.
     */
    const planOwnerRef = useRef<string | null>(null);
    useEffect(() => {
        const owner = coreSession.user?.userId ?? null;
        if (planOwnerRef.current === owner) return;
        planOwnerRef.current = owner;
        void reschedulePlanNotifications().catch(() => undefined);
    }, [coreSession.user?.userId]);

    /**
     * A plan that arrives from another device (cloud sync) must arm the native
     * scheduler. The web transport re-reads plans on every 60-second tick, so it
     * picks the change up by itself; the native transport only reschedules on an
     * explicit event, and without this a plan created on the web never rang on the
     * phone until the app was relaunched or a local edit happened.
     */
    useEffect(() => {
        if (!isNativeApp()) return;
        void reschedulePlanNotifications().catch(e => console.error('[med-plan] reschedule after plan change failed', e));
    }, [medPlan]);

    // Notifications that draw outside React (a scheduled native ring, an FCM nudge
    // the OS hands to the native service or the worker) must follow the app's
    // language setting. Bind the translator and push the resolved fallbacks to each
    // transport, then re-schedule the native reminders so any already-queued ones
    // pick up the new language rather than firing in the old one.
    //
    // Keyed on the resolved strings, not on `lang`: on a cold start in a
    // non-Chinese language the pack is still downloading, so the first render's `t`
    // answers from the `zh` fallback — a `[lang]` effect would push Chinese and never
    // correct itself, because `lang` does not change when the pack lands (the context
    // repaints instead). Watching the values re-pushes when the real pack arrives.
    const notifFallbackSig = useRef('');
    useEffect(() => {
        const sig = `${t('plan.notify_title')}\u0000${t('plan.notify_body')}`;
        if (sig === notifFallbackSig.current) return;
        notifFallbackSig.current = sig;
        setPlanNotificationLanguage(t);
        void reschedulePlanNotifications().catch(() => undefined);
    });

    // A confirmed bind belongs to the account that made it. Reset when the signed-in
    // user changes (or is signed out), so the next account is not waved past a gate it
    // has its own reason to answer.
    const boundForRef = useRef<string | null>(null);
    useEffect(() => {
        const id = coreSession.user?.userId ?? null;
        if (boundForRef.current !== id) {
            boundForRef.current = id;
            setBindConfirmations(0);
            setBindRequested(false);
        }
    }, [coreSession.user?.userId]);

    const queryView = new URLSearchParams(window.location.search).get('view');
    const initialView: ViewKey = landingIntent?.view || (isViewKey(queryView) ? queryView : 'home');
    const {
        currentView,
        transitionDirection,
        handleViewChange,
        mainScrollRef,
        navItems,
    } = useAppNavigation(initialView);

    const [isFoldSplit, setIsFoldSplit] = useState(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return false;
        return window.matchMedia('(min-width: 560px) and (max-width: 1023px) and (min-height: 561px) and (min-aspect-ratio: 7/10)').matches;
    });
    useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return;
        const mql = window.matchMedia('(min-width: 560px) and (max-width: 1023px) and (min-height: 561px) and (min-aspect-ratio: 7/10)');
        const onChange = (e: MediaQueryListEvent) => setIsFoldSplit(e.matches);
        setIsFoldSplit(mql.matches);
        mql.addEventListener('change', onChange);
        return () => mql.removeEventListener('change', onChange);
    }, []);
    useEffect(() => {
        if (isFoldSplit && currentView === 'history') {
            handleViewChange('home');
        }
    }, [isFoldSplit, currentView, handleViewChange]);
    const visibleNavItems = isFoldSplit ? navItems.filter(item => item.id !== 'history') : navItems;


    // --- Local UI State (Modals & Forms) ---
    const [isWeightModalOpen, setIsWeightModalOpen] = useState(false);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingEvent, setEditingEvent] = useState<DoseEvent | null>(null);
    const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
    const [historyToolbar, setHistoryToolbar] = useState<ShellFab['toolbar']>(undefined);
    const [isQuickAddLabOpen, setIsQuickAddLabOpen] = useState(false);
    const [quickDoseActions, setQuickDoseActions] = useState<QuickDoseAction[]>([]);
    const [quickDoseBarOpen, setQuickDoseBarOpen] = useState(false);
    const closeQuickDoseBar = useCallback(() => setQuickDoseBarOpen(false), []);
    const [importReturnView, setImportReturnView] = useState<'home' | 'settings'>('settings');
    // The checkup FAB's scan entry opens a full-screen scanner page. Manual add
    // and scan are siblings, not one form with a scan panel inside it.
    const [isLabScanOpen, setIsLabScanOpen] = useState(false);
    // A form opened from the lab FAB must not survive a tab change: the flag is
    // shell state, so coming back to 体检 used to pop the add form unasked.
    useEffect(() => {
        if (currentView === 'lab') return;
        setIsQuickAddLabOpen(false);
        setIsLabScanOpen(false);
    }, [currentView]);
    const [isDisclaimerOpen, setIsDisclaimerOpen] = useState(false);

    // --- Auto-sync preference ---
    // Storage key kept from when this only ever uploaded, so an existing
    // preference carries over rather than silently resetting to on.
    const [autoSync, setAutoSync] = useState<boolean>(() =>
        secureGet('app-auto-backup') !== 'false'
    );

    // --- First run ---
    const [showOnboarding, setShowOnboarding] = useState(shouldShowOnboarding);
    // True when the intro was opened from Settings rather than shown on a first
    // run. A replay is a re-read, not a setup: it must not write back to the
    // account — chiefly the start-date step, where tapping the picker would
    // otherwise overwrite a real date the user set long ago.
    const [replayOnboarding, setReplayOnboarding] = useState(false);

    const [theme, setTheme] = useState<AppTheme>(() => {
        const saved = localStorage.getItem('app-theme');
        // Follow the OS by default: someone who has their phone in light mode all day
        // should not have to be told this app disagrees. A stored choice always wins,
        // and 'mono' is a value older builds wrote — it falls through to 'system'
        // rather than being honoured, since the palette is gone.
        return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
    });

    const [keyColor, setKeyColor] = useState<KeyColor>(() =>
        normalizeKeyColor(localStorage.getItem('app-key-color')),
    );

    // Personalization: how the chart draws the primary series. Same shape as theme
    // above — a storage key, an adoption on sync, and a normaliser for a value this
    // build may not know.
    const [chartStyle, setChartStyle] = useState<ChartStyle>(() =>
        normalizeChartStyle(secureGet('app-chart-style'))
    );
    // Whole numbers by default — "8" not "8.8". Opt in to the decimal place.
    const [readingDecimals, setReadingDecimals] = useState<boolean>(() =>
        secureGet('app-reading-decimals') === 'true'
    );
    // Whether the overview hides the anti-androgen reading. Off by default.
    const [hideAA, setHideAA] = useState<boolean>(() =>
        secureGet('app-hide-aa') === 'true'
    );
    const [showCpaChart, setShowCpaChart] = useState<boolean>(() =>
        secureGet('app-show-cpa-chart') !== 'false'
    );
    const [syncCpaCardToChart, setSyncCpaCardToChart] = useState<boolean>(() =>
        secureGet('app-cpa-sync-chart') === 'true'
    );
    const [showHomeNextDose, setShowHomeNextDose] = useState<boolean>(() =>
        secureGet('app-home-next-dose') !== 'false'
    );
    const [showHomeChart, setShowHomeChart] = useState<boolean>(() =>
        secureGet('app-home-chart') !== 'false'
    );
    const [showHomeRecentDoses, setShowHomeRecentDoses] = useState<boolean>(() =>
        secureGet('app-home-recent-doses') !== 'false'
    );
    const [landscapeNavSide, setLandscapeNavSide] = useState<LandscapeNavSide>(() =>
        secureGet('app-landscape-nav-side') === 'left' ? 'left' : 'right'
    );

    useEffect(() => {
        localStorage.setItem('app-key-color', keyColor);
    }, [keyColor]);

    useEffect(() => {
        if (coreSession.user?.userId && coreSession.user?.username) {
            rememberOwnerUsername(coreSession.user.userId, coreSession.user.username);
        }
    }, [coreSession.user?.userId, coreSession.user?.username]);

    useEffect(() => {
        secureSet('app-chart-style', chartStyle);
    }, [chartStyle]);

    useEffect(() => {
        secureSet('app-reading-decimals', String(readingDecimals));
    }, [readingDecimals]);

    useEffect(() => {
        secureSet('app-hide-aa', String(hideAA));
    }, [hideAA]);

    useEffect(() => {
        secureSet('app-show-cpa-chart', String(showCpaChart));
    }, [showCpaChart]);

    useEffect(() => {
        secureSet('app-cpa-sync-chart', String(syncCpaCardToChart));
    }, [syncCpaCardToChart]);

    useEffect(() => {
        secureSet('app-home-next-dose', String(showHomeNextDose));
    }, [showHomeNextDose]);

    useEffect(() => {
        secureSet('app-home-chart', String(showHomeChart));
    }, [showHomeChart]);

    useEffect(() => {
        secureSet('app-home-recent-doses', String(showHomeRecentDoses));
    }, [showHomeRecentDoses]);

    useEffect(() => {
        secureSet('app-landscape-nav-side', landscapeNavSide);
    }, [landscapeNavSide]);

    // Adopt theme and key colour when a sync brings the account's choices in.
    // Each value is validated against what this build understands before being
    // taken, so a payload from a newer version cannot set a theme it has no
    // palette for.
    useEffect(() => onAppSettingsApplied(() => {
        const savedTheme = localStorage.getItem('app-theme');
        if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') setTheme(savedTheme);
        setKeyColor(normalizeKeyColor(localStorage.getItem('app-key-color')));
        setChartStyle(normalizeChartStyle(secureGet('app-chart-style')));
        setReadingDecimals(secureGet('app-reading-decimals') === 'true');
        setHideAA(secureGet('app-hide-aa') === 'true');
        setShowHomeNextDose(secureGet('app-home-next-dose') !== 'false');
        setShowHomeChart(secureGet('app-home-chart') !== 'false');
        setShowHomeRecentDoses(secureGet('app-home-recent-doses') !== 'false');
    }), []);

    useEffect(() => {
        secureSet('app-auto-backup', String(autoSync));
    }, [autoSync]);

    // Two-way sync with the Application Core — the path that actually stores the
    // records.
    //
    // Gated on `coreSession.isSignedIn`: without a Core session there is no key
    // server-side, so a push would 401 — and, worse, a *pull* would silently do
    // nothing while looking like it worked. ANDed with the user's own preference:
    // the hook's `enabled` is documented as "the user's preference", and `autoSync`
    // is that preference — passing only the session left the Settings toggle
    // connected to nothing, so records kept syncing with it switched off.
    /**
     * The milestone this visit should celebrate, as `<days>:<cake|confetti>`.
     *
     * Splitting it here rather than in the account page is what puts the notice
     * *above* the shell's scroll container instead of inside a page: the banner is
     * a notice about the account, not a row of it, and it should still be up when
     * someone has scrolled the settings list. Which day is a milestone is
     * arithmetic (`milestoneFor`); "has this one been shown yet" is a stored fact,
     * and both are already answered by the data layer before this point.
     */
    const celebration = armMilestone(pendingMilestone);

    const notice: MilestoneNotice | null = celebration?.milestone ?? null;

    /**
     * Cleared once the notice has shown itself, so a later mount in the same
     * session does not replay it. Not on unmount — see the note on
     * `armMilestone` in src/utils/hrtMilestone.ts for why.
     */
    const onMilestoneDone = useCallback(() => {
        clearArmedMilestone();
    }, []);

    const coreSyncState = useCoreSync({
        token: coreSession.token,
        userId: coreSession.user?.userId ?? null,
        enabled: coreSession.isSignedIn && autoSync,
        ready: readyScope === scope,
        buildPayload: buildExportPayload,
        applyRemote: applySyncedState,
        events,
        labResults,
        doseTemplates,
        journal,
        quickDoses,
        weight,
        pkParams,
        medPlan,
        inactiveImportRevision,
        calibrationMethod,
        calibrationHistoryMode,
        calibrationRouteIsolation,
        aaChartMode,
        hrtStartDate,
        recheckIntervals,
        ocrModelTier,
        gelAdvanced,
        theme,
        keyColor,
        chartStyle,
        readingDecimals,
        hideAA,
        mode,
    });

    useLiveShareSync({
        authToken: coreSession.token,
        ready: readyScope === scope && (!coreSession.isSignedIn || coreSyncState.bootstrapped),
        mode,
        events,
        simulation,
        calibrationFn,
        calibrationOffsetFn,
    });

    useEffect(() => {
        localStorage.setItem('app-theme', theme);
        (window as unknown as { HrtSafeArea?: { setTheme?: (t: string) => void } }).HrtSafeArea?.setTheme?.(theme);
        const root = window.document.documentElement;

        const applyTheme = (isDark: boolean) => {
            root.classList.remove('light', 'dark');
            root.classList.add(isDark ? 'dark' : 'light');
            // The legacy layer switches on the class; `src/m3e.css` switches on
            // `:root[data-theme="light"]`. Without this the M3E tokens — and every
            // component styled from them, the snackbars among them — kept the dark
            // defaults in light mode.
            root.dataset.theme = isDark ? 'dark' : 'light';
            applyMaterialTheme(keyColor, isDark);
        };

        const resolveIsDark = () =>
            theme === 'system'
                ? window.matchMedia('(prefers-color-scheme: dark)').matches
                : theme === 'dark';

        const handleDynamicColorChange = () => {
            if (keyColor === 'dynamic') applyMaterialTheme(keyColor, resolveIsDark());
        };
        window.addEventListener('hrt-dynamic-color-change', handleDynamicColorChange);

        if (theme === 'system') {
            const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
            applyTheme(mediaQuery.matches);
            const handleChange = (e: MediaQueryListEvent) => applyTheme(e.matches);
            mediaQuery.addEventListener('change', handleChange);
            return () => {
                mediaQuery.removeEventListener('change', handleChange);
                window.removeEventListener('hrt-dynamic-color-change', handleDynamicColorChange);
            };
        } else {
            applyTheme(theme === 'dark');
            return () => {
                window.removeEventListener('hrt-dynamic-color-change', handleDynamicColorChange);
            };
        }
    }, [theme, keyColor]);

    // Names in their own script, because a reader picking between 日本語 and 한국어
    // recognises the one they read. Typed as `Lang` so a language added to the
    // packs cannot be left out of the picker, and a label cannot name a language
    // this build does not ship.
    const languageOptions = useMemo((): { value: Lang; label: string }[] => ([
        { value: 'zh', label: '简体中文' },
        { value: 'zh-TW', label: '正體中文' },
        { value: 'yue', label: '廣東話' },
        { value: 'en', label: 'English' },
        { value: 'ja', label: '日本語' },
        { value: 'ko', label: '한국어' },
        { value: 'tr', label: 'Türkçe' },
    ]), []);


    const {
        isPasswordInputOpen,
        setIsPasswordInputOpen,
        importReview,
        setImportReview,
        previewImport,
        restorePreviewFor,
        importEventsFromJson,
        handlePasswordSubmit,
        handleQuickExport,
        handleExportConfirm,
        hasBackupData,
    } = useBackupImportExport({
        mode,
        currentView,
        eventsCount: events.length,
        labResultsCount: labResults.length,
        t,
        showDialog,
        buildExportPayload,
        countInvalidImport,
        countRepairableImport,
        sanitizeImportForOverwrite,
        mergeImportedData,
        restoreToCloud: coreSyncState.restoreToCloud,
        previewRestore: coreSyncState.previewRestore,
    });

    // --- Modal Logic Wrappers ---

    useEffect(() => {
        // `isFormOpen` is handled by `ContainerTransform` itself (which skips
        // mutating `body.style.overflow` on mobile when `.phone` already clips
        // scrolling, avoiding a full-document style recalc on open/close).
        const shouldLock = isPasswordInputOpen || isWeightModalOpen || isDisclaimerOpen;
        if (!shouldLock) return;
        if (getComputedStyle(document.body).overflow === 'hidden') return;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = previous; };
    }, [isPasswordInputOpen, isWeightModalOpen, isDisclaimerOpen]);

    const handleCloseDoseForm = useCallback(() => setIsFormOpen(false), []);
    const handleReopenDoseForm = useCallback(() => setIsFormOpen(true), []);
    const handleSaveDoseForm = useCallback((e: DoseEvent) => {
        if (events.some(p => p.id === e.id)) updateEvent(e);
        else addEvent(e);
    }, [events, updateEvent, addEvent]);

    // Android system back closes the topmost overlay. Only the surfaces that are
    // *not* built on a modal primitive register here: `AdaptiveSheet` and
    // `ContainerTransform` register themselves from their own `open` prop, and a
    // second handler for the same surface is what used to make one gesture close
    // and reopen until back could dismiss nothing.
    useBackHandler(isPasswordInputOpen, () => { setIsPasswordInputOpen(false); return true; });
    useBackHandler(isWeightModalOpen, () => { setIsWeightModalOpen(false); return true; });

    // The overlay states above live one level up from the pages that render
    // them, so they survive a view switch — and a reader who navigates away from
    // an open sheet and comes back would find it still standing, unreachable by
    // back (its component unmounted with the page). Leaving a view closes what
    // was open on it. The FAB opens these states without navigating, so a plain
    // "open" cycle never runs this effect with a live sheet.
    useEffect(() => {
        setIsQuickAddOpen(false);
        setIsQuickAddLabOpen(false);
        setIsLabScanOpen(false);
        setIsFormOpen(false);
        setEditingEvent(null);
        setQuickDoseBarOpen(false);
    }, [currentView]);

    // Native shell wiring: system back dispatch and system-browser links.
    useEffect(() => installNativeBack(), []);
    useEffect(() => installNativeLinkInterceptor(), []);

    // Global Quick Panel state (fixed across all tabs)
    const isTransmasc = mode === 'transmasc';
    const shareCopy = useMemo(() => getShareCopy(lang), [lang]);
    const [quickPanelOpen, setQuickPanelOpen] = useState(false);
    const [isDataModalOpen, setIsDataModalOpen] = useState(false);
    const [isMedPlanModalOpen, setIsMedPlanModalOpen] = useState(false);
    const [medPlanAddRequestId, setMedPlanAddRequestId] = useState(0);
    const [quickSettingsCat, setQuickSettingsCat] = useState<'general' | 'algo' | 'reminders' | 'about' | 'storage' | 'aa' | 'dose_day' | null>(null);
    const [quickSettingsSubHeader, setQuickSettingsSubHeader] = useState<{ title: string; onBack: () => void } | null>(null);
    const [quickAppearanceOpen, setQuickAppearanceOpen] = useState(false);
    const [quickShareOpen, setQuickShareOpen] = useState(false);
    const [quickPKParamsOpen, setQuickPKParamsOpen] = useState(false);
    const [quickLanguageOpen, setQuickLanguageOpen] = useState(false);
    const [quickWeightOpen, setQuickWeightOpen] = useState(false);
    const [dataModalTab, setDataModalTab] = useState<'export' | 'import'>('export');
    const openDataModal = useCallback((tab: 'export' | 'import' = 'export') => {
        setDataModalTab(tab);
        setIsDataModalOpen(true);
    }, []);
    const [quickPanelUndo, setQuickPanelUndo] = useState<{ id: string; name: string } | null>(null);
    const [quickPlanRev, setQuickPlanRev] = useState(0);
    const quickPanelRef = useRef<HTMLElement | null>(null);
    const quickBackdropRef = useRef<HTMLDivElement | null>(null);
    const quickHintRef = useRef<HTMLSpanElement | null>(null);
    const quickDragRef = useRef<{ source: 'handle' | 'sheet'; pointerId: number; startY: number; startT: number; dragged: boolean } | null>(null);
    const quickSuppressClickRef = useRef(false);
    const closeQuickPanel = useCallback(() => setQuickPanelOpen(false), []);
    const renderQuickDrag = useCallback((offsetY: number, progress: number, updateHint = false) => {
        const panel = quickPanelRef.current;
        const backdrop = quickBackdropRef.current;
        const hint = updateHint ? quickHintRef.current : null;
        const clamped = Math.max(0, Math.min(1, progress));
        if (panel) {
            panel.style.transition = 'none';
            panel.style.visibility = 'visible';
            panel.style.opacity = String(Math.max(0.2, clamped));
            panel.style.transform = `translate3d(0, ${offsetY}px, 0)`;
        }
        if (backdrop) {
            backdrop.style.transition = 'none';
            backdrop.style.opacity = String(clamped);
        }
        if (hint) {
            hint.style.transition = 'none';
            hint.style.transform = `translate3d(0, ${Math.min(24, clamped * 28)}px, 0)`;
            hint.style.opacity = String(Math.max(0, 1 - clamped * 1.6));
        }
    }, []);
    const clearQuickPanelStyles = useCallback(() => {
        const panel = quickPanelRef.current;
        const backdrop = quickBackdropRef.current;
        if (panel) {
            panel.style.transition = '';
            panel.style.visibility = '';
            panel.style.opacity = '';
            panel.style.transform = '';
        }
        if (backdrop) {
            backdrop.style.transition = '';
            backdrop.style.opacity = '';
        }
    }, []);
    const clearQuickDrag = useCallback(() => {
        clearQuickPanelStyles();
        const hint = quickHintRef.current;
        if (hint) {
            hint.style.transition = '';
            hint.style.transform = '';
            hint.style.opacity = '';
        }
    }, [clearQuickPanelStyles]);
    useEffect(() => {
        clearQuickDrag();
    }, [quickPanelOpen, clearQuickDrag]);
    const onQuickHandleDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        quickDragRef.current = {
            source: 'handle',
            pointerId: e.pointerId,
            startY: e.clientY,
            startT: performance.now(),
            dragged: false,
        };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }, []);
    const onQuickHandleMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const d = quickDragRef.current;
        if (!d || d.source !== 'handle' || d.pointerId !== e.pointerId) return;
        const dy = e.clientY - d.startY;
        if (!d.dragged && Math.abs(dy) >= 6) {
            d.dragged = true;
        }
        if (!d.dragged || quickPanelOpen) return;
        const panelH = quickPanelRef.current?.offsetHeight || 220;
        if (dy > 0) {
            const offsetY = dy <= panelH ? -panelH + dy : Math.min(14, (dy - panelH) * 0.14);
            renderQuickDrag(offsetY, Math.min(1, dy / panelH), true);
        } else {
            clearQuickDrag();
        }
    }, [quickPanelOpen, renderQuickDrag, clearQuickDrag]);
    const onQuickHandleUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const d = quickDragRef.current;
        quickDragRef.current = null;
        if (!d || d.source !== 'handle' || d.pointerId !== e.pointerId) return;
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        if (!d.dragged) {
            setQuickPanelOpen(open => !open);
            return;
        }
        const dy = e.clientY - d.startY;
        const dt = Math.max(1, performance.now() - d.startT);
        const velocity = Math.abs(dy) / dt;
        const panelH = quickPanelRef.current?.offsetHeight || 220;
        const shouldOpen = dy > 0 && (dy >= Math.min(48, panelH * 0.22) || (velocity >= 0.28 && dy >= 16));
        if (shouldOpen) {
            clearQuickPanelStyles();
            setQuickPanelOpen(true);
            return;
        }
        clearQuickDrag();
        if (dy < 0) {
            setQuickPanelOpen(false);
        }
    }, [clearQuickDrag, clearQuickPanelStyles]);
    const onQuickHandleCancel = useCallback(() => {
        quickDragRef.current = null;
        clearQuickDrag();
    }, [clearQuickDrag]);
    const onQuickSheetDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
        if (!quickPanelOpen) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const target = e.target as HTMLElement | null;
        if (target && target.closest('input, textarea, select')) return;
        quickSuppressClickRef.current = false;
        quickDragRef.current = {
            source: 'sheet',
            pointerId: e.pointerId,
            startY: e.clientY,
            startT: performance.now(),
            dragged: false,
        };
    }, [quickPanelOpen]);
    const onQuickSheetMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
        const d = quickDragRef.current;
        if (!d || d.source !== 'sheet' || d.pointerId !== e.pointerId) return;
        const dy = e.clientY - d.startY;
        if (!d.dragged && dy <= -8) {
            d.dragged = true;
            quickSuppressClickRef.current = true;
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        }
        if (!d.dragged || !quickPanelOpen) return;
        const panelH = quickPanelRef.current?.offsetHeight || 220;
        const offsetY = dy < 0 ? Math.max(-panelH, dy) : Math.min(14, dy * 0.14);
        const progress = dy < 0 ? Math.max(0, 1 + dy / panelH) : 1;
        renderQuickDrag(offsetY, progress);
    }, [quickPanelOpen, renderQuickDrag]);
    const onQuickSheetUp = useCallback((e: React.PointerEvent<HTMLElement>) => {
        const d = quickDragRef.current;
        quickDragRef.current = null;
        if (!d || d.source !== 'sheet' || d.pointerId !== e.pointerId) return;
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        if (!d.dragged) return;
        const dy = e.clientY - d.startY;
        const dt = Math.max(1, performance.now() - d.startT);
        const velocity = Math.abs(dy) / dt;
        const panelH = quickPanelRef.current?.offsetHeight || 220;
        clearQuickDrag();
        if (dy <= -Math.min(40, panelH * 0.18) || (dy <= -14 && velocity >= 0.25)) {
            setQuickPanelOpen(false);
        }
    }, [clearQuickDrag]);
    const onQuickSheetClickCapture = useCallback((e: React.MouseEvent<HTMLElement>) => {
        if (quickSuppressClickRef.current) {
            quickSuppressClickRef.current = false;
            e.preventDefault();
            e.stopPropagation();
        }
    }, []);

    useEffect(() => {
        const bump = () => setQuickPlanRev(v => v + 1);
        window.addEventListener(MED_PLAN_CHANGED_EVENT, bump);
        return () => window.removeEventListener(MED_PLAN_CHANGED_EVENT, bump);
    }, []);

    const quickPlanEntries = useMemo(() => {
        const plans = plansForMode(readMedPlans(), isTransmasc ? 'transmasc' : 'transfem');
        if (plans.length === 0) return [];
        const covered = new Set(doseTemplates.map(d => `${d.ester}:${d.route}`));
        return planQuickEntries(plans, covered, t('plan.quick_suffix'));
    }, [doseTemplates, isTransmasc, quickPlanRev, t]);

    const quickPanelTemplates = useMemo(
        () => [...doseTemplates, ...quickPlanEntries].sort((a, b) => b.createdAt - a.createdAt),
        [doseTemplates, quickPlanEntries],
    );

    const logQuickPanelTemplate = useCallback((template: DoseTemplate) => {
        const event = templateToEvent(template, uuidv4(), Date.now() / 3600000);
        const plan = quickPlanEntries.find(entry => entry.id === template.id);
        if (plan) event.medPlanId = plan.medPlanId;
        addEvent(event);
        setQuickPanelUndo({ id: event.id, name: template.name });
    }, [quickPlanEntries, addEvent]);

    const quickPanelPatches = useMemo(
        () => activePatches(events, currentTime.getTime() / 3_600_000),
        [events, currentTime],
    );
    const quickAllPlans = useMemo(
        () => plansForMode(readMedPlans(), isTransmasc ? 'transmasc' : 'transfem'),
        [isTransmasc, quickPlanRev],
    );
    const quickPlanStatusList = useMemo(() => {
        if (quickAllPlans.length === 0) return [];
        const ctx = deviceTimeContext(currentTime.getTime());
        return planStatuses(quickAllPlans, events, ctx);
    }, [quickAllPlans, events, currentTime]);
    const quickPlanStatusById = useMemo(
        () => new Map(quickPlanStatusList.map(item => [item.plan.id, item])),
        [quickPlanStatusList],
    );
    const quickPlanAlerts = useMemo(() => {
        const rank = (status: string) => (status === 'overdue' ? 0 : 1);
        return quickPlanStatusList
            .filter(item => (item.status === 'overdue' || item.status === 'due_soon') && item.nextDueUtcMs !== null)
            .sort((a, b) => rank(a.status) - rank(b.status) || (a.nextDueUtcMs ?? 0) - (b.nextDueUtcMs ?? 0))
            .slice(0, 3);
    }, [quickPlanStatusList]);
    const toggleQuickPlanEnabled = useCallback((planId: string) => {
        const all = readMedPlans();
        const next = all.map(p => (p.id === planId ? { ...p, enabled: !p.enabled } : p));
        writeMedPlans(next);
        setQuickPlanRev(v => v + 1);
        void reschedulePlanNotifications().catch(() => undefined);
    }, []);
    const quickAlertCount = quickPanelPatches.length + quickPlanAlerts.length;
    const formatQuickAlertTime = useCallback((ms: number) => {
        const dt = new Date(ms);
        return dt.toLocaleTimeString(lang === 'ko' ? 'ko-KR' : undefined, {
            hour: 'numeric',
            minute: '2-digit',
        });
    }, [lang]);
    const removeQuickPatch = useCallback((patch: DoseEvent) => {
        addEvent(patchRemovalEvent(patch, uuidv4(), currentTime.getTime() / 3_600_000));
    }, [addEvent, currentTime]);
    const elapsedQuickPatch = useCallback((patch: DoseEvent) => {
        const elapsedHours = Math.max(0, Math.floor(currentTime.getTime() / 3_600_000 - patch.timeH));
        if (elapsedHours === 0) return t('time.just_now');
        return elapsedHours >= 24
            ? t('home.patch.elapsed_days').replace('{n}', String(Math.floor(elapsedHours / 24)))
            : t('home.patch.elapsed_hours').replace('{n}', String(elapsedHours));
    }, [currentTime, t]);

    useEffect(() => {
        const close = () => setQuickPanelOpen(false);
        window.addEventListener('hrt-close-quick-panel', close);
        return () => window.removeEventListener('hrt-close-quick-panel', close);
    }, []);

    useEffect(() => {
        if (!quickPanelOpen) return;
        window.dispatchEvent(new CustomEvent('hrt-close-nav-drawer'));
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setQuickPanelOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [quickPanelOpen]);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const action = params.get('action');
        if (!action) return;
        params.delete('action');
        const nextQuery = params.toString();
        const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
        window.history.replaceState(null, '', nextUrl);
        if (action === 'quick-panel') {
            setQuickPanelOpen(true);
            return;
        }
        if (action === 'log') {
            handleViewChange('history');
            return;
        }
        if (action === 'lab') {
            handleViewChange('lab');
            return;
        }
        if (action === 'share') {
            if (!coreSession.token) { setIsCoreAuthOpen(true); return; }
            setQuickShareOpen(true);
            return;
        }
        if (action === 'import') {
            openDataModal('import');
            return;
        }
        if (action === 'chart-style') {
            setChartStyle(s => (s === '1d' ? 'line' : '1d'));
        }
    }, [handleViewChange, coreSession.token, currentView]);

    // Swipe left/right between top-level tabs with live drag tracking and spring settle
    const swipeSurfaceRef = useRef<HTMLDivElement | null>(null);
    const tabSwipeRef = useRef<{
        x: number;
        y: number;
        t: number;
        id: number | null;
        mode: 'idle' | 'pending' | 'drag' | 'blocked';
        settleTimer: number | null;
    }>({
        x: 0,
        y: 0,
        t: 0,
        id: null,
        mode: 'idle',
        settleTimer: null,
    });
    const hasBlockingOverlay =
        isDataModalOpen ||
        isMedPlanModalOpen ||
        isFormOpen ||
        isQuickAddOpen ||
        isQuickAddLabOpen ||
        isLabScanOpen ||
        isWeightModalOpen ||
        isPasswordInputOpen ||
        isDisclaimerOpen ||
        isCoreAuthOpen;
    useEffect(() => {
        const SWIPE_BLOCKED = 'input, textarea, select, [contenteditable="true"], [role="slider"], .recharts-wrapper, .result-chart-plot, .home-chart-controls, .home-dose-activity-scroll, .home-quick-panel, .home-quick-panel-zone, .nav, .nav-drawer-zone, .history-floating-dock-card, .lab-floating-dock-card, .dose-panel.lab-time, .cg, .result-chart-range';
        const getOrder = (): ViewKey[] => ['home', 'history', 'lab', 'account'];
        const resetSurface = (animate: boolean) => {
            const el = swipeSurfaceRef.current;
            if (!el) return;
            if (tabSwipeRef.current.settleTimer !== null) {
                window.clearTimeout(tabSwipeRef.current.settleTimer);
                tabSwipeRef.current.settleTimer = null;
            }
            if (!animate) {
                el.style.transition = '';
                el.style.transform = '';
                el.style.opacity = '';
                el.style.willChange = '';
                el.style.userSelect = '';
                return;
            }
            el.style.userSelect = '';
            el.style.transition = 'transform .34s var(--spring-settled), opacity .26s var(--spring-settled)';
            el.style.transform = 'translate3d(0, 0, 0)';
            el.style.opacity = '1';
            tabSwipeRef.current.settleTimer = window.setTimeout(() => {
                const target = swipeSurfaceRef.current;
                if (target) {
                    target.style.transition = '';
                    target.style.transform = '';
                    target.style.opacity = '';
                    target.style.willChange = '';
                    target.style.userSelect = '';
                }
                tabSwipeRef.current.settleTimer = null;
            }, 360);
        };
        const onPointerDown = (e: PointerEvent) => {
            if (!e.isPrimary || hasBlockingOverlay) {
                tabSwipeRef.current.mode = 'blocked';
                return;
            }
            if (e.pointerType === 'mouse' && e.button !== 0) {
                tabSwipeRef.current.mode = 'blocked';
                return;
            }
            const target = e.target as HTMLElement | null;
            if (target && target.closest(SWIPE_BLOCKED)) {
                tabSwipeRef.current.mode = 'blocked';
                return;
            }
            if (getOrder().indexOf(currentView) === -1) {
                tabSwipeRef.current.mode = 'blocked';
                return;
            }
            if (tabSwipeRef.current.settleTimer !== null) {
                window.clearTimeout(tabSwipeRef.current.settleTimer);
                tabSwipeRef.current.settleTimer = null;
            }
            tabSwipeRef.current.x = e.clientX;
            tabSwipeRef.current.y = e.clientY;
            tabSwipeRef.current.t = Date.now();
            tabSwipeRef.current.id = e.pointerId;
            tabSwipeRef.current.mode = 'pending';
        };
        const onPointerMove = (e: PointerEvent) => {
            const st = tabSwipeRef.current;
            if (st.mode !== 'pending' && st.mode !== 'drag') return;
            if (st.id === null || e.pointerId !== st.id || hasBlockingOverlay) {
                if (st.mode === 'drag') resetSurface(true);
                st.mode = 'blocked';
                return;
            }
            const dx = e.clientX - st.x;
            const dy = e.clientY - st.y;
            if (st.mode === 'pending') {
                if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx) * 1.25) {
                    st.mode = 'blocked';
                    return;
                }
                if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                    st.mode = 'drag';
                    window.getSelection()?.removeAllRanges();
                } else {
                    return;
                }
            }
            const order = getOrder();
            const idx = order.indexOf(currentView);
            const atStart = idx === 0 && dx > 0;
            const atEnd = idx === order.length - 1 && dx < 0;
            const visualDx = atStart || atEnd
                ? Math.max(-44, Math.min(44, dx * 0.24))
                : Math.max(-120, Math.min(120, dx * 0.65));
            const el = swipeSurfaceRef.current;
            if (el) {
                el.style.willChange = 'transform, opacity';
                el.style.userSelect = 'none';
                el.style.transition = 'none';
                el.style.transform = `translate3d(${visualDx}px, 0, 0)`;
                el.style.opacity = String(1 - Math.min(0.24, Math.abs(visualDx) / 360));
            }
        };
        const suppressNextClick = () => {
            const onClick = (ev: MouseEvent) => {
                ev.preventDefault();
                ev.stopPropagation();
            };
            window.addEventListener('click', onClick, { capture: true, once: true });
            window.setTimeout(() => window.removeEventListener('click', onClick, { capture: true }), 80);
        };
        const onPointerUp = (e: PointerEvent) => {
            const st = tabSwipeRef.current;
            if (st.mode !== 'drag' && st.mode !== 'pending') {
                st.mode = 'idle';
                st.id = null;
                return;
            }
            if (st.id === null || e.pointerId !== st.id) return;
            const wasDrag = st.mode === 'drag';
            st.mode = 'idle';
            st.id = null;
            if (hasBlockingOverlay) {
                if (wasDrag) resetSurface(true);
                return;
            }
            if (wasDrag) suppressNextClick();
            const dx = e.clientX - st.x;
            const dy = e.clientY - st.y;
            const dt = Math.max(1, Date.now() - st.t);
            const velocity = Math.abs(dx) / dt;
            const horizontal = wasDrag || Math.abs(dx) > Math.abs(dy) * 1.15;
            const shouldSwitch = horizontal && (Math.abs(dx) >= 48 || (Math.abs(dx) >= 28 && velocity >= 0.35));
            const order = getOrder();
            const idx = order.indexOf(currentView);
            const nextIdx = dx < 0 ? idx + 1 : idx - 1;
            if (shouldSwitch && idx !== -1 && nextIdx >= 0 && nextIdx < order.length) {
                resetSurface(false);
                setQuickPanelOpen(false);
                resetSettingsView();
                handleViewChange(order[nextIdx]);
                return;
            }
            if (wasDrag) resetSurface(true);
        };
        const onPointerCancel = () => {
            if (tabSwipeRef.current.mode === 'drag') resetSurface(true);
            tabSwipeRef.current.mode = 'idle';
            tabSwipeRef.current.id = null;
        };
        window.addEventListener('pointerdown', onPointerDown, { passive: true });
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        window.addEventListener('pointerup', onPointerUp, { passive: true });
        window.addEventListener('pointercancel', onPointerCancel, { passive: true });
        return () => {
            window.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerCancel);
            resetSurface(false);
        };
    }, [currentView, handleViewChange, hasBlockingOverlay]);

    const handleEditEvent = (e: DoseEvent) => { setEditingEvent(e); setIsFormOpen(true); };

    // Reconcile, then upload — not a plain upload. Every save inserts a new
    // newest revision with no "only if unchanged", so writing without reading
    // first would let one device's press erase a dose another device deleted.
    // Works with auto-sync switched off; refuses when the cloud copy is
    // encrypted and unreadable here, rather than replacing it with plaintext.

    /**
     * Which destination owns the current view.
     *
     * A sub-view belongs to the section it was drilled out of, so the rail (and
     * the bar) keep that destination lit while you are inside it. The MCP screen
     * is the one the two surfaces used to disagree about — the top bar lit
     * Settings and the bottom bar lit Account, and it is reached from Account.
     */
    const sectionFor = (view: string): string => {
        if (view === 'settings-mcp') return 'account';
        if (view.startsWith('settings-') || view === 'pk-params') return 'settings';
        if (view === 'lab-calibration') return 'lab';
        return view;
    };
    const activeSection = sectionFor(currentView);

    // The splash is an overlay, not a gate: whatever screen is next — onboarding,
    // the bind gate, the shell — mounts underneath it while the fill plays, so the
    // frame after the vial settles is already a live screen. The old early return
    // (and its 600 ms hold) made the app boot only after the splash ended.
    //
    // The hand-over is the app fading IN, and only that — the splash does not fade
    // itself out (see SplashScreen). Fading both at once cross-fades two things and
    // reads as the vial ghosting away rather than as the app arriving. On web there is
    // no splash (`splashDone` starts true), so the reveal is a no-op there.
    const handleSplashReveal = useCallback(() => setAppRevealed(true), []);
    const handleSplashDone = useCallback(() => setSplashDone(true), []);

    const splash = !splashDone ? (
        <SplashScreen
            mode={mode}
            onReveal={handleSplashReveal}
            onDone={handleSplashDone}
        />
    ) : null;
    // Keep the live app opaque beneath the splash overlay (native HrtSplashOverlay or
    // fallback SplashScreen) so a single GPU dissolve cross-fades straight into the UI
    // with zero WebView jank and no blank-background dip.
    const revealStyle: React.CSSProperties = isNativeApp() && !nativeSplash
        ? {
            transform: appRevealed ? 'none' : 'scale(0.985)',
            transition: 'transform 450ms var(--md-sys-motion-easing-emphasized-decelerate, cubic-bezier(0.2,0,0,1))',
        }
        : {};

    // Takes over the whole screen rather than sitting in the view stack: the
    // intro is where language and HRT mode get chosen, and leaving the nav up
    // would let someone tab away with both still on their defaults.
    if (showOnboarding) {
        return (
            <>
            {splash}
            <div style={revealStyle}>
            <Onboarding
                languageOptions={languageOptions}
                /* So the start-date step opens on whatever is already saved, and
                   writes through the data layer that knows the account. */
                hrtStartDate={hrtStartDate}
                onHrtStartChange={setHrtStartDate}
                weight={weight}
                onWeightChange={setWeight}
                /* The boundary the record list groups by, so the intro's step and
                   the settings row edit one value rather than two. */
                doseDayCutoff={doseDayCutoff}
                onDoseDayCutoffChange={setDoseDayCutoff}
                /* The same pipeline the data screen uses, so the intro's import row
                   reads the same backups — including the password prompt an
                   encrypted one opens. */
                onImportJson={importEventsFromJson}
                /* On a replay the step above goes read-only — see `replayOnboarding`. */
                replay={replayOnboarding}
                onDone={() => { markOnboardingSeen(); setShowOnboarding(false); setReplayOnboarding(false); }}
            />
            </div>
            </>
        );
    }

    /**
     * The mandatory fallback-credential gate.
     *
     * The record store refuses an account that has no password bound — an account
     * created through X or Google — so every screen behind this one would be empty and
     * every write refused. It takes the shell's place rather than sitting inside it for
     * that reason: there is nothing to navigate to yet, and the session is deliberately
     * left intact, because it is what binds the credential.
     */
    // A confirmed bind leaves immediately, whatever the sync engine still believes.
    // `bindConfirmations` is never reset: once the credential is bound it stays bound,
    // and only the server refusing again (a new account, a failed sync) sets
    // `accountIncomplete`, which is a fresh reason to be here.
    const needsBinding =
        bindConfirmations === 0 && (coreSyncState.accountIncomplete || bindRequested);
    if (coreSession.isSignedIn && needsBinding) {
        return (
            <>
            {splash}
            <div style={revealStyle}>
            <BindCredentials
                session={coreSession}
                onDone={async () => {
                    setBindRequested(false);
                    // The bind already succeeded — it is why this callback ran — so the
                    // gate comes down on that fact alone. `syncNow` used to be the only
                    // thing that could clear it, which made a successful bind depend on a
                    // background sync it neither controls nor can observe: arrive while
                    // one is in flight and this screen stayed up, blank password field and
                    // disabled button, with nothing to say why.
                    //
                    // `bindConfirmations` is bumped here and `accountIncomplete` is
                    // re-derived below, so the shell is reached either way; the sync still
                    // runs because it is what actually pulls the records.
                    setBindConfirmations(n => n + 1);
                    await coreSyncState.syncNow();
                }}
            />
            </div>
            </>
        );
    }

    // Which destination has a primary action, and what it does. Settings and
    // Which destination has a primary action, and what it does. Settings and
    // account have none — the shell shows the tube logo in the rail slot instead.
    const shellFab = (view: ViewKey): ShellFab | null => {
        switch (view) {
            case 'home':
                return {
                    label: t('quickadd.button'),
                    icon: 'mark',
                    onClick: () => setQuickDoseBarOpen(open => !open),
                    toolbar: {
                        open: quickDoseBarOpen,
                        label: t('quickadd.button'),
                        actions: quickDoseActions,
                        emptyMessage: quickDoseActions.length === 0 ? t('quickadd.empty_hint') : undefined,
                    },
                };
            case 'history':
                return {
                    label: t('timeline.add_title'),
                    icon: 'plus',
                    onClick: () => setIsQuickAddOpen(true),
                    toolbar: historyToolbar,
                };
            case 'lab':
                return {
                    label: t('lab.add_title'),
                    icon: 'plus',
                    menu: [
                        {
                            label: t('scan.title'),
                            icon: 'scan',
                            onClick: () => setIsLabScanOpen(true),
                        },
                        {
                            label: t('lab.add_title'),
                            icon: 'plus',
                            onClick: () => setIsQuickAddLabOpen(true),
                        },
                    ],
                };
            default:
                return null;
        }
    };

    return (
        <>
        {splash}
        <div style={revealStyle}>
        <PrototypeShell
            items={visibleNavItems.map(item => ({ id: item.id, label: item.label }))}
            activeId={activeSection}
            navSide={landscapeNavSide}
            foldSplit={isFoldSplit}
            onNavigate={(v) => {
                resetSettingsView();
                if (v === 'settings') setSettingsResetTick(t => t + 1);
                handleViewChange(v as ViewKey);
            }}
            scrollRef={mainScrollRef}
            fab={shellFab(currentView)}
        >
                {/* The milestone notice sits *between* the navigation and the
                    scrolling content, so it is in the shell rather than in a page.

                    In flow, not fixed: it takes its own strip of the layout, so it
                    covers no row of the page, cannot collide with the shell
                    navigation (which is anchored separately from page flow), and
                    needs no z-index dance with the rail — as a child of
                    `.m3-shell-body` it inherits the same 80px offset the content
                    does, so from 840 up it starts beside the rail rather than
                    under it. That strip is the element's own `height` and it is
                    measured from the bar and tweened on the same token the bar
                    animates in on, so the page is pushed rather than jumped. See
                    the block in index.css. */}
                <HrtMilestoneEffect
                    milestone={notice}
                    days={celebration?.days ?? 0}
                    onDone={onMilestoneDone}
                />
                <div
                    key={currentView}
                    className={`view-pane flex-1 flex flex-col ${transitionDirection === 'backward' ? 'view-enter-backward' : 'view-enter-forward'}`}
                >
                    {/* Full-bleed, and each page owns its own measure: most cap at 2xl,
                        and the dashboard widens once there is a chart to show. A shared
                        cap here would fight those per-page decisions, and the sticky
                        headers inside each page need to span the column they stick
                        within. */}
                    <div ref={swipeSurfaceRef} className="view-pane w-full flex-1 flex flex-col">
                    {currentView === 'home' && (
                        <Home
                            t={t}
                            currentLevel={currentLevel}
                            currentT={currentT}
                            currentStatus={currentStatus}
                            dosePeaks={dosePeaks}
                            events={events}
                            simulation={simulation}
                            labResults={labResults}
                            onEditEvent={handleEditEvent}
                            calibrationFn={calibrationFn}
                            calibrationOffsetFn={calibrationOffsetFn}
                            calibration={calibration}
                            calibrationRouteIsolation={calibrationRouteIsolation}
                            theme={theme}
                            onNavigateToHistory={() => handleViewChange('history')}
                            onNavigateToLab={() => handleViewChange('lab')}
                            onNavigateToShare={() => {
                                if (!coreSession.token) { setIsCoreAuthOpen(true); return; }
                                setQuickShareOpen(true);
                            }}
                            onNavigateToImport={() => openDataModal('import')}
                            userId={coreSession.user?.userId ?? null}
                            /* Same reason as ShareSettings below: the share feature
                               authenticates against the Core. */
                            authToken={coreSession.token}
                            onAuthRequired={() => setIsCoreAuthOpen(true)}
                            doseTemplates={doseTemplates}
                            onAddEvent={addEvent}
                            onDeleteDoseTemplate={deleteTemplate}
                            onRemoveEvent={deleteEvent}
                            aaChartMode={aaChartMode}
                            nowMs={currentTime.getTime()}
                            chartStyle={chartStyle}
                            onToggleChartStyle={() => setChartStyle(s => (s === '1d' ? 'line' : '1d'))}
                            readingDecimals={readingDecimals}
                            hideAA={hideAA}
                            showCpaChart={showCpaChart}
                            syncCpaCardToChart={syncCpaCardToChart}
                            showHomeNextDose={showHomeNextDose}
                            showHomeChart={showHomeChart}
                            showHomeRecentDoses={showHomeRecentDoses}
                            quickDoseBarOpen={quickDoseBarOpen}
                            onQuickDoseBarClose={closeQuickDoseBar}
                            onQuickDoseActionsChange={setQuickDoseActions}
                            syncStatus={coreSyncState.status}
                            syncRemoteRevision={coreSyncState.remoteRevision}
                            rightPane={isFoldSplit ? (
                                <History
                                    embedded
                                    t={t}
                                    isQuickAddOpen={isQuickAddOpen}
                                    setIsQuickAddOpen={setIsQuickAddOpen}
                                    doseTemplates={doseTemplates}
                                    onSaveEvent={e => {
                                        if (events.find(p => p.id === e.id)) updateEvent(e);
                                        else addEvent(e);
                                    }}
                                    onDeleteEvent={deleteEvent}
                                    onDeleteEvents={deleteEvents}
                                    onSaveTemplate={addTemplate}
                                    onDeleteTemplate={deleteTemplate}
                                    groupedEvents={groupedEvents}
                                    doseDayCutoff={doseDayCutoff}
                                    gelAdvanced={gelAdvanced}
                                    isSignedIn={Boolean(coreSession.user)}
                                />
                            ) : undefined}
                        />
                    )}

                    {/* Shares live on the Core, so this is the Core session's token. */}
                    {currentView === 'share' && coreSession.token && (
                        <ShareSettings
                            onBack={() => handleViewChange('home')}
                            authToken={coreSession.token}
                            mode={mode}
                            events={events}
                            simulation={simulation}
                            calibrationFn={calibrationFn}
                            calibrationOffsetFn={calibrationOffsetFn}
                        />
                    )}

                    {currentView === 'history' && (
                        <History
                            t={t}
                            isQuickAddOpen={isQuickAddOpen}
                            setIsQuickAddOpen={setIsQuickAddOpen}
                            doseTemplates={doseTemplates}
                            onSaveEvent={e => {
                                if (events.find(p => p.id === e.id)) updateEvent(e);
                                else addEvent(e);
                            }}
                            onDeleteEvent={deleteEvent}
                            onDeleteEvents={deleteEvents}
                            onSaveTemplate={addTemplate}
                            onDeleteTemplate={deleteTemplate}
                            groupedEvents={groupedEvents}
                            doseDayCutoff={doseDayCutoff}
                            gelAdvanced={gelAdvanced}
                            isSignedIn={Boolean(coreSession.user)}
                            onToolbarChange={setHistoryToolbar}
                        />
                    )}

                    {currentView === 'lab' && (
                        <Lab
                            t={t}
                            isQuickAddLabOpen={isQuickAddLabOpen}
                            setIsQuickAddLabOpen={setIsQuickAddLabOpen}
                            labResults={labResults}
                            events={events}
                            onSaveLabResult={r => {
                                if (labResults.find(prev => prev.id === r.id)) updateLabResult(r);
                                else addLabResult(r);
                            }}
                            onDeleteLabResult={deleteLabResult}
                            onClearLabResults={clearLabResults}
                            calibrationMethod={calibrationMethod}
                            calibration={calibration}
                            onOpenCalibrationSettings={() => handleViewChange('lab-calibration')}
                            lang={lang}
                            journal={journal}
                            onSaveJournalEntry={e => {
                                if (journal.find(p => p.id === e.id)) updateJournalEntry(e);
                                else addJournalEntry(e);
                            }}
                            onDeleteJournalEntry={deleteJournalEntry}
                            dismissedRechecks={dismissedRechecks}
                            onDismissRecheck={dismissRecheck}
                            recheckIntervals={recheckIntervals}
                            ocrModelTier={ocrModelTier}
                            isScanOpen={isLabScanOpen}
                            setIsScanOpen={setIsLabScanOpen}
                        />
                    )}

                    {currentView === 'lab-calibration' && (
                        <CalibrationSettings
                            method={calibrationMethod}
                            setMethod={setCalibrationMethod}
                            historyMode={calibrationHistoryMode}
                            setHistoryMode={setCalibrationHistoryMode}
                            routeIsolation={calibrationRouteIsolation}
                            setRouteIsolation={setCalibrationRouteIsolation}
                            calibration={calibration}
                            onBack={() => handleViewChange('lab')}
                        />
                    )}

                    {currentView === 'settings' && (
                        <Settings
                            t={t}
                            lang={lang}
                            setLang={setLang}
                            theme={theme}
                            setTheme={setTheme}
                            languageOptions={languageOptions}
                            onImportJson={importEventsFromJson}
                            labResults={labResults}
                            onExport={handleExportConfirm}
                            onQuickExport={handleQuickExport}
                            onClearAllEvents={clearAllEvents}
                            onWipeDeviceData={coreSession.wipeDeviceData}
                            currentUser={coreSession.user}
                            events={events}
                            showDialog={showDialog}
                            setIsDisclaimerOpen={setIsDisclaimerOpen}
                            onShowIntro={() => { setReplayOnboarding(true); setShowOnboarding(true); }}
                            onOpenLicences={() => handleViewChange('settings-licences')}
                            onOpenDonate={() => handleViewChange('settings-donate')}
                            weight={weight}
                            setIsWeightModalOpen={setIsWeightModalOpen}
                            pkParams={pkParams}
                            onNavigateToPKParams={() => setQuickPKParamsOpen(true)}
                            onNavigateToLanguage={() => handleViewChange('settings-language')}
                            onNavigateToAppearance={() => handleViewChange('settings-appearance')}
                            onNavigateToWeight={() => handleViewChange('settings-weight')}
                            onNavigateToExport={() => openDataModal('export')}
                            onNavigateToImport={() => openDataModal('import')}
                            autoSync={autoSync}
                            setAutoSync={setAutoSync}
                            isLoggedIn={coreSession.isSignedIn}
                            aaChartMode={aaChartMode}
                            setAaChartMode={setAaChartMode}
                            doseDayCutoff={doseDayCutoff}
                            setDoseDayCutoff={setDoseDayCutoff}
                            hideAA={hideAA}
                            setHideAA={setHideAA}
                            showCpaChart={showCpaChart}
                            setShowCpaChart={setShowCpaChart}
                            syncCpaCardToChart={syncCpaCardToChart}
                            setSyncCpaCardToChart={setSyncCpaCardToChart}
                            recheckIntervals={recheckIntervals}
                            setRecheckIntervals={setRecheckIntervals}
                            dismissedRechecks={dismissedRechecks}
                            onDismissRecheck={dismissRecheck}
                            ocrModelTier={ocrModelTier}
                            setOcrModelTier={setOcrModelTier}
                            gelAdvanced={gelAdvanced}
                            setGelAdvanced={setGelAdvanced}
                            calibrationMethod={calibrationMethod}
                            setCalibrationMethod={setCalibrationMethod}
                            calibrationHistoryMode={calibrationHistoryMode}
                            setCalibrationHistoryMode={setCalibrationHistoryMode}
                            calibrationRouteIsolation={calibrationRouteIsolation}
                            setCalibrationRouteIsolation={setCalibrationRouteIsolation}
                            calibration={calibration}
                            doseTemplates={doseTemplates}
                            resetSignal={settingsResetTick}
                        />
                    )}

                    {currentView === 'settings-security' && (
                        <CoreAccountSettings
                            session={coreSession}
                            onBack={() => handleViewChange('account')}
                            onDeleted={() => handleViewChange('home')}
                        />
                    )}

                    {currentView === 'settings-language' && (
                        <LanguageSettings
                            lang={lang}
                            setLang={setLang}
                            languageOptions={languageOptions}
                            onBack={() => handleViewChange('home')}
                        />
                    )}

                    {currentView === 'settings-appearance' && (
                        <AppearanceSettings
                            theme={theme}
                            setTheme={setTheme}
                            keyColor={keyColor}
                            setKeyColor={setKeyColor}
                            chartStyle={chartStyle}
                            setChartStyle={setChartStyle}
                            readingDecimals={readingDecimals}
                            setReadingDecimals={setReadingDecimals}
                            showHomeNextDose={showHomeNextDose}
                            setShowHomeNextDose={setShowHomeNextDose}
                            showHomeChart={showHomeChart}
                            setShowHomeChart={setShowHomeChart}
                            showHomeRecentDoses={showHomeRecentDoses}
                            setShowHomeRecentDoses={setShowHomeRecentDoses}
                            landscapeNavSide={landscapeNavSide}
                            setLandscapeNavSide={setLandscapeNavSide}
                            onBack={() => handleViewChange('home')}
                        />
                    )}

                    {currentView === 'settings-weight' && (
                        <WeightSettings
                            weight={weight}
                            onSave={setWeight}
                            onBack={() => handleViewChange('home')}
                        />
                    )}

                    {currentView === 'settings-export' && (
                        <ExportSettings
                            events={events}
                            labResults={labResults}
                            weight={weight}
                            onExport={handleExportConfirm}
                            onQuickExport={handleQuickExport}
                            hasBackupData={hasBackupData}
                            onBack={() => handleViewChange('home')}
                        />
                    )}

                    {currentView === 'settings-import' && (
                        <ImportSettings
                            onImportJson={importEventsFromJson}
                            // Replacing the account needs a live Core session and a server
                            // that accepts it. When either is missing the action is shown
                            // disabled, with the reason, rather than hidden: a hidden action
                            // reads as "this app cannot do it", a disabled one explains why.
                            canOverwrite={Boolean(coreSession.token) && coreSyncState.restoreAvailable}
                            restoreDisabledReason={
                                !coreSession.token ? 'signed-out'
                                    : coreSyncState.restoreAvailable ? undefined
                                        : 'server-off'
                            }
                            onRestorePreview={restorePreviewFor}
                            onPreview={previewImport}
                            review={importReview}
                            onReviewConsumed={() => setImportReview(null)}
                            onBack={() => handleViewChange(importReturnView)}
                        />
                    )}

                    {currentView === 'account' && (
                        <Account
                            session={coreSession}
                            onNavigate={(v) => handleViewChange(v as ViewKey)}
                            syncStatus={coreSyncState.status}
                            lastSyncedAt={coreSyncState.lastSyncedAt}
                            onSyncNow={() => void coreSyncState.syncNow()}
                            /* Carried through from the X landing, which knows the
                               username X just confirmed. */
                            initialUsername={prefillUsername}
                            /* Offered by the account page while `recovery_risk` says the
                               account has one way in and it is a provider. */
                            onBindCredentials={() => setBindRequested(true)}
                            hrtStartDate={hrtStartDate}
                            onHrtStartChange={setHrtStartDate}
                        />
                    )}

                    {currentView === 'settings-licences' && (
                        <LicenceSettings
                            appVersion={APP_VERSION}
                            onBack={() => handleViewChange('home')}
                        />
                    )}

                    {currentView === 'settings-donate' && (
                        <DonateSettings
                            onBack={() => handleViewChange('home')}
                            onOpenSupporters={() => handleViewChange('settings-donate-supporters')}
                        />
                    )}

                    {currentView === 'settings-donate-supporters' && (
                        <SupportersList onBack={() => handleViewChange('settings-donate')} />
                    )}

                    {currentView === 'settings-mcp' && (
                        <McpSettings
                            session={coreSession}
                            onBack={() => handleViewChange('account')}
                            onSignIn={() => setIsCoreAuthOpen(true)}
                        />
                    )}

                    {currentView === 'pk-params' && (
                        <PKParamsPage
                            pkParams={pkParams}
                            onSave={setPkParams}
                            onReset={clearPkParams}
                            onBack={() => handleViewChange('home')}
                        />
                    )}
                    </div>
                </div>
        </PrototypeShell>
        </div>

            <PasswordInputModal
                isOpen={isPasswordInputOpen}
                onClose={() => setIsPasswordInputOpen(false)}
                onConfirm={handlePasswordSubmit}
            />

            <WeightEditorModal
                isOpen={isWeightModalOpen}
                onClose={() => setIsWeightModalOpen(false)}
                currentWeight={weight}
                onSave={setWeight}
            />

            <DoseFormModal
                isOpen={isFormOpen}
                onClose={handleCloseDoseForm}
                onReopen={handleReopenDoseForm}
                eventToEdit={editingEvent}
                onSave={handleSaveDoseForm}
                onDelete={deleteEvent}
                templates={doseTemplates}
                onSaveTemplate={addTemplate}
                onDeleteTemplate={deleteTemplate}
                quickDoses={quickDoses}
                onAddQuickDose={addQuickDose}
                onDeleteQuickDose={deleteQuickDose}
                events={events}
                gelAdvanced={gelAdvanced}
            />

            <DoseFormPrewarm blocked={isFormOpen || isQuickAddOpen} />

            <DisclaimerModal
                isOpen={isDisclaimerOpen}
                onClose={() => setIsDisclaimerOpen(false)}
            />

            {/* The one sign-in in the app: the Core is what protects the records. */}
            <CoreAuthModal
                isOpen={isCoreAuthOpen}
                onClose={() => { setIsCoreAuthOpen(false); setPrefillUsername(''); }}
                session={coreSession}
                initialUsername={prefillUsername}
                onSignedIn={() => setPrefillUsername('')}
            />

            <AdaptiveSheet
                open={isDataModalOpen}
                onClose={() => setIsDataModalOpen(false)}
                ariaLabel={lang === 'ko' ? '데이터 관리' : 'Data management'}
                hideCloseButton
                hideHandle
            >
                <div className="data-modal-body data-mgmt-modal-body">
                    <div className="data-modal-head">
                        <h2 className="data-modal-title">{lang === 'ko' ? '데이터 관리' : 'Data management'}</h2>
                        <button
                            type="button"
                            className="data-modal-clear-btn"
                            onClick={clearAllEvents}
                            disabled={!events.length}
                            aria-label={t('drawer.clear')}
                        >
                            <Icon icon={Trash2} size={14} />
                            <span>{t('drawer.clear')}</span>
                        </button>
                    </div>
                    <div className="data-modal-scroll">
                        {dataModalTab === 'export' ? (
                            <ExportSection
                                events={events}
                                labResults={labResults}
                                weight={weight}
                                onExport={handleExportConfirm}
                                onQuickExport={handleQuickExport}
                                hasBackupData={hasBackupData}
                                compact
                            />
                        ) : (
                            <ImportSection
                                onImportJson={importEventsFromJson}
                                canOverwrite={Boolean(coreSession.token) && coreSyncState.restoreAvailable}
                                restoreDisabledReason={
                                    !coreSession.token ? 'signed-out'
                                        : coreSyncState.restoreAvailable ? undefined
                                            : 'server-off'
                                }
                                onRestorePreview={restorePreviewFor}
                                onPreview={previewImport}
                                review={importReview}
                                onReviewConsumed={() => setImportReview(null)}
                            />
                        )}
                    </div>
                    <div className="data-modal-footer">
                        <button
                            type="button"
                            className="data-modal-close-btn"
                            onClick={() => setIsDataModalOpen(false)}
                        >
                            {t('btn.close')}
                        </button>
                        <div className="cg data-modal-tabs">
                            <button
                                type="button"
                                className={dataModalTab === 'export' ? 'on' : ''}
                                onClick={() => setDataModalTab('export')}
                            >
                                {lang === 'ko' ? '내보내기' : t('export.title')}
                            </button>
                            <button
                                type="button"
                                className={dataModalTab === 'import' ? 'on' : ''}
                                onClick={() => setDataModalTab('import')}
                            >
                                {lang === 'ko' ? '가져오기' : t('import.title')}
                            </button>
                        </div>
                    </div>
                </div>
            </AdaptiveSheet>

            <AdaptiveSheet
                open={isMedPlanModalOpen}
                onClose={() => setIsMedPlanModalOpen(false)}
                ariaLabel={lang === 'ko' ? '복용 계획' : t('plan.title')}
                hideCloseButton
                hideHandle
            >
                <div className="data-modal-body">
                    <div className="data-modal-head">
                        <h2 className="data-modal-title">{lang === 'ko' ? '복용 계획' : t('plan.title')}</h2>
                        <div className="cg hrt-mode-toggle" role="group" aria-label={lang === 'ko' ? 'HRT 모드 전환' : 'Switch HRT mode'}>
                            <button
                                type="button"
                                className={mode === 'transfem' ? 'on' : ''}
                                aria-pressed={mode === 'transfem'}
                                onClick={() => setMode('transfem')}
                            >
                                {lang === 'ko' ? '여성화 HRT' : 'Feminizing'}
                            </button>
                            <button
                                type="button"
                                className={mode === 'transmasc' ? 'on' : ''}
                                aria-pressed={mode === 'transmasc'}
                                onClick={() => setMode('transmasc')}
                            >
                                {lang === 'ko' ? '남성화 HRT' : 'Masculinizing'}
                            </button>
                        </div>
                    </div>
                    <div className="data-modal-scroll">
                        <MedPlanSettings
                            muted="muted"
                            on="text-m3e-on"
                            doseTemplates={doseTemplates}
                            events={events}
                            openAddRequestId={medPlanAddRequestId}
                        />
                    </div>
                    <div className="data-modal-footer">
                        <button
                            type="button"
                            className="data-modal-close-btn"
                            onClick={() => setIsMedPlanModalOpen(false)}
                        >
                            {t('btn.close')}
                        </button>
                    </div>
                </div>
            </AdaptiveSheet>

            <AdaptiveSheet
                open={quickSettingsCat !== null}
                onClose={() => setQuickSettingsCat(null)}
                ariaLabel={
                    quickSettingsCat === 'general'
                        ? t('settings.group.general')
                        : quickSettingsCat === 'algo'
                            ? t('settings.group.algorithm')
                            : quickSettingsCat === 'reminders'
                                ? t('settings.group.reminders')
                                : quickSettingsCat === 'storage'
                                    ? t('settings.storage.title')
                                    : quickSettingsCat === 'aa'
                                        ? t('settings.aa_display')
                                        : quickSettingsCat === 'dose_day'
                                            ? t('settings.dose_day.title')
                                            : t('settings.group.about')
                }
                hideCloseButton
                hideHandle
                bare
            >
                {quickSettingsCat !== null && (
                    <div className="data-modal-body">
                        <div className="data-modal-head">
                            <h2 className="data-modal-title">
                                {quickSettingsSubHeader
                                    ? quickSettingsSubHeader.title
                                    : quickSettingsCat === 'general'
                                        ? t('settings.group.general')
                                        : quickSettingsCat === 'algo'
                                            ? t('settings.group.algorithm')
                                            : quickSettingsCat === 'reminders'
                                                ? t('settings.group.reminders')
                                                : quickSettingsCat === 'storage'
                                                    ? t('settings.storage.title')
                                                    : quickSettingsCat === 'aa'
                                                        ? t('settings.aa_display')
                                                        : quickSettingsCat === 'dose_day'
                                                            ? t('settings.dose_day.title')
                                                            : t('settings.group.about')}
                            </h2>
                        </div>
                        <div className="data-modal-scroll">
                            <Settings
                                t={t}
                                lang={lang}
                                setLang={setLang}
                                theme={theme}
                                setTheme={setTheme}
                                languageOptions={languageOptions}
                                onImportJson={importEventsFromJson}
                                labResults={labResults}
                                onExport={handleExportConfirm}
                                onQuickExport={handleQuickExport}
                                onClearAllEvents={clearAllEvents}
                                onWipeDeviceData={coreSession.wipeDeviceData}
                                currentUser={coreSession.user}
                                events={events}
                                showDialog={showDialog}
                                setIsDisclaimerOpen={setIsDisclaimerOpen}
                                onShowIntro={() => { setQuickSettingsCat(null); setReplayOnboarding(true); setShowOnboarding(true); }}
                                onOpenLicences={() => { setQuickSettingsCat(null); handleViewChange('settings-licences'); }}
                                onOpenDonate={() => { setQuickSettingsCat(null); handleViewChange('settings-donate'); }}
                                weight={weight}
                                setIsWeightModalOpen={setIsWeightModalOpen}
                                pkParams={pkParams}
                                onNavigateToPKParams={() => { setQuickSettingsCat(null); setQuickPKParamsOpen(true); }}
                                onNavigateToLanguage={() => { setQuickSettingsCat(null); setQuickLanguageOpen(true); }}
                                onNavigateToAppearance={() => { setQuickSettingsCat(null); setQuickAppearanceOpen(true); }}
                                onNavigateToWeight={() => { setQuickSettingsCat(null); setQuickWeightOpen(true); }}
                                onNavigateToExport={() => { setQuickSettingsCat(null); openDataModal('export'); }}
                                onNavigateToImport={() => { setQuickSettingsCat(null); openDataModal('import'); }}
                                autoSync={autoSync}
                                setAutoSync={setAutoSync}
                                isLoggedIn={coreSession.isSignedIn}
                                aaChartMode={aaChartMode}
                                setAaChartMode={setAaChartMode}
                                doseDayCutoff={doseDayCutoff}
                                setDoseDayCutoff={setDoseDayCutoff}
                                hideAA={hideAA}
                                setHideAA={setHideAA}
                                showCpaChart={showCpaChart}
                                setShowCpaChart={setShowCpaChart}
                                syncCpaCardToChart={syncCpaCardToChart}
                                setSyncCpaCardToChart={setSyncCpaCardToChart}
                                recheckIntervals={recheckIntervals}
                                setRecheckIntervals={setRecheckIntervals}
                                dismissedRechecks={dismissedRechecks}
                                onDismissRecheck={dismissRecheck}
                                ocrModelTier={ocrModelTier}
                                setOcrModelTier={setOcrModelTier}
                                gelAdvanced={gelAdvanced}
                                setGelAdvanced={setGelAdvanced}
                                calibrationMethod={calibrationMethod}
                                setCalibrationMethod={setCalibrationMethod}
                                calibrationHistoryMode={calibrationHistoryMode}
                                setCalibrationHistoryMode={setCalibrationHistoryMode}
                                calibrationRouteIsolation={calibrationRouteIsolation}
                                setCalibrationRouteIsolation={setCalibrationRouteIsolation}
                                calibration={calibration}
                                doseTemplates={doseTemplates}
                                embeddedCategory={quickSettingsCat}
                                onEmbeddedSubHeaderChange={setQuickSettingsSubHeader}
                            />
                        </div>
                        <div className="data-modal-footer">
                            {quickSettingsSubHeader && (
                                <button
                                    type="button"
                                    className="data-modal-close-btn"
                                    onClick={quickSettingsSubHeader.onBack}
                                >
                                    {t('core.back')}
                                </button>
                            )}
                            <button
                                type="button"
                                className="data-modal-close-btn"
                                style={quickSettingsSubHeader ? { marginLeft: 'auto' } : undefined}
                                onClick={() => setQuickSettingsCat(null)}
                            >
                                {t('btn.close')}
                            </button>
                            {quickSettingsCat === 'about' && !quickSettingsSubHeader && (
                                <span
                                    className="tabular-nums"
                                    style={{
                                        marginLeft: 'auto',
                                        fontSize: 12,
                                        fontWeight: 600,
                                        color: 'var(--var)',
                                        paddingRight: 4,
                                        whiteSpace: 'nowrap',
                                    }}
                                >
                                    {t('settings.version')} {APP_VERSION.replace(/^v/, '')}
                                </span>
                            )}
                        </div>
                    </div>
                )}
            </AdaptiveSheet>

            <AdaptiveSheet
                open={quickAppearanceOpen}
                onClose={() => setQuickAppearanceOpen(false)}
                ariaLabel={t('settings.theme')}
                hideCloseButton
                hideHandle
                bare
            >
                <div className="data-modal-body">
                    <div className="data-modal-head data-modal-head--split">
                        <h2 className="data-modal-title">{t('settings.theme')}</h2>
                        <ConnectedButtonGroup
                            options={[
                                { value: 'system' as const, label: t('theme.system') },
                                { value: 'light' as const, label: t('theme.light') },
                                { value: 'dark' as const, label: t('theme.dark') },
                            ]}
                            value={theme}
                            onChange={setTheme}
                            label={t('settings.theme')}
                        />
                    </div>
                    <div className="data-modal-scroll">
                        <AppearanceSettings
                            theme={theme}
                            setTheme={setTheme}
                            keyColor={keyColor}
                            setKeyColor={setKeyColor}
                            chartStyle={chartStyle}
                            setChartStyle={setChartStyle}
                            readingDecimals={readingDecimals}
                            setReadingDecimals={setReadingDecimals}
                            showHomeNextDose={showHomeNextDose}
                            setShowHomeNextDose={setShowHomeNextDose}
                            showHomeChart={showHomeChart}
                            setShowHomeChart={setShowHomeChart}
                            showHomeRecentDoses={showHomeRecentDoses}
                            setShowHomeRecentDoses={setShowHomeRecentDoses}
                            landscapeNavSide={landscapeNavSide}
                            setLandscapeNavSide={setLandscapeNavSide}
                            embedded
                            hideThemePicker
                            onBack={() => setQuickAppearanceOpen(false)}
                        />
                    </div>
                    <div className="data-modal-footer">
                        <button
                            type="button"
                            className="data-modal-close-btn"
                            onClick={() => setQuickAppearanceOpen(false)}
                        >
                            {t('btn.close')}
                        </button>
                    </div>
                </div>
            </AdaptiveSheet>

            <AdaptiveSheet
                open={quickLanguageOpen}
                onClose={() => setQuickLanguageOpen(false)}
                ariaLabel={t('drawer.lang')}
                hideCloseButton
                hideHandle
                bare
            >
                <div className="data-modal-body">
                    <div className="data-modal-head">
                        <h2 className="data-modal-title">{t('drawer.lang')}</h2>
                    </div>
                    <div className="data-modal-scroll">
                        <LanguageSettings
                            lang={lang}
                            setLang={setLang}
                            languageOptions={languageOptions}
                            embedded
                            onBack={() => setQuickLanguageOpen(false)}
                        />
                    </div>
                    <div className="data-modal-footer">
                        <button
                            type="button"
                            className="data-modal-close-btn"
                            onClick={() => setQuickLanguageOpen(false)}
                        >
                            {t('btn.close')}
                        </button>
                    </div>
                </div>
            </AdaptiveSheet>

            <AdaptiveSheet
                open={quickWeightOpen}
                onClose={() => setQuickWeightOpen(false)}
                ariaLabel={t('status.weight')}
                hideCloseButton
                hideHandle
                bare
            >
                <div className="data-modal-body weight-modal-body">
                    <div className="data-modal-head">
                        <h2 className="data-modal-title">{t('status.weight')}</h2>
                    </div>
                    <div className="data-modal-scroll">
                        <WeightSettings
                            weight={weight}
                            onSave={setWeight}
                            embedded
                            onBack={() => setQuickWeightOpen(false)}
                        />
                    </div>
                    <div className="data-modal-footer">
                        <button
                            type="button"
                            className="data-modal-close-btn"
                            onClick={() => setQuickWeightOpen(false)}
                        >
                            {t('btn.close')}
                        </button>
                        <button
                            type="submit"
                            form="quick-weight-form"
                            className="btn weight-modal-save-btn"
                        >
                            {t('btn.save')}
                        </button>
                    </div>
                </div>
            </AdaptiveSheet>

            <AdaptiveSheet
                open={quickShareOpen && Boolean(coreSession.token)}
                onClose={() => setQuickShareOpen(false)}
                ariaLabel={shareCopy.modalTitle}
                hideCloseButton
                hideHandle
                bare
            >
                <div className="data-modal-body share-modal-body">
                    <div className="data-modal-head data-modal-head--split">
                        <h2 className="data-modal-title">{shareCopy.modalTitle}</h2>
                        <p className="sub share-page-desc">{shareCopy.modalDescription}</p>
                    </div>
                    <div className="data-modal-scroll">
                        {coreSession.token && (
                            <ShareSettings
                                onBack={() => setQuickShareOpen(false)}
                                authToken={coreSession.token}
                                mode={mode}
                                events={events}
                                simulation={simulation}
                                calibrationFn={calibrationFn}
                                calibrationOffsetFn={calibrationOffsetFn}
                                embedded
                            />
                        )}
                    </div>
                    <div className="data-modal-footer">
                        <button
                            type="button"
                            className="data-modal-close-btn"
                            onClick={() => setQuickShareOpen(false)}
                        >
                            {t('btn.close')}
                        </button>
                    </div>
                </div>
            </AdaptiveSheet>

            <AdaptiveSheet
                open={quickPKParamsOpen}
                onClose={() => setQuickPKParamsOpen(false)}
                ariaLabel={t('pk.title')}
                hideCloseButton
                hideHandle
                bare
            >
                <div className="data-modal-body pk-modal-body">
                    <div className="data-modal-head data-modal-head--split">
                        <h2 className="data-modal-title">{t('pk.title')}</h2>
                        <span className="pk-head-warn">{t('pk.warn')}</span>
                    </div>
                    <div className="data-modal-scroll">
                        <PKParamsPage
                            pkParams={pkParams}
                            onSave={setPkParams}
                            onReset={clearPkParams}
                            onBack={() => setQuickPKParamsOpen(false)}
                            embedded
                        />
                    </div>
                </div>
            </AdaptiveSheet>

            <Snackbar
                open={quickPanelUndo !== null}
                message={t('quickadd.done').replace('{name}', quickPanelUndo?.name ?? '')}
                actionLabel={t('quickadd.undo')}
                onAction={() => {
                    if (quickPanelUndo) deleteEvent(quickPanelUndo.id);
                    setQuickPanelUndo(null);
                }}
                onClose={() => setQuickPanelUndo(null)}
            />

            {typeof document !== 'undefined' && createPortal(<>
                <div
                    role="button"
                    tabIndex={quickPanelOpen ? -1 : 0}
                    className={`home-quick-panel-zone${quickPanelOpen ? ' is-hidden' : ''}`}
                    aria-expanded={quickPanelOpen}
                    aria-controls="home-quick-panel"
                    aria-label={lang === 'ko' ? '빠른 메뉴 열기' : 'Open quick panel'}
                    onPointerDown={onQuickHandleDown}
                    onPointerMove={onQuickHandleMove}
                    onPointerUp={onQuickHandleUp}
                    onPointerCancel={onQuickHandleCancel}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setQuickPanelOpen(open => !open);
                        }
                    }}
                >
                    <span ref={quickHintRef} className="home-quick-panel-hint" aria-hidden="true" />
                </div>

                <div
                    ref={quickBackdropRef}
                    className={`home-quick-panel-backdrop${quickPanelOpen ? ' is-open' : ''}`}
                    aria-hidden={!quickPanelOpen}
                    onClick={closeQuickPanel}
                />

                <section
                    ref={quickPanelRef}
                    id="home-quick-panel"
                    className={`home-quick-panel${quickPanelOpen ? ' is-open' : ''}`}
                    aria-hidden={!quickPanelOpen}
                    onPointerDown={onQuickSheetDown}
                    onPointerMove={onQuickSheetMove}
                    onPointerUp={onQuickSheetUp}
                    onPointerCancel={onQuickHandleCancel}
                    onClickCapture={onQuickSheetClickCapture}
                >
                    {/* Top row (furthest reach): low-frequency utility actions */}
                    <div className="home-quick-panel-top">
                        <div className="home-quick-panel-utils">
                            <button
                                type="button"
                                className="home-quick-panel-util"
                                aria-label={shareCopy.action}
                                onClick={() => {
                                    closeQuickPanel();
                                    if (!coreSession.token) { setIsCoreAuthOpen(true); return; }
                                    setQuickShareOpen(true);
                                }}
                            >
                                <Icon icon={Share2} size={15} />
                                <span className="home-quick-panel-util-share-label">{lang === 'ko' ? '공유' : 'Share'}</span>
                            </button>
                            <button
                                type="button"
                                className="home-quick-panel-util"
                                onClick={() => { closeQuickPanel(); handleViewChange('account'); }}
                            >
                                <Icon icon={UserCircle} size={15} />
                                <span>{t('nav.account')}</span>
                            </button>
                            <button
                                type="button"
                                className="home-quick-panel-util"
                                onClick={() => { closeQuickPanel(); setQuickSettingsCat('about'); }}
                            >
                                <Icon icon={Info} size={15} />
                                <span>{t('settings.group.about')}</span>
                            </button>
                        </div>
                    </div>

                    {/* Unified 3-column quick tiles grid */}
                    <div className="home-quick-panel-primary-grid">
                        <button
                            type="button"
                            className="home-quick-panel-tile"
                            onClick={() => {
                                closeQuickPanel();
                                setQuickLanguageOpen(true);
                            }}
                        >
                            <Icon icon={Globe} size={17} />
                            <span>{t('drawer.lang')}</span>
                        </button>
                        <button
                            type="button"
                            className="home-quick-panel-tile"
                            onClick={() => {
                                closeQuickPanel();
                                setQuickAppearanceOpen(true);
                            }}
                        >
                            <Icon icon={Palette} size={17} />
                            <span>{t('settings.theme')}</span>
                        </button>
                        <button
                            type="button"
                            className="home-quick-panel-tile"
                            onClick={() => {
                                closeQuickPanel();
                                setQuickWeightOpen(true);
                            }}
                        >
                            <Icon icon={Activity} size={17} />
                            <span>{lang === 'ko' ? '체중' : 'Weight'}</span>
                        </button>
                        <button
                            type="button"
                            className="home-quick-panel-tile"
                            onClick={() => {
                                closeQuickPanel();
                                setQuickSettingsCat('algo');
                            }}
                        >
                            <Icon icon={Gauge} size={17} />
                            <span>{t('settings.group.algorithm')}</span>
                        </button>
                        <button
                            type="button"
                            className="home-quick-panel-tile"
                            onClick={() => {
                                closeQuickPanel();
                                openDataModal('export');
                            }}
                        >
                            <Icon icon={Database} size={17} />
                            <span>{lang === 'ko' ? '데이터 관리' : 'Data'}</span>
                        </button>
                        <button
                            type="button"
                            className="home-quick-panel-tile"
                            onClick={() => {
                                closeQuickPanel();
                                setQuickSettingsCat('storage');
                            }}
                        >
                            <Icon icon={HardDrive} size={17} />
                            <span>{t('settings.storage.title')}</span>
                        </button>
                        <button
                            type="button"
                            className="home-quick-panel-tile"
                            onClick={() => {
                                closeQuickPanel();
                                setQuickSettingsCat('reminders');
                            }}
                        >
                            <Icon icon={CalendarDays} size={17} />
                            <span>{t('settings.group.reminders')}</span>
                        </button>
                        <button
                            type="button"
                            className="home-quick-panel-tile"
                            onClick={() => {
                                closeQuickPanel();
                                setQuickSettingsCat('dose_day');
                            }}
                        >
                            <Icon icon={Clock3} size={17} />
                            <span>{t('settings.dose_day.title')}</span>
                        </button>
                        {!isTransmasc && (
                            <button
                                type="button"
                                className="home-quick-panel-tile"
                                onClick={() => {
                                    closeQuickPanel();
                                    setQuickSettingsCat('aa');
                                }}
                            >
                                <Icon icon={Shield} size={17} />
                                <span>{t('settings.aa_display')}</span>
                            </button>
                        )}
                    </div>

                    {/* Top row 3: inline Medication Plans with direct toggle & quick log */}
                    <div className="home-quick-panel-plans">
                        <div className="home-quick-panel-section-head">
                            <span className="home-quick-panel-section-title">
                                <span>{lang === 'ko' ? '복용 계획' : t('plan.title')}</span>
                                {quickAllPlans.length > 0 && (
                                    <span className="home-quick-panel-badge">{quickAllPlans.length}</span>
                                )}
                            </span>
                            <div className="home-quick-panel-section-right">
                                <div
                                    className="home-quick-panel-mode-toggle"
                                    role="group"
                                    aria-label={lang === 'ko' ? 'HRT 모드 전환' : 'Switch HRT mode'}
                                >
                                    <button
                                        type="button"
                                        className={mode === 'transfem' ? 'on' : ''}
                                        aria-pressed={mode === 'transfem'}
                                        onClick={() => setMode('transfem')}
                                    >
                                        {lang === 'ko' ? '여성화' : 'MtF'}
                                    </button>
                                    <button
                                        type="button"
                                        className={mode === 'transmasc' ? 'on' : ''}
                                        aria-pressed={mode === 'transmasc'}
                                        onClick={() => setMode('transmasc')}
                                    >
                                        {lang === 'ko' ? '남성화' : 'FtM'}
                                    </button>
                                </div>
                                <button
                                    type="button"
                                    className="home-quick-panel-link"
                                    onClick={() => { closeQuickPanel(); setMedPlanAddRequestId(0); setIsMedPlanModalOpen(true); }}
                                >
                                    {lang === 'ko' ? '관리' : t('nav.settings')}
                                </button>
                            </div>
                        </div>
                        {quickAllPlans.length === 0 ? (
                            <div className="home-quick-panel-plan-empty">
                                <span>{lang === 'ko' ? '등록된 복용 계획이 없어요' : 'No medication plans yet'}</span>
                                <button
                                    type="button"
                                    className="home-quick-panel-link"
                                    onClick={() => { closeQuickPanel(); setMedPlanAddRequestId(id => id + 1); setIsMedPlanModalOpen(true); }}
                                >
                                    {lang === 'ko' ? '추가' : t('btn.add')}
                                </button>
                            </div>
                        ) : (
                            <div className="home-quick-panel-plan-list">
                                {quickAllPlans.slice(0, 4).map(plan => {
                                    const st = quickPlanStatusById.get(plan.id);
                                    const planTitle = plan.alias || t(`ester.${plan.ester}`);
                                    const cadence = plan.mode === 'hours'
                                        ? (lang === 'ko' ? `${plan.intervalHours ?? 12}시간마다` : `Every ${plan.intervalHours ?? 12}h`)
                                        : plan.mode === 'days'
                                            ? (lang === 'ko' ? `${plan.everyDays ?? 1}일마다` : `Every ${plan.everyDays ?? 1}d`)
                                            : (lang === 'ko' ? '매일' : 'Daily');
                                    const sub = !plan.enabled
                                        ? (lang === 'ko' ? '꺼짐' : 'Off')
                                        : st?.nextDueUtcMs
                                            ? `${plan.dose} · ${formatQuickAlertTime(st.nextDueUtcMs)}`
                                            : `${plan.dose} · ${cadence}`;
                                    const quickEntry = quickPlanEntries.find(entry => entry.medPlanId === plan.id);
                                    return (
                                        <div key={plan.id} className={`home-quick-panel-plan${plan.enabled ? '' : ' is-off'}`}>
                                            <div className="home-quick-panel-plan-meta">
                                                <strong>{planTitle}</strong>
                                                <span>{sub}</span>
                                            </div>
                                            <div className="home-quick-panel-plan-actions">
                                                {plan.enabled && quickEntry && (
                                                    <button
                                                        type="button"
                                                        className="home-quick-panel-plan-log"
                                                        onClick={() => { logQuickPanelTemplate(quickEntry); closeQuickPanel(); }}
                                                    >
                                                        <SpriteIcon id={QUICK_ROUTE_ICON_ID[plan.route ?? 'oral'] ?? 'pill'} />
                                                        <span>{lang === 'ko' ? '기록' : 'Log'}</span>
                                                    </button>
                                                )}
                                                <Switch
                                                    checked={plan.enabled}
                                                    onChange={() => toggleQuickPlanEnabled(plan.id)}
                                                    label={planTitle}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Middle: One UI-style notification / alert center */}
                    <div className="home-quick-panel-alerts">
                        <div className="home-quick-panel-alerts-head">
                            <span>{lang === 'ko' ? '알림센터' : 'Notifications'}</span>
                            {quickAlertCount > 0 && (
                                <span className="home-quick-panel-badge">{quickAlertCount}</span>
                            )}
                        </div>
                        {quickAlertCount === 0 ? (
                            <div className="home-quick-panel-alert-empty">
                                <Icon icon={Clock3} size={15} />
                                <span>{lang === 'ko' ? '현재 표시할 알림이 없어요' : 'No active notifications'}</span>
                            </div>
                        ) : (
                            <div className="home-quick-panel-patches">
                                {quickPanelPatches.map(patch => (
                                    <div key={patch.id} className="home-quick-panel-patch">
                                        <div className="home-quick-panel-patch-meta">
                                            <strong>{t(`ester.${patch.ester}`)}</strong>
                                            <span>{elapsedQuickPatch(patch)}</span>
                                        </div>
                                        <button
                                            type="button"
                                            className="home-quick-panel-chip"
                                            onClick={() => { removeQuickPatch(patch); closeQuickPanel(); }}
                                        >
                                            <SpriteIcon id="peel" />
                                            <span>{t('home.patch.remove_action')}</span>
                                        </button>
                                    </div>
                                ))}
                                {quickPlanAlerts.map(({ plan, status, nextDueUtcMs }) => {
                                    const planTitle = plan.alias || t(`ester.${plan.ester}`);
                                    const statusText = status === 'overdue'
                                        ? (lang === 'ko' ? '예정 시간 지남' : 'Overdue')
                                        : status === 'due_soon'
                                            ? (lang === 'ko' ? '곧 예정' : 'Due soon')
                                            : (lang === 'ko' ? '다음 예정' : 'Upcoming');
                                    const dueLabel = nextDueUtcMs !== null ? `${statusText} · ${formatQuickAlertTime(nextDueUtcMs)}` : statusText;
                                    const quickEntry = quickPlanEntries.find(entry => entry.medPlanId === plan.id);
                                    return (
                                        <div key={plan.id} className={`home-quick-panel-alert${status === 'overdue' ? ' is-overdue' : status === 'due_soon' ? ' is-soon' : ''}`}>
                                            <div className="home-quick-panel-patch-meta">
                                                <strong>{planTitle}</strong>
                                                <span>{dueLabel}</span>
                                            </div>
                                            {quickEntry && (
                                                <button
                                                    type="button"
                                                    className="home-quick-panel-chip"
                                                    onClick={() => { logQuickPanelTemplate(quickEntry); closeQuickPanel(); }}
                                                >
                                                    <SpriteIcon id={QUICK_ROUTE_ICON_ID[plan.route ?? 'oral'] ?? 'pill'} />
                                                    <span>{lang === 'ko' ? '기록' : 'Log'}</span>
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Bottom (closest thumb reach): frequent quick-logging actions */}
                    <div className="home-quick-panel-freq">
                        <div className="home-quick-panel-row">
                            <button
                                type="button"
                                className="home-quick-panel-chip is-primary"
                                onClick={() => {
                                    closeQuickPanel();
                                    handleViewChange('history');
                                    window.setTimeout(() => setIsQuickAddOpen(true), 0);
                                }}
                            >
                                <span>+ {t('home.empty_cta')}</span>
                            </button>
                            {quickPanelTemplates.slice(0, 4).map(template => (
                                <button
                                    key={template.id}
                                    type="button"
                                    className="home-quick-panel-chip"
                                    onClick={() => { logQuickPanelTemplate(template); closeQuickPanel(); }}
                                >
                                    <SpriteIcon id={QUICK_ROUTE_ICON_ID[template.route] ?? 'pill'} />
                                    <span>{template.name}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    <button
                        type="button"
                        className="home-quick-panel-close"
                        aria-label={t('btn.close')}
                        onClick={closeQuickPanel}
                    />
                </section>
            </>, document.body)}
        </>
    );
};

/**
 * Where the browser lands after a provider authorization.
 *
 * Path-based rather than a view key, because the server redirects to a real URL and
 * the app must recognise it on a cold load — the user arrives from the provider with no
 * app state at all. Same approach as `/share`, which has the same constraint.
 *
 * The legacy `/auth/x/setup` path is still matched: the callback no longer sends anyone
 * there, but a browser holding an older redirect should land on the same screen rather
 * than on the app shell with a spent code in the address bar.
 */
const getAuthCallbackProvider = (): 'x' | 'google' | null => {
    if (/^\/auth\/x\/(callback|setup)\/?$/.test(window.location.pathname)) return 'x';
    if (/^\/auth\/google\/callback\/?$/.test(window.location.pathname)) return 'google';
    return null;
};

const getShareRoute = (): { isShareRoute: boolean; token: string | null } => {
    // Two shapes, both live: `/share#<token>` is what older builds handed out, and
    // `/share/<token>` is what the Core returns today. The path form is the one a
    // link copied from the app uses, so it has to be recognised here — otherwise
    // the SPA renders the app shell over a shared record.
    const match = /^\/share(?:\/([^/?#]+))?\/?$/.exec(window.location.pathname);
    if (!match) {
        return { isShareRoute: false, token: null };
    }

    const pathToken = match[1] ?? '';
    const fragmentToken = window.location.hash
        .slice(1)
        .replace(/^\/+/, '')
        .split(/[/?]/, 1)[0];

    return { isShareRoute: true, token: pathToken || fragmentToken || null };
};

const App = () => {
    const [shareRoute, setShareRoute] = useState(getShareRoute);
    const [authCallbackProvider, setAuthCallbackProvider] = useState(getAuthCallbackProvider);
    useEffect(() => {
        const updateRoute = () => {
            setShareRoute(getShareRoute());
            setAuthCallbackProvider(getAuthCallbackProvider());
        };
        const onNativeOAuthCallback = (event: Event) => {
            const raw = (event as CustomEvent<string>).detail;
            if (typeof raw !== 'string') return;
            try {
                const callback = new URL(raw);
                if (callback.protocol !== 'kira-hrt:' || callback.hostname !== 'oauth') return;
                const provider = callback.searchParams.get('provider');
                if (provider !== 'x' && provider !== 'google') return;
                const query = callback.search;
                window.history.replaceState(null, '', `/auth/${provider}/callback${query}`);
                updateRoute();
            } catch {
                // Ignore malformed deep links from other apps.
            }
        };
        window.addEventListener('hashchange', updateRoute);
        window.addEventListener('popstate', updateRoute);
        window.addEventListener('hrt-oauth-callback', onNativeOAuthCallback);
        return () => {
            window.removeEventListener('hashchange', updateRoute);
            window.removeEventListener('popstate', updateRoute);
            window.removeEventListener('hrt-oauth-callback', onNativeOAuthCallback);
        };
    }, []);

    /**
     * The provider landing is reached from an external redirect, so it must be handled
     * before anything that expects app state — including the onboarding gate, which
     * would otherwise intercept a brand-new social user and hide the setup they need.
     */
    if (authCallbackProvider) {
        return (
            <LanguageProvider>
                <HRTModeProvider>
                    <DialogProvider>
                        <CoreSessionProvider>
                            <ErrorBoundary>
                                <OAuthLanding provider={authCallbackProvider} navigate={(view, options) => {
                                    // The destination is persisted, not used here: this
                                    // route renders *instead of* the app shell, so it
                                    // cannot switch views in place, and the reload below
                                    // is what brings the shell back. Without persisting it,
                                    // every button landed on Home — including the one
                                    // that continues a sign-in.
                                    setAuthLandingIntent({ view, username: options?.username });
                                    // Replace, not push: the callback URL carries a
                                    // spent one-time code, and Back must not return to
                                    // a link that cannot work twice.
                                    window.history.replaceState(null, '', '/');
                                    setAuthCallbackProvider(null);
                                    window.location.reload();
                                }} />
                            </ErrorBoundary>
                        </CoreSessionProvider>
                    </DialogProvider>
                </HRTModeProvider>
            </LanguageProvider>
        );
    }
    return (
        <LanguageProvider>
            <HRTModeProvider>
                {/* The prototype sprite, mounted once for the whole tree: every
                    icon is `<svg class="i"><use href="#id"/></svg>`. */}
                <SvgDefs />
                {/* One session for the whole app, including the X landing below:
                    the callback stores a token that AppContent then reads, so two
                    instances would silently be two sessions. */}
                <CoreSessionProvider>
                    {shareRoute.isShareRoute ? (
                        <ErrorBoundary>
                            <PublicShare token={shareRoute.token} />
                        </ErrorBoundary>
                    ) : (
                        <DialogProvider>
                            <ErrorBoundary>
                                <AppContent />
                            </ErrorBoundary>
                        </DialogProvider>
                    )}
                    {/* Inside `LanguageProvider` for its copy, and outside `AppContent`
                        so a running form cannot unmount it. It renders nothing until a
                        new build is actually waiting. */}
                    <UpdateNotice />
                    <AnnouncementSheet />
                </CoreSessionProvider>
            </HRTModeProvider>
        </LanguageProvider>
    );
};

export default App;




