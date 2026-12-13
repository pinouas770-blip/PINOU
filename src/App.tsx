import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Flame,
  LogOut,
  Map as MapIcon,
  Plus,
  Route,
  ShieldCheck,
  X,
} from 'lucide-react';
import {AdminPanel} from './components/AdminPanel';
import {AuthScreen} from './components/AuthScreen';
import {DashboardPanel} from './components/DashboardPanel';
import {OfflineIndicator} from './components/OfflineIndicator';
import {Paris13Map} from './components/Paris13Map';
import {PWAInstallButton} from './components/PWAInstallButton';
import {QuickAddSheet} from './components/QuickAddSheet';
import {StreetsPanel} from './components/StreetsPanel';
import {dataStore, type AppDataState} from './services/dataStore';
import {
  getNotificationPermissionState,
  requestPushNotificationPermission,
  triggerDevicePushAlert,
} from './services/pushNotifications';
import type {BuildingMarker, SessionUser} from './types';
import {
  formatHour,
  PARIS_13_CENTER,
  reverseGeocodeParis13,
} from './utils/geo';

type AppView = 'carte' | 'tableau' | 'rues' | 'admin';

export default function App() {
  const [data, setData] = useState<AppDataState>({
    members: [],
    buildings: [],
    visits: [],
    streetClaims: [],
    alerts: [],
    syncMode: 'demo',
    loading: true,
    firestoreError: null,
  });

  // In-memory authenticated session (never persists Admin token in localStorage)
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [activeView, setActiveView] = useState<AppView>('carte');

  // GPS & Street detection
  const [userCoords, setUserCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [detectedStreet, setDetectedStreet] = useState('Avenue des Gobelins');
  const [locating, setLocating] = useState(false);

  // Quick Add Sheet ("+")
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [prefillBuilding, setPrefillBuilding] =
    useState<BuildingMarker | null>(null);

  // Live Push Alert Banner state
  const [dismissedAlertId, setDismissedAlertId] = useState<string | null>(null);
  const lastNotifiedAlertIdRef = useRef<string | null>(null);
  const initialMountTimeRef = useRef<number>(Date.now());
  const [notifPerm, setNotifPerm] = useState(getNotificationPermissionState());

  // Transient feedback toast (e.g., stock depleted, street claimed)
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: 'info' | 'warning' | 'success';
  } | null>(null);

  // Google Maps Demo Key quota exceeded banner state
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () =>
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const showFeedback = useCallback(
    (message: string, tone: 'info' | 'warning' | 'success' = 'info') => {
      setFeedback({message, tone});
    },
    []
  );

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(t);
  }, [feedback]);

  // Subscribe to real-time Firestore / Demo dataStore
  useEffect(() => {
    const unsubscribe = dataStore.subscribe((next) => {
      setData(next);
    });
    return unsubscribe;
  }, []);

  // Secure route guard: prevent Member role from accessing Admin route
  const navigateTo = useCallback(
    (target: AppView) => {
      if (target === 'admin' && currentUser?.role !== 'admin') {
        setActiveView('carte');
        showFeedback('Accès réservé à l’Administrateur.', 'warning');
        return;
      }
      setActiveView(target);
      window.location.hash = target;
    },
    [currentUser, showFeedback]
  );

  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace('#', '') as AppView;
      if (['carte', 'tableau', 'rues', 'admin'].includes(hash)) {
        if (hash === 'admin' && currentUser?.role !== 'admin') {
          setActiveView('carte');
          window.location.hash = 'carte';
        } else {
          setActiveView(hash);
        }
      }
    };
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, [currentUser]);

  // GPS locate helper
  const requestLocate = useCallback(() => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setUserCoords({lat, lng});
        const geo = await reverseGeocodeParis13(lat, lng);
        if (geo.streetName) {
          setDetectedStreet(geo.streetName);
        }
        setLocating(false);
      },
      () => {
        setUserCoords((prev) => prev || {lat: PARIS_13_CENTER[0], lng: PARIS_13_CENTER[1]});
        setLocating(false);
      },
      {enableHighAccuracy: true, timeout: 7000}
    );
  }, []);

  useEffect(() => {
    if (currentUser) {
      requestLocate();
    }
  }, [currentUser, requestLocate]);

  // Watch incoming real-time Push Alerts across all connected devices
  const latestAlert = data.alerts[0] || null;
  useEffect(() => {
    if (!currentUser || !latestAlert) return;

    if (lastNotifiedAlertIdRef.current !== latestAlert.id) {
      const isFreshBroadcast =
        latestAlert.createdAt >= initialMountTimeRef.current - 5000;
      lastNotifiedAlertIdRef.current = latestAlert.id;
      setDismissedAlertId((prev) => (prev === latestAlert.id ? prev : null));

      if (isFreshBroadcast) {
        triggerDevicePushAlert({
          title: `Alerte ${latestAlert.senderName} — Mivtsaïm 13e`,
          body: latestAlert.message,
          tag: latestAlert.id,
        });
      }
    }
  }, [latestAlert, currentUser]);

  const liveScores = useMemo(() => {
    const allumages = data.visits.filter(
      (v) => v.status === 'allumage_fait' || v.status === 'hanoukia_donnee'
    ).length;
    const hanoukiot = data.visits.filter(
      (v) => v.status === 'hanoukia_donnee'
    ).length;
    const immeubles = data.buildings.filter((b) => b.color === 'green').length;
    return {allumages, hanoukiot, immeubles};
  }, [data.visits, data.buildings]);

  const currentMemberRecord = useMemo(
    () =>
      currentUser?.role === 'member'
        ? data.members.find((m) => m.id === currentUser.memberId) || null
        : null,
    [currentUser, data.members]
  );

  // Unauthenticated -> Secure Login Screen
  if (!currentUser) {
    return (
      <>
        <AuthScreen
          members={data.members}
          syncMode={data.syncMode}
          loading={data.loading}
          onAuthenticated={(user) => {
            setCurrentUser(user);
            setActiveView(user.role === 'admin' ? 'admin' : 'carte');
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  const showActiveAlertBanner =
    latestAlert && dismissedAlertId !== latestAlert.id;

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: React.ComponentType<{className?: string}>;
  }> = [
    {id: 'carte', label: 'Carte', icon: MapIcon},
    {id: 'tableau', label: 'Tableau', icon: BarChart3},
    {id: 'rues', label: 'Rues', icon: Route},
    ...(currentUser.role === 'admin'
      ? [{id: 'admin' as AppView, label: 'Admin', icon: ShieldCheck}]
      : []),
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-[#070B14] text-slate-100">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Compact Sticky Top Bar (52px) */}
      <header className="sticky top-0 z-30 h-[52px] border-b border-slate-800 bg-[#0B1120]/95 backdrop-blur-md px-3 sm:px-6">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Title */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <Flame className="h-5 w-5 text-amber-400 shrink-0" />
            <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
              Mivtsaïm 13e
            </span>
          </div>

          {/* Zone 2: Desktop Single-line Nav Links */}
          <nav
            className="hidden lg:flex items-center gap-6 text-sm font-medium"
            aria-label="Navigation principale"
          >
            {navItems.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`py-1.5 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'border-amber-400 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: User & Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />

            {notifPerm === 'default' && (
              <button
                type="button"
                onClick={async () => {
                  const res = await requestPushNotificationPermission();
                  setNotifPerm(res);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 text-amber-400 hover:bg-slate-800"
                title="Activer les notifications Push"
                aria-label="Activer les notifications Push"
              >
                <Bell className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setCurrentUser(null);
                setActiveView('carte');
                window.location.hash = '';
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0F1626] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
              title="Se déconnecter"
            >
              <span className="max-w-[84px] truncate">{currentUser.name}</span>
              <LogOut className="h-3.5 w-3.5 text-slate-400" />
            </button>
          </div>
        </div>
      </header>

      {/* Live Push Alert Banner (Dismissible, across all connected devices) */}
      {showActiveAlertBanner && (
        <div
          role="alert"
          className="border-b border-amber-400/40 bg-amber-400 text-slate-950 px-3 py-2 sm:px-6"
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Bell className="h-4 w-4 shrink-0" />
              <p className="text-xs sm:text-sm font-bold leading-snug">
                {latestAlert.message}
                <span className="ml-2 font-normal text-slate-800">
                  · {latestAlert.senderName} à {formatHour(latestAlert.createdAt)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDismissedAlertId(latestAlert.id)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
              aria-label="Masquer l’alerte"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Feedback Toast */}
      {feedback && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[1200] w-[92%] max-w-md">
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-2xl ${
              feedback.tone === 'warning'
                ? 'border-rose-500/50 bg-rose-950/95 text-rose-100'
                : feedback.tone === 'success'
                ? 'border-emerald-500/50 bg-emerald-950/95 text-emerald-100'
                : 'border-sky-500/50 bg-slate-900/95 text-sky-100'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.tone === 'warning' && (
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-400 hover:text-white"
              aria-label="Fermer le message"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col pb-20 lg:pb-6">
        {activeView === 'carte' && (
          <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col lg:p-4 lg:gap-4">
            {/* Motivating Live Scoreboard Strip at top of main screen */}
            <div className="grid grid-cols-3 lg:hidden border-b border-slate-800 bg-[#0B1120] px-3 py-2 text-center">
              <button
                type="button"
                onClick={() => navigateTo('tableau')}
                className="py-1"
              >
                <p className="font-mono-nums text-lg font-bold text-amber-400">
                  {liveScores.allumages}
                </p>
                <p className="text-[11px] text-slate-400">Allumages</p>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('tableau')}
                className="py-1 border-x border-slate-800"
              >
                <p className="font-mono-nums text-lg font-bold text-sky-400">
                  {liveScores.hanoukiot}
                </p>
                <p className="text-[11px] text-slate-400">
                  Hanoukiot
                  {currentMemberRecord
                    ? ` (${currentMemberRecord.stockHanoukiot} rest.)`
                    : ''}
                </p>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('tableau')}
                className="py-1"
              >
                <p className="font-mono-nums text-lg font-bold text-emerald-400">
                  {liveScores.immeubles}
                </p>
                <p className="text-[11px] text-slate-400">Immeubles</p>
              </button>
            </div>

            {/* Desktop 2-column split: Map left, Scoreboard & Stock right */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 lg:gap-5 min-h-[calc(100dvh-180px)]">
              <div className="lg:col-span-7 xl:col-span-8 flex flex-col min-h-[480px] lg:h-[calc(100dvh-130px)]">
                <Paris13Map
                  buildings={data.buildings}
                  visits={data.visits}
                  streetClaims={data.streetClaims}
                  members={data.members}
                  currentUser={currentUser}
                  detectedStreet={detectedStreet}
                  onDetectedStreetChange={setDetectedStreet}
                  userCoords={userCoords}
                  onRequestLocate={requestLocate}
                  locating={locating}
                  onOpenQuickAddForBuilding={(b) => {
                    setPrefillBuilding(b);
                    setQuickAddOpen(true);
                  }}
                  onFeedback={showFeedback}
                />
              </div>

              <aside className="hidden lg:block lg:col-span-5 xl:col-span-4 overflow-y-auto max-h-[calc(100dvh-100px)] pr-1">
                <DashboardPanel
                  members={data.members}
                  buildings={data.buildings}
                  visits={data.visits}
                  currentUser={currentUser}
                />
              </aside>
            </div>
          </div>
        )}

        {activeView === 'tableau' && (
          <div className="mx-auto w-full max-w-4xl px-4 py-5">
            <DashboardPanel
              members={data.members}
              buildings={data.buildings}
              visits={data.visits}
              currentUser={currentUser}
            />
          </div>
        )}

        {activeView === 'rues' && (
          <div className="mx-auto w-full max-w-4xl px-4 py-5">
            <StreetsPanel
              streetClaims={data.streetClaims}
              members={data.members}
              currentUser={currentUser}
              detectedStreet={detectedStreet}
              onDetectedStreetChange={setDetectedStreet}
              onFeedback={showFeedback}
            />
          </div>
        )}

        {activeView === 'admin' && currentUser.role === 'admin' && (
          <div className="mx-auto w-full max-w-4xl px-4 py-5">
            <AdminPanel
              currentUser={currentUser}
              members={data.members}
              buildings={data.buildings}
              visits={data.visits}
              streetClaims={data.streetClaims}
              alerts={data.alerts}
              onFeedback={showFeedback}
            />
          </div>
        )}
      </main>

      {/* Large One-Handed Floating "+" Button */}
      <button
        type="button"
        onClick={() => {
          setPrefillBuilding(null);
          setQuickAddOpen(true);
        }}
        aria-label="Ajout terrain rapide"
        title="Enregistrer un foyer ou un immeuble"
        className="fixed bottom-20 right-4 lg:bottom-8 lg:right-8 z-[450] flex h-14 w-14 items-center justify-center rounded-full bg-amber-400 text-slate-950 shadow-[0_8px_28px_rgba(245,184,65,0.45)] hover:bg-amber-300 active:scale-95 transition-transform"
      >
        <Plus className="h-7 w-7 stroke-[2.75]" />
      </button>

      {/* Mobile Bottom Navigation Bar (64px) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe border-t border-slate-800 bg-[#0B1120]/95 backdrop-blur-md"
        aria-label="Navigation mobile"
      >
        <div
          className={`grid h-full items-center ${
            navItems.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex h-full flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[11px] font-medium tracking-tight">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Ultra-Fast Field Quick Add Sheet */}
      <QuickAddSheet
        isOpen={quickAddOpen}
        onClose={() => {
          setQuickAddOpen(false);
          setPrefillBuilding(null);
        }}
        currentUser={currentUser}
        buildings={data.buildings}
        prefillBuilding={prefillBuilding}
        onSaved={({
          depletedHanoukiot,
          remainingHanoukiot,
          validatedWholeBuilding,
        }) => {
          if (depletedHanoukiot) {
            showFeedback(
              'Alerte stock : il vous reste 0 Hanoukia ! Contactez l’Admin ou un point de ravitaillement.',
              'warning'
            );
          } else if (validatedWholeBuilding) {
            showFeedback(
              'Immeuble validé en VERT sur la carte en temps réel !',
              'success'
            );
          } else {
            showFeedback(
              `Foyer enregistré. Hanoukiot restantes : ${remainingHanoukiot}`,
              'success'
            );
          }
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
