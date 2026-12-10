import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowRight,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  Search,
  Sparkles,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { auth, db } from './firebase';
import {
  AppView,
  AssistantAction,
  AssistantDraftReport,
  BOOTSTRAPPED_ADMIN_EMAIL,
  CampusAnnouncement,
  CampusItem,
  ClaimRequest,
  DeviceBeacon,
  ITEM_CATEGORIES,
  ItemCategory,
  ItemMatch,
  NotificationLog,
  UserProfile,
} from './types';
import {
  ensureUserProfile,
  timestampToMillis,
  updateMatchStatus,
} from './services/campusService';
import { buildAssistantContextSnapshot } from './services/assistantService';
import { ItemImage } from './components/ItemImage';
import { VoiceNavigator } from './components/VoiceNavigator';
import { useLocalization } from './i18n/localization';
import { handleTablistKeyDown } from './hooks/useTablistKeyboard';
import { readLocalCache, writeLocalCache } from './utils/network';

const AuthPanel = lazy(() =>
  import('./components/AuthPanel').then((m) => ({ default: m.AuthPanel }))
);
const ReportItemModal = lazy(() =>
  import('./components/ReportItemModal').then((m) => ({ default: m.ReportItemModal }))
);
const ItemDetailModal = lazy(() =>
  import('./components/ItemDetailModal').then((m) => ({ default: m.ItemDetailModal }))
);
const ClaimsView = lazy(() =>
  import('./components/ClaimsView').then((m) => ({ default: m.ClaimsView }))
);
const AlertsView = lazy(() =>
  import('./components/AlertsView').then((m) => ({ default: m.AlertsView }))
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const LiveLocatorView = lazy(() =>
  import('./components/LiveLocatorView').then((m) => ({ default: m.LiveLocatorView }))
);
const SmartAssistantDrawer = lazy(() =>
  import('./components/SmartAssistantDrawer').then((m) => ({ default: m.SmartAssistantDrawer }))
);

export default function App() {
  const { t, locale, formatNumber, formatPercent, formatDateISO, translateCategory } = useLocalization();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [activeView, setActiveView] = useState<AppView>('browse');
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [reportModalType, setReportModalType] = useState<'lost' | 'found' | null>(null);
  const [reportDraft, setReportDraft] = useState<AssistantDraftReport | null>(null);
  const [selectedItem, setSelectedItem] = useState<CampusItem | null>(null);

  const [items, setItems] = useState<CampusItem[]>(
    () => readLocalCache<CampusItem[]>('campusfind_cached_items') || []
  );
  const [itemsLoading, setItemsLoading] = useState(
    () => !(readLocalCache<CampusItem[]>('campusfind_cached_items')?.length)
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [matches, setMatches] = useState<ItemMatch[]>([]);
  const [claims, setClaims] = useState<ClaimRequest[]>([]);
  const [beacons, setBeacons] = useState<DeviceBeacon[]>([]);
  const [focusedMapItemId, setFocusedMapItemId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [announcements, setAnnouncements] = useState<CampusAnnouncement[]>(
    () => readLocalCache<CampusAnnouncement[]>('campusfind_cached_announcements') || []
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found' | 'returned'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ItemCategory>('all');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });
  const [highContrast, setHighContrast] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  const isVerified = Boolean(user && (user.emailVerified || emailVerified));
  const isAdmin = Boolean(
    isVerified &&
      user &&
      (profile?.role === 'admin' ||
        user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase())
  );

  // Sync dark mode class & persistence
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('campusfind_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  // Sync high-contrast class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('high-contrast', highContrast);
  }, [highContrast]);

  // Monitor network connectivity for graceful offline/slow-network notices
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onGmpQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('gmp-quota-exceeded', onGmpQuota);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('gmp-quota-exceeded', onGmpQuota);
    };
  }, []);

  // Auth listener & profile sync
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setEmailVerified(Boolean(nextUser?.emailVerified));
      if (nextUser) {
        try {
          const loaded = await ensureUserProfile(nextUser);
          setProfile(loaded);
        } catch {
          setProfile(null);
        }
      } else {
        setProfile(null);
        setActiveView('browse');
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Live profile listener once verified
  useEffect(() => {
    if (!authReady || !user || !isVerified) return;
    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          const isBootAdmin =
            user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
          setProfile({
            ...data,
            role: isBootAdmin ? 'admin' : data.role,
          });
        }
      },
      () => {
        // Ignore transient permission errors before token propagation
      }
    );
    return unsubProfile;
  }, [authReady, user, isVerified]);

  // Guard admin view if role changes or user is not admin
  useEffect(() => {
    if (authReady && activeView === 'admin' && !isAdmin) {
      setActiveView('browse');
    }
  }, [authReady, activeView, isAdmin]);

  // Public Campus Items & Announcements listeners (with local cache & non-fatal network fallback)
  useEffect(() => {
    const itemsQuery = query(
      collection(db, 'items'),
      where('visibility', '==', 'campus'),
      limit(80)
    );
    const unsubItems = onSnapshot(
      itemsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CampusItem)
          .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
        setItems(list);
        writeLocalCache('campusfind_cached_items', list);
        setCatalogError(null);
        setItemsLoading(false);
      },
      (error) => {
        setItemsLoading(false);
        setCatalogError(
          error instanceof Error
            ? `Unable to sync live campus items (${error.message}). Showing any saved items.`
            : 'Unable to sync live campus items right now. Please check your internet connection.'
        );
      }
    );

    const annQuery = query(
      collection(db, 'announcements'),
      where('priority', 'in', ['normal', 'urgent']),
      limit(20)
    );
    const unsubAnn = onSnapshot(
      annQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CampusAnnouncement)
          .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
        setAnnouncements(list);
        writeLocalCache('campusfind_cached_announcements', list);
      },
      () => {
        // Keep cached announcements if offline or temporarily unreachable
      }
    );

    return () => {
      unsubItems();
      unsubAnn();
    };
  }, []);

  // Authenticated scoped listeners (matches, claims, notifications)
  useEffect(() => {
    if (!authReady || !user) {
      setMatches([]);
      setClaims([]);
      setBeacons([]);
      setNotifications([]);
      return;
    }

    const uid = user.uid;
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'beacons'), where('ownerId', '==', uid), limit(25)),
        (snap) => {
          setBeacons(
            snap.docs
              .map((d) => d.data() as DeviceBeacon)
              .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt))
          );
        },
        () => {
          // Keep UI clean if beacons fail transiently before email verification
        }
      )
    );

    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'matches'), limit(80)),
          (snap) => {
            setMatches(
              snap.docs
                .map((d) => d.data() as ItemMatch)
                .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt))
            );
          },
          (err) => setCatalogError(`Unable to sync matches (${err.message}).`)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'claims'), limit(80)),
          (snap) => {
            setClaims(
              snap.docs
                .map((d) => d.data() as ClaimRequest)
                .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt))
            );
          },
          (err) => setCatalogError(`Unable to sync claims (${err.message}).`)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'notifications'), limit(60)),
          (snap) => {
            setNotifications(
              snap.docs
                .map((d) => d.data() as NotificationLog)
                .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt))
            );
          },
          (err) => setCatalogError(`Unable to sync notifications (${err.message}).`)
        )
      );
    } else {
      let lostMatches: ItemMatch[] = [];
      let foundMatches: ItemMatch[] = [];
      const mergeMatches = () => {
        const byId = new Map<string, ItemMatch>();
        for (const m of [...lostMatches, ...foundMatches]) byId.set(m.id, m);
        setMatches(Array.from(byId.values()).sort((a, b) => b.score - a.score));
      };

      unsubs.push(
        onSnapshot(
          query(collection(db, 'matches'), where('lostOwnerId', '==', uid), limit(40)),
          (snap) => {
            lostMatches = snap.docs.map((d) => d.data() as ItemMatch);
            mergeMatches();
          },
          (err) => setCatalogError(`Unable to sync matches (${err.message}).`)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'matches'), where('foundOwnerId', '==', uid), limit(40)),
          (snap) => {
            foundMatches = snap.docs.map((d) => d.data() as ItemMatch);
            mergeMatches();
          },
          (err) => setCatalogError(`Unable to sync matches (${err.message}).`)
        )
      );

      let asClaimant: ClaimRequest[] = [];
      let asFinder: ClaimRequest[] = [];
      const mergeClaims = () => {
        const byId = new Map<string, ClaimRequest>();
        for (const c of [...asClaimant, ...asFinder]) byId.set(c.id, c);
        setClaims(
          Array.from(byId.values()).sort(
            (a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt)
          )
        );
      };

      unsubs.push(
        onSnapshot(
          query(collection(db, 'claims'), where('claimantId', '==', uid), limit(40)),
          (snap) => {
            asClaimant = snap.docs.map((d) => d.data() as ClaimRequest);
            mergeClaims();
          },
          (err) => setCatalogError(`Unable to sync claims (${err.message}).`)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'claims'), where('finderId', '==', uid), limit(40)),
          (snap) => {
            asFinder = snap.docs.map((d) => d.data() as ClaimRequest);
            mergeClaims();
          },
          (err) => setCatalogError(`Unable to sync claims (${err.message}).`)
        )
      );

      let directNotifs: NotificationLog[] = [];
      let campusNotifs: NotificationLog[] = [];
      const mergeNotifs = () => {
        const byId = new Map<string, NotificationLog>();
        for (const n of [...directNotifs, ...campusNotifs]) byId.set(n.id, n);
        setNotifications(
          Array.from(byId.values()).sort(
            (a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt)
          )
        );
      };

      unsubs.push(
        onSnapshot(
          query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(40)),
          (snap) => {
            directNotifs = snap.docs.map((d) => d.data() as NotificationLog);
            mergeNotifs();
          },
          (err) => setCatalogError(`Unable to sync alerts (${err.message}).`)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'notifications'), where('recipientId', '==', 'campus_all'), limit(20)),
          (snap) => {
            campusNotifs = snap.docs.map((d) => d.data() as NotificationLog);
            mergeNotifs();
          },
          () => {
            // Keep UI responsive even if campus notifications fail transiently
          }
        )
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user, isVerified, isAdmin]);

  const currentSelectedItem = useMemo(() => {
    if (!selectedItem) return null;
    return items.find((it) => it.id === selectedItem.id) || selectedItem;
  }, [items, selectedItem]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter === 'lost' && item.type !== 'lost') return false;
      if (typeFilter === 'found' && item.type !== 'found') return false;
      if (typeFilter === 'returned' && item.status !== 'returned') return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.color.toLowerCase().includes(q) ||
        (item.brand || '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, typeFilter, categoryFilter]);

  const myItems = useMemo(
    () => (user ? items.filter((it) => it.reporterId === user.uid) : []),
    [items, user]
  );

  const mySuggestedMatches = useMemo(
    () => matches.filter((m) => m.status !== 'dismissed'),
    [matches]
  );

  const kpiStats = useMemo(() => {
    const activeLost = items.filter((i) => i.type === 'lost' && i.status !== 'returned').length;
    const activeFound = items.filter((i) => i.type === 'found' && i.status !== 'returned').length;
    const returned = items.filter((i) => i.status === 'returned').length;
    const activeMatches = matches.filter((m) => m.status !== 'dismissed').length;
    return { activeLost, activeFound, returned, activeMatches };
  }, [items, matches]);

  const handleOpenReport = (type: 'lost' | 'found', draft: AssistantDraftReport | null = null) => {
    if (!isOnline) {
      setStatusBanner(t.offlineNotice);
      return;
    }
    if (!isVerified) {
      setShowAuthModal(true);
      return;
    }
    setReportDraft(draft);
    setReportModalType(type);
  };

  const topMatchScoreByItemId = useMemo(() => {
    const scoreMap = new Map<string, number>();
    for (const m of matches) {
      if (m.status === 'dismissed') continue;
      const prevLost = scoreMap.get(m.lostItemId);
      if (prevLost === undefined || m.score > prevLost) {
        scoreMap.set(m.lostItemId, m.score);
      }
      const prevFound = scoreMap.get(m.foundItemId);
      if (prevFound === undefined || m.score > prevFound) {
        scoreMap.set(m.foundItemId, m.score);
      }
    }
    return scoreMap;
  }, [matches]);

  const assistantContext = useMemo(
    () =>
      buildAssistantContextSnapshot({
        user,
        isVerified,
        isAdmin,
        profile,
        activeView,
        locale,
        darkMode,
        searchQuery,
        typeFilter,
        categoryFilter,
        items,
        matches,
        claims,
        beacons,
        announcements,
      }),
    [
      user,
      isVerified,
      isAdmin,
      profile,
      activeView,
      locale,
      darkMode,
      searchQuery,
      typeFilter,
      categoryFilter,
      items,
      matches,
      claims,
      beacons,
      announcements,
    ]
  );

  const handleAssistantAction = (action: AssistantAction) => {
    if (action.type === 'filter_catalog') {
      if (action.searchQuery !== undefined) setSearchQuery(action.searchQuery);
      if (action.typeFilter) setTypeFilter(action.typeFilter);
      if (action.categoryFilter) setCategoryFilter(action.categoryFilter);
      setActiveView('browse');
      setAssistantOpen(false);
      return;
    }

    if (action.type === 'inspect_item' && action.itemId) {
      const target = items.find((i) => i.id === action.itemId);
      if (target) {
        setSelectedItem(target);
        setAssistantOpen(false);
      } else {
        setStatusBanner('That item is no longer in the active catalog.');
      }
      return;
    }

    if (action.type === 'open_report') {
      setAssistantOpen(false);
      handleOpenReport(action.reportType || 'lost');
      return;
    }

    if (action.type === 'navigate' && action.view) {
      if (action.view !== 'browse' && action.view !== 'locator' && !user) {
        setAssistantOpen(false);
        setShowAuthModal(true);
        return;
      }
      if (action.view === 'admin' && !isAdmin) {
        setStatusBanner('Admin analytics are restricted to campus administrators.');
        return;
      }
      setActiveView(action.view);
      setAssistantOpen(false);
      return;
    }

    if (action.type === 'open_auth') {
      setAssistantOpen(false);
      setShowAuthModal(true);
      return;
    }

    if (action.type === 'toggle_theme') {
      setDarkMode((d) => !d);
    }
  };

  const handleApplyAssistantDraft = (draft: AssistantDraftReport) => {
    setAssistantOpen(false);
    handleOpenReport(draft.type, draft);
  };

  const handleAuthenticated = async () => {
    const current = auth.currentUser;
    if (!current) return;
    try {
      await current.reload();
      await current.getIdToken(true);
      setUser(auth.currentUser);
      setEmailVerified(Boolean(auth.currentUser?.emailVerified));
      if (auth.currentUser) {
        const loaded = await ensureUserProfile(auth.currentUser);
        setProfile(loaded);
      }
      setStatusBanner('Signed in with verified email. Full reporting and claim features enabled.');
    } catch (err) {
      setStatusBanner(
        err instanceof Error ? err.message : 'Account verified, please refresh if features remain locked.'
      );
    }
  };

  const handleUpdateMatch = async (matchId: string, status: 'confirmed' | 'dismissed') => {
    try {
      await updateMatchStatus(matchId, status);
      setStatusBanner(
        status === 'confirmed'
          ? 'Match confirmed! Open the item to schedule a pickup.'
          : 'Match suggestion dismissed.'
      );
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Could not update match status.');
    }
  };

  const readPageSummary = () => {
    return `CampusFind currently tracks ${kpiStats.activeLost} open lost items, ${kpiStats.activeFound} found items, and ${kpiStats.returned} returned items. You are viewing ${activeView} with ${filteredItems.length} items shown.`;
  };

  const latestAnnouncement = announcements[0];

  return (
    <div className="min-h-screen liquid-canvas text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200">
      <a href="#main-content" className="skip-link">
        {t.skipToMain}
      </a>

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

      {/* Strict 3-Zone Top Bar Contract with Liquid Glass Frost */}
      <header className="sticky top-0 z-30 border-b border-white/70 dark:border-white/15 bg-white/85 dark:bg-slate-950/85 backdrop-blur-xl shadow-[inset_0_-1px_0_0_rgba(15,23,42,0.06)] dark:shadow-[inset_0_-1px_0_0_rgba(255,255,255,0.08)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-[4rem] flex items-center justify-between gap-3 sm:gap-6">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveView('browse')}
            className="min-h-[2.75rem] sm:min-h-[2.5rem] px-1 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white shrink-0 rounded-lg"
          >
            {t.brandName}
          </button>

          {/* Zone 2: Clean nav links (flexible wrapping for longer locales) */}
          <nav aria-label="Primary navigation" className="hidden md:flex flex-wrap items-center gap-x-5 gap-y-1 text-sm font-medium min-w-0">
            <button
              type="button"
              aria-current={activeView === 'browse' ? 'page' : undefined}
              onClick={() => setActiveView('browse')}
              className={`min-h-[2.5rem] py-1 border-b-2 transition-colors leading-snug ${
                activeView === 'browse'
                  ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.navBrowse}
            </button>
            <button
              type="button"
              aria-current={activeView === 'locator' ? 'page' : undefined}
              onClick={() => setActiveView('locator')}
              className={`min-h-[2.5rem] py-1 border-b-2 transition-colors leading-snug ${
                activeView === 'locator'
                  ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.navLocator}
            </button>
            <button
              type="button"
              aria-current={activeView === 'my-items' ? 'page' : undefined}
              onClick={() => {
                if (!user) setShowAuthModal(true);
                else setActiveView('my-items');
              }}
              className={`min-h-[2.5rem] py-1 border-b-2 transition-colors leading-snug ${
                activeView === 'my-items'
                  ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.navMyItems}
            </button>
            <button
              type="button"
              aria-current={activeView === 'claims' ? 'page' : undefined}
              onClick={() => {
                if (!user) setShowAuthModal(true);
                else setActiveView('claims');
              }}
              className={`min-h-[2.5rem] py-1 border-b-2 transition-colors leading-snug ${
                activeView === 'claims'
                  ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.navClaims}
            </button>
            <button
              type="button"
              aria-current={activeView === 'alerts' ? 'page' : undefined}
              onClick={() => {
                if (!user) setShowAuthModal(true);
                else setActiveView('alerts');
              }}
              className={`min-h-[2.5rem] py-1 border-b-2 transition-colors leading-snug ${
                activeView === 'alerts'
                  ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.navAlerts}
            </button>
            {isAdmin && (
              <button
                type="button"
                aria-current={activeView === 'admin' ? 'page' : undefined}
                onClick={() => setActiveView('admin')}
                className={`min-h-[2.5rem] py-1 border-b-2 transition-colors leading-snug ${
                  activeView === 'admin'
                    ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.navAdmin}
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {isVerified ? (
              <button
                type="button"
                onClick={() => handleOpenReport('lost')}
                className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center justify-center gap-2 px-3.5 sm:px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 transition-colors shadow-sm text-center leading-snug"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t.reportItem}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center justify-center gap-2 px-3.5 sm:px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-700 rounded-xl hover:bg-slate-800 dark:hover:bg-blue-600 transition-colors text-center leading-snug"
              >
                <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{user ? t.verifyEmail : t.signIn}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden flex items-center gap-2 px-4 py-1.5 border-t border-slate-200/70 dark:border-white/15 overflow-x-auto text-xs font-medium"
        >
          {(['browse', 'locator', 'my-items', 'claims', 'alerts'] as AppView[]).map((viewKey) => (
            <button
              key={viewKey}
              type="button"
              aria-current={activeView === viewKey ? 'page' : undefined}
              onClick={() => {
                if (viewKey !== 'browse' && viewKey !== 'locator' && !user) setShowAuthModal(true);
                else setActiveView(viewKey);
              }}
              className={`min-h-[2.75rem] px-3 whitespace-nowrap shrink-0 rounded-lg ${
                activeView === viewKey
                  ? 'text-blue-700 dark:text-blue-300 font-semibold underline underline-offset-4'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {viewKey === 'browse'
                ? t.navBrowse
                : viewKey === 'locator'
                  ? t.navLocator
                  : viewKey === 'my-items'
                    ? t.navMyItems
                    : viewKey === 'claims'
                      ? t.navClaims
                      : t.navAlerts}
            </button>
          ))}
          {isAdmin && (
            <button
              type="button"
              aria-current={activeView === 'admin' ? 'page' : undefined}
              onClick={() => setActiveView('admin')}
              className={`min-h-[2.75rem] px-3 whitespace-nowrap shrink-0 rounded-lg ${
                activeView === 'admin'
                  ? 'text-blue-700 dark:text-blue-300 font-semibold underline underline-offset-4'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {t.navAdmin}
            </button>
          )}
        </nav>
      </header>

      {/* Main Content Container */}
      <main id="main-content" tabIndex={-1} className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 focus:outline-none">
        {/* Voice, Dark Mode & Accessibility Bar */}
        <VoiceNavigator
          isAdmin={isAdmin}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          highContrast={highContrast}
          onToggleHighContrast={() => setHighContrast((c) => !c)}
          onNavigate={(v) => {
            if (v !== 'browse' && v !== 'locator' && !user) {
              setShowAuthModal(true);
            } else {
              setActiveView(v);
            }
          }}
          onOpenReport={(t) => handleOpenReport(t)}
          onOpenAuth={() => setShowAuthModal(true)}
          onSetSearch={setSearchQuery}
          onSetTypeFilter={(t) => setTypeFilter(t)}
          onSetCategoryFilter={setCategoryFilter}
          onReadSummary={readPageSummary}
        />

        {/* Workspace Account & Quick Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            {user ? (
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <UserIcon className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
                <span className="font-medium text-slate-900 dark:text-slate-100 wrap-anywhere">
                  {profile?.displayName || user.displayName || user.email}
                </span>
                <span aria-hidden="true">·</span>
                <span>{isAdmin ? t.campusAdmin : t.studentAccount}</span>
                {!isVerified && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setShowAuthModal(true)}
                      className="min-h-[2.75rem] sm:min-h-[2.25rem] text-amber-800 dark:text-amber-300 font-semibold underline"
                    >
                      {t.verificationRequired}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <span className="wrap-anywhere">{t.guestBanner}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="min-h-[2.75rem] sm:min-h-[2.25rem] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-blue-800 dark:text-blue-200 bg-blue-500/10 dark:bg-blue-500/20 border border-blue-600/30 dark:border-blue-400/30 rounded-xl hover:bg-blue-500/20 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.assistantLabel}</span>
            </button>
            {isVerified && (
              <button
                type="button"
                onClick={() => handleOpenReport('found')}
                className="min-h-[2.75rem] sm:min-h-[2.25rem] text-slate-800 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-300 font-medium underline underline-offset-4"
              >
                {t.postFoundItem}
              </button>
            )}
            {user && (
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="min-h-[2.75rem] sm:min-h-[2.25rem] inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t.signOut}</span>
              </button>
            )}
          </div>
        </div>

        {/* Offline Connection Notice */}
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="liquid-glass rounded-2xl px-4 py-3 flex items-center gap-3 text-sm text-amber-950 dark:text-amber-100 border-amber-500/40"
          >
            <WifiOff className="w-4 h-4 text-amber-800 dark:text-amber-300 shrink-0" aria-hidden="true" />
            <span className="wrap-anywhere">{t.offlineNotice}</span>
          </div>
        )}

        {/* Catalog Loading Error Alert */}
        {catalogError && (
          <div
            role="alert"
            aria-live="assertive"
            className="liquid-glass rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-sm text-red-900 dark:text-red-100 border-red-500/40"
          >
            <span className="min-w-0 wrap-anywhere">{catalogError}</span>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[2.75rem] sm:min-h-[2.25rem] px-3 py-1 text-xs font-medium text-white bg-red-700 rounded-lg hover:bg-red-600 shrink-0"
            >
              {t.retry}
            </button>
          </div>
        )}

        {/* Status Feedback Banner */}
        {statusBanner && (
          <div
            role="status"
            aria-live="polite"
            className="liquid-glass rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-sm text-blue-950 dark:text-blue-100 border-blue-500/40"
          >
            <span className="min-w-0 wrap-anywhere">{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="min-h-[2.75rem] sm:min-h-[2.25rem] px-2 text-xs font-medium text-blue-800 dark:text-blue-200 hover:text-blue-950 dark:hover:text-white shrink-0 underline"
            >
              {t.dismiss}
            </button>
          </div>
        )}

        {/* Latest Campus Announcement Strip */}
        {latestAnnouncement && activeView === 'browse' && (
          <section
            aria-label="Latest campus announcement"
            className="liquid-glass rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 min-w-0 wrap-anywhere">
              <span
                className={`font-semibold me-2 ${
                  latestAnnouncement.priority === 'urgent'
                    ? 'text-red-800 dark:text-red-300'
                    : 'text-blue-800 dark:text-blue-300'
                }`}
              >
                {latestAnnouncement.priority === 'urgent' ? 'Urgent Campus Notice:' : 'Campus Notice:'}
              </span>
              <span className="font-medium">{latestAnnouncement.title}</span>
              <span className="text-slate-700 dark:text-slate-300 ms-2">— {latestAnnouncement.body}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!user) setShowAuthModal(true);
                else setActiveView('alerts');
              }}
              className="min-h-[2.75rem] sm:min-h-[2.25rem] text-xs font-medium text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-200 underline underline-offset-4 shrink-0"
            >
              {t.viewAllAlerts}
            </button>
          </section>
        )}

        {/* VIEW 1: BROWSE CATALOG */}
        {activeView === 'browse' && (
          <div className="space-y-6">
            {/* Hero Summary & 4-Column KPI Row */}
            <section aria-labelledby="hero-heading" className="liquid-glass rounded-2xl p-5 sm:p-6 space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                <div className="max-w-2xl space-y-2 min-w-0">
                  <h1 id="hero-heading" className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight text-balance wrap-anywhere">
                    {t.heroTitle}
                  </h1>
                  <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed wrap-anywhere">
                    {t.heroSubtitle}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenReport('lost')}
                    className="min-h-[2.75rem] px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 transition-colors shadow-sm text-center leading-snug"
                  >
                    {t.reportLost}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenReport('found')}
                    className="min-h-[2.75rem] px-4 py-2.5 text-sm font-medium text-slate-900 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15 transition-colors text-center leading-snug"
                  >
                    {t.reportFound}
                  </button>
                </div>
              </div>

              <dl
                aria-label="Campus recovery summary"
                className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-slate-200/80 dark:border-white/15"
              >
                <div className="min-w-0">
                  <dt className="text-xs text-slate-600 dark:text-slate-300 block wrap-anywhere">
                    {t.kpiOpenLost}
                  </dt>
                  <dd className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatNumber(kpiStats.activeLost)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-slate-600 dark:text-slate-300 block wrap-anywhere">
                    {t.kpiFoundAwaiting}
                  </dt>
                  <dd className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatNumber(kpiStats.activeFound)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-slate-600 dark:text-slate-300 block wrap-anywhere">
                    {t.kpiReturned}
                  </dt>
                  <dd className="text-2xl font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                    {formatNumber(kpiStats.returned)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-slate-600 dark:text-slate-300 block wrap-anywhere">
                    {t.kpiActiveMatches}
                  </dt>
                  <dd className="text-2xl font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                    {formatNumber(kpiStats.activeMatches)}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Search & Filter Toolbar */}
            <section aria-label="Search and filter catalog" className="space-y-2">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <div
                    role="tablist"
                    aria-label="Filter items by status or type"
                    className="flex flex-wrap items-center gap-1 p-1 liquid-glass rounded-xl"
                  >
                    {(['all', 'lost', 'found', 'returned'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={typeFilter === tab}
                        tabIndex={typeFilter === tab ? 0 : -1}
                        onKeyDown={(e) =>
                          handleTablistKeyDown(
                            e,
                            ['all', 'lost', 'found', 'returned'] as const,
                            typeFilter,
                            setTypeFilter
                          )
                        }
                        onClick={() => setTypeFilter(tab)}
                        className={`min-h-[2.75rem] sm:min-h-[2.25rem] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                          typeFilter === tab
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {tab === 'all'
                          ? t.allItems
                          : tab === 'lost'
                            ? t.lost
                            : tab === 'found'
                              ? t.found
                              : t.returned}
                      </button>
                    ))}
                  </div>

                  <select
                    aria-label="Filter by item category"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value as 'all' | ItemCategory)}
                    className="min-h-[2.75rem] sm:min-h-[2.5rem] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 liquid-glass rounded-xl focus:outline-none focus:border-blue-600"
                  >
                    <option value="all" className="dark:bg-slate-900">{t.allCategories}</option>
                    {ITEM_CATEGORIES.map((c) => (
                      <option key={c} value={c} className="dark:bg-slate-900">
                        {translateCategory(c)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="relative w-full md:w-80">
                  <Search
                    className="w-4 h-4 text-slate-600 dark:text-slate-300 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    aria-label={t.searchAria}
                    className="w-full min-h-[2.75rem] sm:min-h-[2.5rem] ps-9 pe-3 py-2 text-sm liquid-glass rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-300 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300" aria-live="polite">
                {itemsLoading
                  ? t.loadingCatalog
                  : `${formatNumber(filteredItems.length)} / ${formatNumber(items.length)}`}
              </p>
            </section>

            {/* Catalog Grid */}
            {itemsLoading ? (
              <div
                role="status"
                aria-busy="true"
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
              >
                <span className="sr-only">{t.loadingCatalog}</span>
                {[1, 2, 3].map((n) => (
                  <div key={n} aria-hidden="true" className="liquid-glass rounded-2xl overflow-hidden animate-pulse">
                    <div className="h-48 bg-slate-200/80 dark:bg-white/10" />
                    <div className="p-4 space-y-2.5">
                      <div className="h-3 w-32 bg-slate-200/80 dark:bg-white/10 rounded" />
                      <div className="h-5 w-3/4 bg-slate-200/80 dark:bg-white/10 rounded" />
                      <div className="h-4 w-full bg-slate-200/60 dark:bg-white/5 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredItems.length === 0 ? (
              <section aria-label="Empty catalog state" className="liquid-glass rounded-2xl p-8 sm:p-10 text-center space-y-4">
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {items.length === 0
                    ? 'Campus Lost & Found Catalog Is Ready'
                    : 'No Matching Items Found'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                  {items.length === 0
                    ? 'Post your first lost or found item to explore automatic matching and pickup codes.'
                    : 'Try clearing your search or changing the status and category filters.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleOpenReport('lost')}
                    className="min-h-[2.75rem] sm:min-h-[2.5rem] px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600"
                  >
                    {t.reportItem}
                  </button>
                </div>
              </section>
            ) : (
              <section
                aria-label="Campus lost and found items"
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
              >
                {filteredItems.map((item) => {
                  const topScore = topMatchScoreByItemId.get(item.id) ?? null;

                  return (
                    <article
                      key={item.id}
                      className="liquid-glass rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5 min-w-0"
                    >
                      <div>
                        <button
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          aria-label={`${t.inspect}: ${item.title}`}
                          className="w-full text-start block"
                        >
                          <ItemImage
                            src={item.photoUrl}
                            alt={`${item.type === 'lost' ? t.lost : t.found}: ${item.title}`}
                            category={item.category}
                            className="w-full h-48 object-cover"
                          />
                        </button>

                        <div className="p-4 space-y-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                            <span
                              className={
                                item.type === 'lost'
                                  ? 'font-semibold text-amber-800 dark:text-amber-300'
                                  : 'font-semibold text-emerald-800 dark:text-emerald-300'
                              }
                            >
                              {item.type === 'lost' ? t.lost : t.found}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{translateCategory(item.category)}</span>
                            <span aria-hidden="true">·</span>
                            <time dateTime={item.dateOccurred} className="tabular-nums">
                              {formatDateISO(item.dateOccurred)}
                            </time>
                            {item.status !== 'open' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-slate-800 dark:text-slate-100 capitalize">
                                  {item.status.replace('_', ' ')}
                                </span>
                              </>
                            )}
                          </div>

                          <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug wrap-anywhere">
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              className="text-start hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
                            >
                              {item.title}
                            </button>
                          </h2>

                          <p className="text-xs text-slate-700 dark:text-slate-200 line-clamp-2 leading-relaxed wrap-anywhere">
                            {item.description}
                          </p>
                        </div>
                      </div>

                      <div className="px-4 py-3 border-t border-slate-200/70 dark:border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 min-w-0 flex-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
                          <span className="wrap-anywhere">{item.location}</span>
                        </span>

                        {topScore !== null ? (
                          <button
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className="min-h-[2.75rem] sm:min-h-[2.25rem] px-2 font-mono font-semibold text-blue-700 dark:text-blue-300 hover:underline shrink-0 tabular-nums"
                          >
                            {formatPercent(topScore)} {t.matchSuffix}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className="min-h-[2.75rem] sm:min-h-[2.25rem] px-2 font-medium text-slate-800 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-300 shrink-0"
                          >
                            {t.inspect}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </div>
        )}

        {/* VIEW 2: MY ITEMS & SUGGESTED MATCHES */}
        {activeView === 'my-items' && user && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  {t.myItemsHeading}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300 wrap-anywhere">
                  {t.myItemsSubheading}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleOpenReport('lost')}
                className="min-h-[2.75rem] sm:min-h-[2.5rem] px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600"
              >
                {t.postNewItem}
              </button>
            </div>

            <section aria-labelledby="suggested-matches-heading" className="liquid-glass rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-300 shrink-0" aria-hidden="true" />
                <h2 id="suggested-matches-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t.suggestedMatchesHeading} ({formatNumber(mySuggestedMatches.length)})
                </h2>
              </div>

              {mySuggestedMatches.length === 0 ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  No suggested matches yet. When you post a lost or found item, CampusFind compares photos and descriptions against active campus reports.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {mySuggestedMatches.map((m) => {
                    const lostItem = items.find((i) => i.id === m.lostItemId);
                    const foundItem = items.find((i) => i.id === m.foundItemId);
                    const targetToInspect =
                      m.lostOwnerId === user.uid ? foundItem || lostItem : lostItem || foundItem;

                    return (
                      <article
                        key={m.id}
                        className="border border-slate-300/70 dark:border-white/15 rounded-xl p-4 space-y-3 bg-white/70 dark:bg-white/5 min-w-0"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                              <span className="font-mono font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                                {formatPercent(m.score)} {t.matchSuffix}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="capitalize">{m.status}</span>
                            </div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1 wrap-anywhere">
                              {m.lostTitle} ↔ {m.foundTitle}
                            </h3>
                          </div>
                          {targetToInspect && (
                            <button
                              type="button"
                              onClick={() => setSelectedItem(targetToInspect)}
                              className="min-h-[2.75rem] sm:min-h-[2.25rem] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-600 shrink-0"
                            >
                              <span>Review &amp; Claim</span>
                              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        <ul className="text-xs text-slate-700 dark:text-slate-200 space-y-1 list-disc list-inside wrap-anywhere">
                          {m.reasons.map((r, idx) => (
                            <li key={idx}>{r}</li>
                          ))}
                        </ul>

                        {m.status === 'suggested' && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleUpdateMatch(m.id, 'confirmed')}
                              className="min-h-[2.75rem] sm:min-h-[2.25rem] px-3 py-1.5 text-xs font-medium text-emerald-900 dark:text-emerald-200 bg-emerald-500/15 border border-emerald-600/35 rounded-lg hover:bg-emerald-500/25"
                            >
                              Confirm Match
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateMatch(m.id, 'dismissed')}
                              className="min-h-[2.75rem] sm:min-h-[2.25rem] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white/85 dark:bg-white/10 border border-slate-300 dark:border-white/15 rounded-lg hover:bg-white dark:hover:bg-white/15"
                            >
                              Not My Item
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section aria-labelledby="posted-reports-heading" className="space-y-3">
              <h2 id="posted-reports-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.yourReportsHeading} ({formatNumber(myItems.length)})
              </h2>
              {myItems.length === 0 ? (
                <div className="liquid-glass rounded-2xl p-8 text-center text-sm text-slate-600 dark:text-slate-300">
                  You haven't posted any lost or found items yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {myItems.map((item) => (
                    <article key={item.id} className="liquid-glass rounded-2xl p-4 space-y-2 min-w-0">
                      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-semibold capitalize text-slate-800 dark:text-slate-200">
                          {item.type === 'lost' ? t.lost : t.found}
                        </span>
                        <span className="capitalize">{item.status.replace('_', ' ')}</span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 wrap-anywhere">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-700 dark:text-slate-200 wrap-anywhere">{item.location}</p>
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="min-h-[2.75rem] sm:min-h-[2.25rem] text-xs font-medium text-blue-700 dark:text-blue-300 hover:underline pt-1"
                      >
                        Open Details &amp; Scan Matches
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* VIEW 3: CLAIMS & HANDOFF */}
        {activeView === 'claims' && user && (
          <section aria-labelledby="claims-view-heading" className="space-y-4">
            <div>
              <h1 id="claims-view-heading" className="text-xl font-bold text-slate-900 dark:text-white">
                {t.claimsHeading}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t.claimsSubheading}
              </p>
            </div>
            <Suspense
              fallback={
                <div role="status" aria-live="polite" className="liquid-glass rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                  Loading pickup claims...
                </div>
              }
            >
              <ClaimsView
                claims={claims}
                user={user}
                isAdmin={isAdmin}
                onStatusBanner={setStatusBanner}
              />
            </Suspense>
          </section>
        )}

        {/* VIEW 4: ALERTS & EMAIL NOTIFICATIONS */}
        {activeView === 'alerts' && user && (
          <section aria-labelledby="alerts-view-heading" className="space-y-4">
            <div>
              <h1 id="alerts-view-heading" className="text-xl font-bold text-slate-900 dark:text-white">
                {t.alertsHeading}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t.alertsSubheading}
              </p>
            </div>
            <Suspense
              fallback={
                <div role="status" aria-live="polite" className="liquid-glass rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                  Loading notifications and preferences...
                </div>
              }
            >
              <AlertsView
                announcements={announcements}
                notifications={notifications}
                profile={profile}
                onProfileUpdated={setProfile}
                onStatusBanner={setStatusBanner}
              />
            </Suspense>
          </section>
        )}

        {/* VIEW 1B: LIVE MAP & FIND MY DEVICE */}
        {activeView === 'locator' && (
          <Suspense
            fallback={
              <div role="status" aria-live="polite" className="liquid-glass rounded-2xl p-8 text-sm text-slate-600 dark:text-slate-300">
                Loading Live Map and Find My Device...
              </div>
            }
          >
            <LiveLocatorView
              user={user}
              profile={profile}
              isVerified={isVerified}
              items={items}
              beacons={beacons}
              focusedItemId={focusedMapItemId}
              quotaExceeded={gmpQuotaExceeded}
              isOnline={isOnline}
              onSelectItem={(it) => setSelectedItem(it)}
              onRequireAuth={() => setShowAuthModal(true)}
              onOpenLostReportForBeacon={(beacon) => {
                handleOpenReport('lost', {
                  type: 'lost',
                  title: beacon.deviceName,
                  category: beacon.category,
                  location: beacon.locationLabel,
                  description: `Lost registered device "${beacon.deviceName}" last pinned at ${beacon.lat.toFixed(5)}, ${beacon.lng.toFixed(5)}.`,
                  lat: beacon.lat,
                  lng: beacon.lng,
                  accuracyMeters: beacon.accuracyMeters,
                });
              }}
              onStatusBanner={setStatusBanner}
            />
          </Suspense>
        )}

        {/* VIEW 5: ADMIN DASHBOARD */}
        {activeView === 'admin' && user && isAdmin && (
          <Suspense
            fallback={
              <div role="status" aria-live="polite" className="liquid-glass rounded-2xl p-8 text-sm text-slate-600 dark:text-slate-300">
                Loading campus analytics...
              </div>
            }
          >
            <AdminDashboard
              items={items}
              matches={matches}
              claims={claims}
              announcements={announcements}
              user={user}
              profile={profile}
              onSelectItem={setSelectedItem}
              onStatusBanner={setStatusBanner}
            />
          </Suspense>
        )}
      </main>

      <footer
        role="contentinfo"
        className="border-t border-white/70 dark:border-white/15 bg-white/75 dark:bg-slate-950/75 backdrop-blur-xl mt-12"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4 text-xs text-slate-600 dark:text-slate-300">
          <span>{t.footerBrand}</span>
          <span>{t.footerHours}</span>
        </div>
      </footer>

      {/* Auth / Email Verification Modal */}
      {showAuthModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAuthModal(false);
          }}
        >
          <Suspense fallback={null}>
            <AuthPanel
              currentUser={user}
              onClose={() => setShowAuthModal(false)}
              onAuthenticated={handleAuthenticated}
            />
          </Suspense>
        </div>
      )}

      {/* Report Lost/Found Item Modal */}
      {reportModalType && user && isVerified && (
        <Suspense fallback={null}>
          <ReportItemModal
            initialType={reportModalType}
            initialDraft={reportDraft}
            user={user}
            profile={profile}
            allItems={items}
            existingMatches={matches}
            onClose={() => {
              setReportModalType(null);
              setReportDraft(null);
            }}
            onSuccess={(item, matchCount, matchError) => {
              setReportModalType(null);
              setReportDraft(null);
              if (matchError) {
                setStatusBanner(
                  `"${item.title}" posted! Note on automatic matching: ${matchError}`
                );
              } else if (matchCount > 0) {
                setStatusBanner(
                  `"${item.title}" posted and matched with ${matchCount} possible campus item(s)! Check My Items to review.`
                );
              } else {
                setStatusBanner(`"${item.title}" posted to the campus catalog.`);
              }
              setSelectedItem(item);
            }}
          />
        </Suspense>
      )}

      {/* Item Detail + Smart Match + Claim Flow Modal */}
      {currentSelectedItem && (
        <Suspense fallback={null}>
          <ItemDetailModal
            item={currentSelectedItem}
            allItems={items}
            matches={matches}
            user={user}
            profile={profile}
            isAdmin={isAdmin}
            onClose={() => setSelectedItem(null)}
            onSelectItem={(other) => setSelectedItem(other)}
            onRequireAuth={() => {
              setSelectedItem(null);
              setShowAuthModal(true);
            }}
            onClaimCreated={(claim) => {
              setSelectedItem(null);
              setActiveView('claims');
              setStatusBanner(
                `Pickup scheduled for "${claim.itemTitle}" (${claim.pickupDate}, ${claim.pickupSlot}). Present verification code ${claim.verificationCode} at handoff.`
              );
            }}
            onNotifyBanner={(msg) => setStatusBanner(msg)}
            onViewOnLiveMap={(itemId) => {
              setSelectedItem(null);
              setFocusedMapItemId(itemId);
              setActiveView('locator');
            }}
          />
        </Suspense>
      )}

      {/* Context-Aware Smart Recovery Assistant Drawer */}
      {assistantOpen && (
        <Suspense fallback={null}>
          <SmartAssistantDrawer
            context={assistantContext}
            isOnline={isOnline}
            onClose={() => setAssistantOpen(false)}
            onExecuteAction={handleAssistantAction}
            onApplyDraft={handleApplyAssistantDraft}
          />
        </Suspense>
      )}
    </div>
  );
}
