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
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPriority, setAnnPriority] = useState<'normal' | 'urgent'>('normal');
  const [publishing, setPublishing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [trendRange, setTrendRange] = useState<'7d' | '14d'>('7d');
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
      lost: number;
      found: number;
      returned: number;
    }> = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateKey = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      buckets.push({ dateKey, label, lost: 0, found: 0, returned: 0 });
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
  }, [items, trendRange]);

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
    try {
      const seeded = await seedSampleCatalog(user, profile);
      onStatusBanner(
        seeded
          ? 'Sample campus catalog loaded with 5 items.'
          : 'Sample catalog was already initialized.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load sample catalog.');
    } finally {
      setSeeding(false);
    }
  };

  const handleAdminMarkReturned = async (item: CampusItem) => {
    setErrorMsg(null);
    try {
      await markItemReturnedByAdmin(item, user);
      onStatusBanner(`"${item.title}" marked as returned.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not mark item returned.');
    }
  };

  const inputCls =
    'w-full px-3 py-2 text-sm bg-white/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Admin Recovery &amp; Analytics
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Monitor lost, found, and returned item trends, manage handoffs, and send campus alerts.
          </p>
        </div>
        <button
          type="button"
          disabled={seeding}
          onClick={handleSeedSamples}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 liquid-glass rounded-xl hover:bg-white/85 dark:hover:bg-white/10 disabled:opacity-50"
        >
          <Database className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          {seeding ? 'Loading Samples...' : 'Seed Sample Catalog'}
        </button>
      </div>

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="liquid-glass rounded-2xl p-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Overall Recovery Rate</span>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {stats.recoveryRate}%
            </span>
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
              {stats.returnedCount} returned
            </span>
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Lost Reports</span>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {stats.lostCount}
            </span>
            <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
              Active &amp; past
            </span>
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Found Reports</span>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {stats.foundCount}
            </span>
            <span className="text-xs text-blue-700 dark:text-blue-400 font-medium">
              Logged intake
            </span>
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            Pending Pickups &amp; Matches
          </span>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {stats.pendingClaims}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {stats.activeMatches} AI matches
            </span>
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 liquid-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Lost, Found &amp; Returned Trends
              </h3>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-950/60 rounded-xl">
              <button
                type="button"
                onClick={() => setTrendRange('7d')}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg ${
                  trendRange === '7d'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                7 Days
              </button>
              <button
                type="button"
                onClick={() => setTrendRange('14d')}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg ${
                  trendRange === '14d'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                14 Days
              </button>
            </div>
          </div>

          <div className="flex items-center gap-5 text-xs text-slate-600 dark:text-slate-300">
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
              className="w-full h-48 min-w-[380px]"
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
                    className="stroke-slate-300/70 dark:stroke-white/10"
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
                    onMouseEnter={() => setHoveredBucket(bucket.dateKey)}
                    onMouseLeave={() => setHoveredBucket(null)}
                    className="cursor-pointer"
                  >
                    {isHovered && (
                      <rect
                        x={groupX - 4}
                        y={16}
                        width={44}
                        height={132}
                        rx={4}
                        className="fill-slate-200/70 dark:fill-white/10"
                      />
                    )}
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
                      fill="#3b82f6"
                    />
                    <rect
                      x={groupX + 26}
                      y={145 - hRet}
                      width={10}
                      height={bucket.returned > 0 ? Math.max(4, hRet) : 0}
                      rx={2}
                      fill="#10b981"
                    />
                    <text
                      x={groupX + 18}
                      y={165}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                    >
                      {bucket.label.split(' ')[1]}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300 min-h-4 tabular-nums">
            {hoveredBucket ? (
              (() => {
                const b = trendData.buckets.find((x) => x.dateKey === hoveredBucket);
                return b
                  ? `${b.label}: ${b.lost} lost · ${b.found} found · ${b.returned} returned`
                  : '';
              })()
            ) : (
              'Hover a date bar to inspect daily counts.'
            )}
          </div>
        </div>

        <div className="lg:col-span-5 liquid-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Volume &amp; Recovery by Category
            </h3>
          </div>

          <div className="space-y-3">
            {categoryBreakdown.map((row) => {
              const widthPct =
                stats.total > 0 ? Math.round((row.total / stats.total) * 100) : 0;
              return (
                <div key={row.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {row.category}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {row.total} total · {row.returned} returned
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-200/70 dark:bg-white/10 rounded-full overflow-hidden flex">
                    <div
                      className="bg-emerald-600 dark:bg-emerald-500 h-full transition-all"
                      style={{
                        width: `${stats.total > 0 ? (row.returned / Math.max(1, stats.total)) * 100 : 0}%`,
                      }}
                      title={`${row.returned} returned`}
                    />
                    <div
                      className="bg-blue-600 dark:bg-blue-500 h-full transition-all"
                      style={{
                        width: `${Math.max(
                          0,
                          widthPct -
                            (stats.total > 0
                              ? (row.returned / Math.max(1, stats.total)) * 100
                              : 0)
                        )}%`,
                      }}
                      title={`${row.total - row.returned} open/pending`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Announcements Publisher + Recent Announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handlePublishAnnouncement}
          className="lg:col-span-6 liquid-glass rounded-2xl p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Broadcast Campus Announcement &amp; Email Alert
            </h3>
          </div>

          <div>
            <label htmlFor="ann-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Subject / Headline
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
            <label htmlFor="ann-priority" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Priority
            </label>
            <select
              id="ann-priority"
              value={annPriority}
              onChange={(e) => setAnnPriority(e.target.value as 'normal' | 'urgent')}
              className={inputCls}
            >
              <option value="normal">Standard Campus Update</option>
              <option value="urgent">Urgent Notice</option>
            </select>
          </div>

          <div>
            <label htmlFor="ann-body" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Message Body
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
            <p className="text-xs text-red-700 dark:text-red-400 font-medium">{errorMsg}</p>
          )}

          <button
            type="submit"
            disabled={publishing}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-50"
          >
            {publishing ? 'Broadcasting...' : 'Send Announcement'}
          </button>
        </form>

        <div className="lg:col-span-6 liquid-glass rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Recent Campus Announcements ({announcements.length})
          </h3>
          {announcements.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No announcements published yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-white/10 max-h-64 overflow-y-auto">
              {announcements.map((ann) => (
                <div key={ann.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        ann.priority === 'urgent'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-blue-700 dark:text-blue-400'
                      }`}
                    >
                      {ann.priority === 'urgent' ? 'Urgent Notice' : 'Campus Update'}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">by {ann.authorName}</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {ann.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{ann.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* High-density item inventory table */}
      <div className="liquid-glass rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/10 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Campus Item Ledger ({items.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click an item to inspect or resolve
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 dark:border-white/10 bg-white/40 dark:bg-white/5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Item</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-4">Location</th>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/50 dark:divide-white/10 text-xs">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-white/50 dark:hover:bg-white/5 h-11">
                  <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100 max-w-xs truncate">
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="hover:text-blue-600 dark:hover:text-blue-400 text-left truncate"
                    >
                      {item.title}
                    </button>
                  </td>
                  <td className="py-2 px-4 capitalize text-slate-700 dark:text-slate-300">
                    {item.type}
                  </td>
                  <td className="py-2 px-4 text-slate-600 dark:text-slate-400">{item.category}</td>
                  <td className="py-2 px-4 text-slate-600 dark:text-slate-400 max-w-[180px] truncate">
                    {item.location}
                  </td>
                  <td className="py-2 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {item.dateOccurred}
                  </td>
                  <td className="py-2 px-4">
                    <span
                      className={`font-medium ${
                        item.status === 'returned'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : item.status === 'claim_pending'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-blue-700 dark:text-blue-400'
                      }`}
                    >
                      {item.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-2 px-4 text-right">
                    {item.status !== 'returned' ? (
                      <button
                        type="button"
                        onClick={() => handleAdminMarkReturned(item)}
                        className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-300 font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Mark Returned
                      </button>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">Resolved</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
