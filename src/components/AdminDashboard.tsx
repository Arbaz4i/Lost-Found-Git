import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { BarChart3, CheckCircle2, Database, Megaphone, TrendingUp } from 'lucide-react';
import {
  CampusAnnouncement,
  CampusItem,
  ClaimRequest,
  ITEM_CATEGORIES,
  ItemMatch,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';
import {
  markItemReturnedByAdmin,
  publishCampusAnnouncement,
  seedSampleCatalog,
} from '../services/campusService';
import { useLocalization } from '../i18n/localization';
import { handleTablistKeyDown } from '../hooks/useTablistKeyboard';

interface AdminDashboardProps {
  items: CampusItem[];
  matches: ItemMatch[];
  claims: ClaimRequest[];
  announcements: CampusAnnouncement[];
  user: User;
  profile: UserProfile | null;
  onSelectItem: (item: CampusItem) => void;
  onStatusBanner: (msg: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  items,
  matches,
  claims,
  announcements,
  user,
  profile,
  onSelectItem,
  onStatusBanner,
}) => {
  const {
    formatNumber,
    formatPercent,
    formatDateISO,
    formatShortDate,
    formatDayNumber,
    translateCategory,
  } = useLocalization();
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPriority, setAnnPriority] = useState<'normal' | 'urgent'>('normal');
  const [publishing, setPublishing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [trendRange, setTrendRange] = useState<'7d' | '14d'>('7d');
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const total = items.length;
    const lostCount = items.filter((i) => i.type === 'lost').length;
    const foundCount = items.filter((i) => i.type === 'found').length;
    const returnedCount = items.filter((i) => i.status === 'returned').length;
    const pendingClaims = claims.filter((c) => c.status === 'pending_pickup').length;
    const activeMatches = matches.filter((m) => m.status !== 'dismissed').length;
    const recoveryRate = total > 0 ? Math.round((returnedCount / total) * 100) : 0;

    return {
      total,
      lostCount,
      foundCount,
      returnedCount,
      pendingClaims,
      activeMatches,
      recoveryRate,
    };
  }, [items, claims, matches]);

  const trendData = useMemo(() => {
    const days = trendRange === '7d' ? 7 : 14;
    const today = new Date();
    const buckets: Array<{
      dateKey: string;
      label: string;
      dayNumber: string;
      lost: number;
      found: number;
      returned: number;
    }> = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateKey = d.toISOString().slice(0, 10);
      const label = formatShortDate(d);
      const dayNumber = formatDayNumber(d);
      buckets.push({ dateKey, label, dayNumber, lost: 0, found: 0, returned: 0 });
    }

    const bucketMap = new Map(buckets.map((b) => [b.dateKey, b]));
    for (const item of items) {
      const target = bucketMap.get(item.dateOccurred);
      if (target) {
        if (item.type === 'lost') target.lost += 1;
        if (item.type === 'found') target.found += 1;
        if (item.status === 'returned') target.returned += 1;
      }
    }

    const maxCount = Math.max(
      1,
      ...buckets.map((b) => Math.max(b.lost, b.found, b.returned))
    );
    return { buckets, maxCount };
  }, [items, trendRange, formatShortDate, formatDayNumber]);

  const categoryBreakdown = useMemo(() => {
    return ITEM_CATEGORIES.map((cat) => {
      const subset = items.filter((i) => i.category === cat);
      const lost = subset.filter((i) => i.type === 'lost').length;
      const found = subset.filter((i) => i.type === 'found').length;
      const returned = subset.filter((i) => i.status === 'returned').length;
      return {
        category: cat,
        total: subset.length,
        lost,
        found,
        returned,
      };
    }).sort((a, b) => b.total - a.total);
  }, [items]);

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (annTitle.trim().length < VALIDATION_LIMITS.announcementTitleMin) {
      setErrorMsg('Announcement title must be at least 3 characters.');
      return;
    }
    if (annBody.trim().length < VALIDATION_LIMITS.announcementBodyMin) {
      setErrorMsg('Announcement body must be at least 5 characters.');
      return;
    }
    setPublishing(true);
    try {
      await publishCampusAnnouncement({
        title: annTitle,
        body: annBody,
        priority: annPriority,
        user,
        profile,
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnPriority('normal');
      onStatusBanner('Campus announcement published and dispatched to notification logs.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish announcement.');
    } finally {
      setPublishing(false);
    }
  };

  const handleSeedSamples = async () => {
    setSeeding(true);
    setActionError(null);
    try {
      const seeded = await seedSampleCatalog(user, profile);
      onStatusBanner(
        seeded
          ? 'Sample campus catalog loaded with 5 items.'
          : 'Sample catalog was already initialized.'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not load sample catalog.');
    } finally {
      setSeeding(false);
    }
  };

  const handleAdminMarkReturned = async (item: CampusItem) => {
    setActionError(null);
    setResolvingId(item.id);
    try {
      await markItemReturnedByAdmin(item, user);
      onStatusBanner(`"${item.title}" marked as returned.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not mark item returned.');
    } finally {
      setResolvingId(null);
    }
  };

  const inputCls =
    'w-full min-h-[2.75rem] sm:min-h-[2.5rem] px-3 py-2 text-sm bg-white/95 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-300 border border-slate-300 dark:border-white/20 rounded-xl focus:outline-none focus:border-blue-600';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Admin Recovery &amp; Analytics
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Monitor lost, found, and returned item trends, manage handoffs, and send school notices.
          </p>
        </div>
        <button
          type="button"
          disabled={seeding}
          onClick={handleSeedSamples}
          className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 liquid-glass rounded-xl hover:bg-white/90 dark:hover:bg-white/15 disabled:opacity-50"
        >
          <Database className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
          <span>{seeding ? 'Loading Samples...' : 'Load Sample Items'}</span>
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          aria-live="assertive"
          className="liquid-glass rounded-2xl px-4 py-3 text-xs text-red-900 dark:text-red-200 border-red-500/40"
        >
          {actionError}
        </div>
      )}

      {/* 4-column KPI strip */}
      <dl aria-label="Admin recovery metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="liquid-glass rounded-2xl p-4 min-w-0">
          <dt className="text-xs text-slate-600 dark:text-slate-300 block wrap-anywhere">Overall Recovery Rate</dt>
          <dd className="mt-1 flex flex-wrap items-baseline justify-between gap-1">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatPercent(stats.recoveryRate)}
            </span>
            <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300 tabular-nums">
              {formatNumber(stats.returnedCount)} returned
            </span>
          </dd>
        </div>

        <div className="liquid-glass rounded-2xl p-4 min-w-0">
          <dt className="text-xs text-slate-600 dark:text-slate-300 block wrap-anywhere">Lost Reports</dt>
          <dd className="mt-1 flex flex-wrap items-baseline justify-between gap-1">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatNumber(stats.lostCount)}
            </span>
            <span className="text-xs text-amber-800 dark:text-amber-300 font-medium">
              All lost reports
            </span>
          </dd>
        </div>

        <div className="liquid-glass rounded-2xl p-4 min-w-0">
          <dt className="text-xs text-slate-600 dark:text-slate-300 block wrap-anywhere">Found Reports</dt>
          <dd className="mt-1 flex flex-wrap items-baseline justify-between gap-1">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatNumber(stats.foundCount)}
            </span>
            <span className="text-xs text-blue-700 dark:text-blue-300 font-medium">
              Found logged
            </span>
          </dd>
        </div>

        <div className="liquid-glass rounded-2xl p-4 min-w-0">
          <dt className="text-xs text-slate-600 dark:text-slate-300 block wrap-anywhere">
            Pending Pickups &amp; Matches
          </dt>
          <dd className="mt-1 flex flex-wrap items-baseline justify-between gap-1">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatNumber(stats.pendingClaims)}
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              {formatNumber(stats.activeMatches)} suggested matches
            </span>
          </dd>
        </div>
      </dl>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section aria-labelledby="trend-chart-heading" className="lg:col-span-7 liquid-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
              <h2 id="trend-chart-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Lost, Found &amp; Returned Trends
              </h2>
            </div>
            <div
              role="tablist"
              aria-label="Trend time window"
              className="flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-950/70 rounded-xl"
            >
              <button
                type="button"
                role="tab"
                aria-selected={trendRange === '7d'}
                tabIndex={trendRange === '7d' ? 0 : -1}
                onKeyDown={(e) =>
                  handleTablistKeyDown(e, ['7d', '14d'] as const, trendRange, setTrendRange)
                }
                onClick={() => setTrendRange('7d')}
                className={`min-h-[2.75rem] sm:min-h-[2.25rem] px-3 py-1 text-xs font-medium rounded-lg ${
                  trendRange === '7d'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                7 Days
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={trendRange === '14d'}
                tabIndex={trendRange === '14d' ? 0 : -1}
                onKeyDown={(e) =>
                  handleTablistKeyDown(e, ['7d', '14d'] as const, trendRange, setTrendRange)
                }
                onClick={() => setTrendRange('14d')}
                className={`min-h-[2.75rem] sm:min-h-[2.25rem] px-3 py-1 text-xs font-medium rounded-lg ${
                  trendRange === '14d'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                14 Days
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700 dark:text-slate-200">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" aria-hidden="true" />
              Lost
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 dark:bg-blue-500 inline-block" aria-hidden="true" />
              Found
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-500 inline-block" aria-hidden="true" />
              Returned
            </span>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${trendData.buckets.length * 56} 180`}
              className="w-full h-48 min-w-[24rem]"
              role="img"
              aria-label="Bar chart of daily lost, found, and returned items"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                const y = 145 - ratio * 120;
                return (
                  <line
                    key={idx}
                    x1="0"
                    y1={y}
                    x2={trendData.buckets.length * 56}
                    y2={y}
                    className="stroke-slate-300/80 dark:stroke-white/15"
                    strokeWidth="1"
                  />
                );
              })}

              {trendData.buckets.map((bucket, idx) => {
                const groupX = idx * 56 + 10;
                const hLost = (bucket.lost / trendData.maxCount) * 116;
                const hFound = (bucket.found / trendData.maxCount) * 116;
                const hRet = (bucket.returned / trendData.maxCount) * 116;
                const isHovered = hoveredBucket === bucket.dateKey;

                return (
                  <g
                    key={bucket.dateKey}
                    tabIndex={0}
                    role="button"
                    aria-label={`${bucket.label}: ${formatNumber(bucket.lost)} lost, ${formatNumber(bucket.found)} found, ${formatNumber(bucket.returned)} returned`}
                    onMouseEnter={() => setHoveredBucket(bucket.dateKey)}
                    onMouseLeave={() => setHoveredBucket(null)}
                    onFocus={() => setHoveredBucket(bucket.dateKey)}
                    onBlur={() => setHoveredBucket(null)}
                    className="cursor-pointer svg-focus-bar focus:outline-none"
                  >
                    <rect
                      x={groupX - 4}
                      y={16}
                      width={44}
                      height={132}
                      rx={4}
                      fill={isHovered ? 'rgba(148, 163, 184, 0.22)' : 'transparent'}
                      className="svg-focus-outline"
                    />
                    <rect
                      x={groupX}
                      y={145 - hLost}
                      width={10}
                      height={bucket.lost > 0 ? Math.max(4, hLost) : 0}
                      rx={2}
                      fill="#f59e0b"
                    />
                    <rect
                      x={groupX + 13}
                      y={145 - hFound}
                      width={10}
                      height={bucket.found > 0 ? Math.max(4, hFound) : 0}
                      rx={2}
                      fill="#2563eb"
                    />
                    <rect
                      x={groupX + 26}
                      y={145 - hRet}
                      width={10}
                      height={bucket.returned > 0 ? Math.max(4, hRet) : 0}
                      rx={2}
                      fill="#059669"
                    />
                    <text
                      x={groupX + 18}
                      y={166}
                      textAnchor="middle"
                      className="fill-slate-700 dark:fill-slate-300 text-xs font-mono"
                    >
                      {bucket.dayNumber}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="text-xs text-slate-700 dark:text-slate-200 min-h-4 tabular-nums"
          >
            {hoveredBucket ? (
              (() => {
                const b = trendData.buckets.find((x) => x.dateKey === hoveredBucket);
                return b
                  ? `${b.label}: ${formatNumber(b.lost)} lost · ${formatNumber(b.found)} found · ${formatNumber(b.returned)} returned`
                  : '';
              })()
            ) : (
              'Hover or focus a date column to inspect daily counts.'
            )}
          </div>

          <details className="text-xs text-slate-700 dark:text-slate-200 border-t border-slate-200/80 dark:border-white/15 pt-2">
            <summary className="cursor-pointer font-medium text-blue-700 dark:text-blue-300 min-h-[2.25rem] flex items-center">
              View daily trend table (accessible alternative)
            </summary>
            <div className="overflow-x-auto mt-2">
              <table className="w-full text-start border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/15">
                    <th scope="col" className="py-1.5 pe-3">Date</th>
                    <th scope="col" className="py-1.5 px-2">Lost</th>
                    <th scope="col" className="py-1.5 px-2">Found</th>
                    <th scope="col" className="py-1.5 ps-2">Returned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/10 tabular-nums">
                  {trendData.buckets.map((b) => (
                    <tr key={b.dateKey}>
                      <td className="py-1 pe-3">{b.label}</td>
                      <td className="py-1 px-2">{formatNumber(b.lost)}</td>
                      <td className="py-1 px-2">{formatNumber(b.found)}</td>
                      <td className="py-1 ps-2">{formatNumber(b.returned)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        <section aria-labelledby="category-chart-heading" className="lg:col-span-5 liquid-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-700 dark:text-blue-300 shrink-0" aria-hidden="true" />
            <h2 id="category-chart-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Volume &amp; Recovery by Category
            </h2>
          </div>

          <ul className="space-y-3">
            {categoryBreakdown.map((row) => {
              const widthPct =
                stats.total > 0 ? Math.round((row.total / stats.total) * 100) : 0;
              const returnedPct =
                stats.total > 0 ? (row.returned / Math.max(1, stats.total)) * 100 : 0;
              return (
                <li key={row.category} className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {translateCategory(row.category)}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatNumber(row.total)} total · {formatNumber(row.returned)} returned
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${translateCategory(row.category)}: ${formatNumber(row.returned)} returned out of ${formatNumber(row.total)} total`}
                    aria-valuemin={0}
                    aria-valuemax={Math.max(1, stats.total)}
                    aria-valuenow={row.total}
                    className="w-full h-2.5 bg-slate-200/80 dark:bg-white/10 rounded-full overflow-hidden flex"
                  >
                    <div
                      className="bg-emerald-600 dark:bg-emerald-500 h-full transition-all"
                      style={{ width: `${returnedPct}%` }}
                      title={`${row.returned} returned`}
                    />
                    <div
                      className="bg-blue-600 dark:bg-blue-500 h-full transition-all"
                      style={{ width: `${Math.max(0, widthPct - returnedPct)}%` }}
                      title={`${row.total - row.returned} open/pending`}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Announcements Publisher + Recent Announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handlePublishAnnouncement}
          aria-busy={publishing}
          className="lg:col-span-6 liquid-glass rounded-2xl p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Broadcast Campus Announcement &amp; Email Alert
            </h2>
          </div>

          <div>
            <label htmlFor="ann-title" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
              Subject / Headline <span className="text-slate-600 dark:text-slate-400">(required)</span>
            </label>
            <input
              id="ann-title"
              type="text"
              required
              minLength={VALIDATION_LIMITS.announcementTitleMin}
              maxLength={VALIDATION_LIMITS.announcementTitleMax}
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="e.g., End-of-Term Lost & Found Claim Deadline Friday"
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor="ann-priority" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
              Priority
            </label>
            <select
              id="ann-priority"
              value={annPriority}
              onChange={(e) => setAnnPriority(e.target.value as 'normal' | 'urgent')}
              className={inputCls}
            >
              <option value="normal" className="dark:bg-slate-900">Standard Campus Update</option>
              <option value="urgent" className="dark:bg-slate-900">Urgent Notice</option>
            </select>
          </div>

          <div>
            <label htmlFor="ann-body" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
              Message Body <span className="text-slate-600 dark:text-slate-400">(required)</span>
            </label>
            <textarea
              id="ann-body"
              rows={3}
              required
              minLength={VALIDATION_LIMITS.announcementBodyMin}
              maxLength={VALIDATION_LIMITS.announcementBodyMax}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              placeholder="Include pickup hours, front office instructions, or unclaimed item deadlines."
              className={inputCls}
            />
          </div>

          {errorMsg && (
            <p role="alert" aria-live="assertive" className="text-xs text-red-800 dark:text-red-300 font-medium">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={publishing}
            className="min-h-[2.5rem] px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 disabled:opacity-50"
          >
            {publishing ? 'Broadcasting...' : 'Send Announcement'}
          </button>
        </form>

        <section aria-labelledby="recent-ann-heading" className="lg:col-span-6 liquid-glass rounded-2xl p-5 space-y-3">
          <h2 id="recent-ann-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Recent Campus Announcements ({announcements.length})
          </h2>
          {announcements.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              No announcements published yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200/80 dark:divide-white/15 max-h-64 overflow-y-auto">
              {announcements.map((ann) => (
                <li key={ann.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        ann.priority === 'urgent'
                          ? 'text-red-800 dark:text-red-300'
                          : 'text-blue-800 dark:text-blue-300'
                      }`}
                    >
                      {ann.priority === 'urgent' ? 'Urgent Notice' : 'Campus Update'}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">by {ann.authorName}</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {ann.title}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-200">{ann.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* High-density item inventory table */}
      <section aria-labelledby="item-ledger-heading" className="liquid-glass rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-white/15 flex flex-wrap items-center justify-between gap-2">
          <h2 id="item-ledger-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Campus Item Ledger ({formatNumber(items.length)})
          </h2>
          <span className="text-xs text-slate-600 dark:text-slate-300">
            Select an item to inspect or resolve
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <caption className="sr-only">
              Campus lost and found item inventory with status and resolution actions
            </caption>
            <thead>
              <tr className="border-b border-slate-200/80 dark:border-white/15 bg-white/50 dark:bg-white/5 text-xs font-medium text-slate-700 dark:text-slate-200">
                <th scope="col" className="py-2.5 px-4">Item</th>
                <th scope="col" className="py-2.5 px-4">Type</th>
                <th scope="col" className="py-2.5 px-4">Category</th>
                <th scope="col" className="py-2.5 px-4">Location</th>
                <th scope="col" className="py-2.5 px-4">Date</th>
                <th scope="col" className="py-2.5 px-4">Status</th>
                <th scope="col" className="py-2.5 px-4 text-end">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-white/15 text-xs">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-white/50 dark:hover:bg-white/5 min-h-[2.75rem]">
                  <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100 max-w-xs">
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="min-h-[2.75rem] sm:min-h-[2.25rem] hover:text-blue-700 dark:hover:text-blue-300 text-start wrap-anywhere underline-offset-4 hover:underline"
                    >
                      {item.title}
                    </button>
                  </td>
                  <td className="py-2 px-4 capitalize text-slate-700 dark:text-slate-200">
                    {item.type}
                  </td>
                  <td className="py-2 px-4 text-slate-700 dark:text-slate-200">
                    {translateCategory(item.category)}
                  </td>
                  <td className="py-2 px-4 text-slate-700 dark:text-slate-200 max-w-[14rem] wrap-anywhere">
                    {item.location}
                  </td>
                  <td className="py-2 px-4 font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                    <time dateTime={item.dateOccurred}>{formatDateISO(item.dateOccurred)}</time>
                  </td>
                  <td className="py-2 px-4 whitespace-nowrap">
                    <span
                      className={`font-medium capitalize ${
                        item.status === 'returned'
                          ? 'text-emerald-800 dark:text-emerald-300'
                          : item.status === 'claim_pending'
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      {item.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-2 px-4 text-end whitespace-nowrap">
                    {item.status !== 'returned' ? (
                      <button
                        type="button"
                        disabled={resolvingId === item.id}
                        aria-label={`Mark "${item.title}" as returned`}
                        onClick={() => handleAdminMarkReturned(item)}
                        className="min-h-[2.75rem] sm:min-h-[2.25rem] inline-flex items-center gap-1 px-2 text-emerald-800 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-emerald-200 font-medium disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{resolvingId === item.id ? 'Updating...' : 'Mark Returned'}</span>
                      </button>
                    ) : (
                      <span className="text-slate-600 dark:text-slate-300">Resolved</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
