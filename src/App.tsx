import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowRight,
  Database,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  Search,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  AppView,
  BOOTSTRAPPED_ADMIN_EMAIL,
  CampusAnnouncement,
  CampusItem,
  ClaimRequest,
  ITEM_CATEGORIES,
  ItemCategory,
  ItemMatch,
  NotificationLog,
  UserProfile,
} from './types';
import {
  ensureUserProfile,
  seedSampleCatalog,
  timestampToMillis,
  updateMatchStatus,
} from './services/campusService';
import { AuthPanel } from './components/AuthPanel';
import { ItemImage } from './components/ItemImage';
import { ReportItemModal } from './components/ReportItemModal';
import { ItemDetailModal } from './components/ItemDetailModal';
import { ClaimsView } from './components/ClaimsView';
import { AlertsView } from './components/AlertsView';
import { AdminDashboard } from './components/AdminDashboard';
import { VoiceNavigator } from './components/VoiceNavigator';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [activeView, setActiveView] = useState<AppView>('browse');
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [reportModalType, setReportModalType] = useState<'lost' | 'found' | null>(null);
  const [selectedItem, setSelectedItem] = useState<CampusItem | null>(null);

  const [items, setItems] = useState<CampusItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [matches, setMatches] = useState<ItemMatch[]>([]);
  const [claims, setClaims] = useState<ClaimRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [announcements, setAnnouncements] = useState<CampusAnnouncement[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found' | 'returned'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ItemCategory>('all');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });
  const [highContrast, setHighContrast] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [seedingSamples, setSeedingSamples] = useState(false);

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

  // Public Campus Items & Announcements listeners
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
        setItemsLoading(false);
      },
      (error) => {
        setItemsLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'items');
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
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'announcements');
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
      setNotifications([]);
      return;
    }

    const uid = user.uid;
    const unsubs: Array<() => void> = [];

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
          (err) => handleFirestoreError(err, OperationType.LIST, 'matches')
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
          (err) => handleFirestoreError(err, OperationType.LIST, 'claims')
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
          (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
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
          (err) => handleFirestoreError(err, OperationType.LIST, 'matches')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'matches'), where('foundOwnerId', '==', uid), limit(40)),
          (snap) => {
            foundMatches = snap.docs.map((d) => d.data() as ItemMatch);
            mergeMatches();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'matches')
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
          (err) => handleFirestoreError(err, OperationType.LIST, 'claims')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'claims'), where('finderId', '==', uid), limit(40)),
          (snap) => {
            asFinder = snap.docs.map((d) => d.data() as ClaimRequest);
            mergeClaims();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'claims')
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
          (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'notifications'), where('recipientId', '==', 'campus_all'), limit(20)),
          (snap) => {
            campusNotifs = snap.docs.map((d) => d.data() as NotificationLog);
            mergeNotifs();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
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

  const handleOpenReport = (type: 'lost' | 'found') => {
    if (!isVerified) {
      setShowAuthModal(true);
      return;
    }
    setReportModalType(type);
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

  const handleSeedSamples = async () => {
    if (!user || !isVerified) {
      setShowAuthModal(true);
      return;
    }
    setSeedingSamples(true);
    try {
      const seeded = await seedSampleCatalog(user, profile);
      setStatusBanner(
        seeded
          ? 'Loaded 5 sample school lost & found items into the campus catalog.'
          : 'Sample catalog has already been initialized.'
      );
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Could not load sample campus items.');
    } finally {
      setSeedingSamples(false);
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
      {/* Strict 3-Zone Top Bar Contract with Liquid Glass Frost */}
      <header className="sticky top-0 z-30 border-b border-white/60 dark:border-white/10 bg-white/65 dark:bg-slate-950/65 backdrop-blur-xl shadow-[inset_0_-1px_0_0_rgba(15,23,42,0.06)] dark:shadow-[inset_0_-1px_0_0_rgba(255,255,255,0.08)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveView('browse')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            CampusFind
          </button>

          {/* Zone 2: Clean single-line nav links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveView('browse')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'browse'
                  ? 'border-blue-600 dark:border-blue-400 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Browse
            </button>
            <button
              type="button"
              onClick={() => {
                if (!user) setShowAuthModal(true);
                else setActiveView('my-items');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'my-items'
                  ? 'border-blue-600 dark:border-blue-400 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              My Items
            </button>
            <button
              type="button"
              onClick={() => {
                if (!user) setShowAuthModal(true);
                else setActiveView('claims');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'claims'
                  ? 'border-blue-600 dark:border-blue-400 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Claims
            </button>
            <button
              type="button"
              onClick={() => {
                if (!user) setShowAuthModal(true);
                else setActiveView('alerts');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'alerts'
                  ? 'border-blue-600 dark:border-blue-400 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Alerts
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveView('admin')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeView === 'admin'
                    ? 'border-blue-600 dark:border-blue-400 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Admin
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {isVerified ? (
              <button
                type="button"
                onClick={() => handleOpenReport('lost')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 shadow-sm"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Report Item
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-xl hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                {user ? 'Verify Email' : 'Sign In'}
              </button>
            )}
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden flex items-center gap-4 px-4 py-2 border-t border-slate-200/50 dark:border-white/10 overflow-x-auto text-xs font-medium"
        >
          {(['browse', 'my-items', 'claims', 'alerts'] as AppView[]).map((viewKey) => (
            <button
              key={viewKey}
              type="button"
              onClick={() => {
                if (viewKey !== 'browse' && !user) setShowAuthModal(true);
                else setActiveView(viewKey);
              }}
              className={`whitespace-nowrap shrink-0 py-1 ${
                activeView === viewKey
                  ? 'text-blue-600 dark:text-blue-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {viewKey === 'browse'
                ? 'Browse'
                : viewKey === 'my-items'
                  ? 'My Items'
                  : viewKey === 'claims'
                    ? 'Claims'
                    : 'Alerts'}
            </button>
          ))}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveView('admin')}
              className={`whitespace-nowrap shrink-0 py-1 ${
                activeView === 'admin'
                  ? 'text-blue-600 dark:text-blue-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Admin
            </button>
          )}
        </nav>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Voice, Dark Mode & Accessibility Bar */}
        <VoiceNavigator
          isAdmin={isAdmin}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          highContrast={highContrast}
          onToggleHighContrast={() => setHighContrast((c) => !c)}
          onNavigate={(v) => {
            if (v !== 'browse' && !user) {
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
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-3">
            {user ? (
              <div className="flex items-center gap-2">
                <UserIcon className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {profile?.displayName || user.displayName || user.email}
                </span>
                <span aria-hidden="true">·</span>
                <span>{isAdmin ? 'Campus Administrator' : 'Student Account'}</span>
                {!isVerified && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setShowAuthModal(true)}
                      className="text-amber-700 dark:text-amber-400 font-semibold underline"
                    >
                      Verification Required
                    </button>
                  </>
                )}
              </div>
            ) : (
              <span>Browsing Oakridge Campus Lost &amp; Found. Sign in to report items or claim returns.</span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {isVerified && (
              <button
                type="button"
                onClick={() => handleOpenReport('found')}
                className="text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white font-medium underline underline-offset-4"
              >
                Post a Found Item
              </button>
            )}
            {user && (
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign Out
              </button>
            )}
          </div>
        </div>

        {/* Status Feedback Banner */}
        {statusBanner && (
          <div
            role="status"
            className="liquid-glass rounded-2xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-blue-950 dark:text-blue-100 border-blue-400/40 dark:border-blue-400/30"
          >
            <span>{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-xs font-medium text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-white shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Latest Campus Announcement Strip */}
        {latestAnnouncement && activeView === 'browse' && (
          <div className="liquid-glass rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200">
              <span
                className={`font-semibold mr-2 ${
                  latestAnnouncement.priority === 'urgent'
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-blue-700 dark:text-blue-400'
                }`}
              >
                {latestAnnouncement.priority === 'urgent' ? 'Urgent Campus Notice:' : 'Campus Notice:'}
              </span>
              <span className="font-medium">{latestAnnouncement.title}</span>
              <span className="text-slate-500 dark:text-slate-400 ml-2">— {latestAnnouncement.body}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!user) setShowAuthModal(true);
                else setActiveView('alerts');
              }}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 whitespace-nowrap"
            >
              View All Alerts
            </button>
          </div>
        )}

        {/* VIEW 1: BROWSE CATALOG */}
        {activeView === 'browse' && (
          <div className="space-y-6">
            {/* Hero Summary & 4-Column KPI Row */}
            <section className="liquid-glass rounded-2xl p-6 space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                <div className="max-w-2xl space-y-2">
                  <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight text-balance">
                    Recover lost campus belongings with automated visual matching and verified pickup handoffs
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                    Post missing or found school items with photos, get ranked similarity matches automatically, and confirm returns at the campus desk using a 6-character code.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenReport('lost')}
                    className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 transition-colors whitespace-nowrap shadow-sm"
                  >
                    Report Lost Item
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenReport('found')}
                    className="px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white/75 dark:bg-white/10 border border-slate-200/80 dark:border-white/15 rounded-xl hover:bg-white dark:hover:bg-white/15 transition-colors whitespace-nowrap"
                  >
                    Report Found Item
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-slate-200/70 dark:border-white/10">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Open Lost Reports
                  </span>
                  <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {kpiStats.activeLost}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Found Items Awaiting Claim
                  </span>
                  <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {kpiStats.activeFound}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Items Returned
                  </span>
                  <span className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {kpiStats.returned}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Active Match Suggestions
                  </span>
                  <span className="text-2xl font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                    {kpiStats.activeMatches}
                  </span>
                </div>
              </div>
            </section>

            {/* Search & Filter Toolbar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 liquid-glass rounded-xl">
                  {(['all', 'lost', 'found', 'returned'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setTypeFilter(tab)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors capitalize whitespace-nowrap ${
                        typeFilter === tab
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tab === 'all' ? 'All Items' : tab}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Filter by item category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as 'all' | ItemCategory)}
                  className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 liquid-glass rounded-xl focus:outline-none focus:border-blue-500"
                >
                  <option value="all" className="dark:bg-slate-900">All Categories</option>
                  {ITEM_CATEGORIES.map((c) => (
                    <option key={c} value={c} className="dark:bg-slate-900">
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative w-full md:w-80">
                <Search
                  className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title, color, brand, location..."
                  aria-label="Search campus lost and found items"
                  className="w-full pl-9 pr-3 py-2 text-sm liquid-glass rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Catalog Grid */}
            {itemsLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="liquid-glass rounded-2xl overflow-hidden animate-pulse">
                    <div className="h-48 bg-slate-200/70 dark:bg-white/10" />
                    <div className="p-4 space-y-2.5">
                      <div className="h-3 w-32 bg-slate-200/70 dark:bg-white/10 rounded" />
                      <div className="h-5 w-3/4 bg-slate-200/70 dark:bg-white/10 rounded" />
                      <div className="h-4 w-full bg-slate-100/70 dark:bg-white/5 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="liquid-glass rounded-2xl p-10 text-center space-y-4">
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {items.length === 0
                    ? 'Campus Lost & Found Catalog Is Ready'
                    : 'No Matching Items Found'}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {items.length === 0
                    ? 'Post your first lost or found report, or load the sample campus catalog to explore smart matching and verified pickup claims.'
                    : 'Try clearing your search term or switching category and status filters.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {items.length === 0 && (
                    <button
                      type="button"
                      disabled={seedingSamples}
                      onClick={handleSeedSamples}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white/75 dark:bg-white/10 border border-slate-200/80 dark:border-white/15 rounded-xl hover:bg-white dark:hover:bg-white/15"
                    >
                      <Database className="w-4 h-4" aria-hidden="true" />
                      {seedingSamples ? 'Loading Samples...' : 'Load Sample Campus Items'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenReport('lost')}
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500"
                  >
                    Post Lost or Found Item
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredItems.map((item) => {
                  const itemMatches = matches.filter(
                    (m) =>
                      m.status !== 'dismissed' &&
                      (m.lostItemId === item.id || m.foundItemId === item.id)
                  );
                  const topScore =
                    itemMatches.length > 0
                      ? Math.max(...itemMatches.map((m) => m.score))
                      : null;

                  return (
                    <article
                      key={item.id}
                      className="liquid-glass rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5"
                    >
                      <div>
                        <button
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className="w-full text-left block"
                        >
                          <ItemImage
                            src={item.photoUrl}
                            alt={item.title}
                            category={item.category}
                            className="w-full h-48 object-cover"
                          />
                        </button>

                        <div className="p-4 space-y-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span
                              className={
                                item.type === 'lost'
                                  ? 'font-semibold text-amber-700 dark:text-amber-400'
                                  : 'font-semibold text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {item.type === 'lost' ? 'Lost' : 'Found'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{item.dateOccurred}</span>
                            {item.status !== 'open' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-slate-700 dark:text-slate-200 capitalize">
                                  {item.status.replace('_', ' ')}
                                </span>
                              </>
                            )}
                          </div>

                          <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              className="text-left hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                            >
                              {item.title}
                            </button>
                          </h3>

                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                            {item.description}
                          </p>
                        </div>
                      </div>

                      <div className="px-4 py-3 border-t border-slate-200/60 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 truncate">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span className="truncate">{item.location}</span>
                        </span>

                        {topScore !== null ? (
                          <button
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className="font-mono font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 tabular-nums"
                          >
                            {topScore}% Match
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className="font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap shrink-0"
                          >
                            Inspect
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* VIEW 2: MY ITEMS & SUGGESTED MATCHES */}
        {activeView === 'my-items' && user && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  My Items &amp; Suggested Matches
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Track your posted items and review automatic similarity matches found across campus.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleOpenReport('lost')}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500"
              >
                Post New Item
              </button>
            </div>

            <section className="liquid-glass rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Suggested Match Results ({mySuggestedMatches.length})
                </h2>
              </div>

              {mySuggestedMatches.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No suggested matches yet. When you post a lost or found item, CampusFind automatically compares photos and descriptions against active campus items.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {mySuggestedMatches.map((m) => {
                    const lostItem = items.find((i) => i.id === m.lostItemId);
                    const foundItem = items.find((i) => i.id === m.foundItemId);
                    const targetToInspect =
                      m.lostOwnerId === user.uid ? foundItem || lostItem : lostItem || foundItem;

                    return (
                      <div
                        key={m.id}
                        className="border border-slate-200/80 dark:border-white/10 rounded-xl p-4 space-y-3 bg-white/55 dark:bg-white/5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                                {m.score}% Similarity Score
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="capitalize">{m.status}</span>
                            </div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                              {m.lostTitle} ↔ {m.foundTitle}
                            </h3>
                          </div>
                          {targetToInspect && (
                            <button
                              type="button"
                              onClick={() => setSelectedItem(targetToInspect)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 whitespace-nowrap shrink-0"
                            >
                              Review &amp; Claim
                              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1 list-disc list-inside">
                          {m.reasons.map((r, idx) => (
                            <li key={idx}>{r}</li>
                          ))}
                        </ul>

                        {m.status === 'suggested' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleUpdateMatch(m.id, 'confirmed')}
                              className="px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-lg"
                            >
                              Confirm Possible Match
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateMatch(m.id, 'dismissed')}
                              className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white/70 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-lg"
                            >
                              Not My Item
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Your Posted Reports ({myItems.length})
              </h2>
              {myItems.length === 0 ? (
                <div className="liquid-glass rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  You haven't posted any lost or found items yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {myItems.map((item) => (
                    <div key={item.id} className="liquid-glass rounded-2xl p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold capitalize text-slate-800 dark:text-slate-200">
                          {item.type}
                        </span>
                        <span className="capitalize">{item.status.replace('_', ' ')}</span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{item.location}</p>
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline pt-1"
                      >
                        Open Details &amp; Scan Matches
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* VIEW 3: CLAIMS & HANDOFF */}
        {activeView === 'claims' && user && (
          <div className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Pickup Claims &amp; Verification Codes
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Present your 6-character code at pickup, or enter a claimant's code to confirm item handoff.
              </p>
            </div>
            <ClaimsView
              claims={claims}
              user={user}
              isAdmin={isAdmin}
              onStatusBanner={setStatusBanner}
            />
          </div>
        )}

        {/* VIEW 4: ALERTS & EMAIL NOTIFICATIONS */}
        {activeView === 'alerts' && user && (
          <div className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Alerts &amp; Email Preferences
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Review automated email notifications for new items, smart matches, pickup updates, and campus announcements.
              </p>
            </div>
            <AlertsView
              announcements={announcements}
              notifications={notifications}
              profile={profile}
              onProfileUpdated={setProfile}
              onStatusBanner={setStatusBanner}
            />
          </div>
        )}

        {/* VIEW 5: ADMIN DASHBOARD */}
        {activeView === 'admin' && user && isAdmin && (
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
        )}
      </main>

      <footer className="border-t border-white/60 dark:border-white/10 bg-white/50 dark:bg-slate-950/50 backdrop-blur-xl mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>CampusFind — School Lost &amp; Found Recovery Portal</span>
          <span>Main Office Pickup Hours: Mon–Fri 7:30 AM – 4:15 PM · Keyboard Voice Shortcut: Alt + V</span>
        </div>
      </footer>

      {/* Auth / Email Verification Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-md flex items-center justify-center p-4">
          <AuthPanel
            currentUser={user}
            onClose={() => setShowAuthModal(false)}
            onAuthenticated={handleAuthenticated}
          />
        </div>
      )}

      {/* Report Lost/Found Item Modal */}
      {reportModalType && user && isVerified && (
        <ReportItemModal
          initialType={reportModalType}
          user={user}
          profile={profile}
          allItems={items}
          existingMatches={matches}
          onClose={() => setReportModalType(null)}
          onSuccess={(item, matchCount, matchError) => {
            setReportModalType(null);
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
      )}

      {/* Item Detail + Smart Match + Claim Flow Modal */}
      {currentSelectedItem && (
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
        />
      )}
    </div>
  );
}
