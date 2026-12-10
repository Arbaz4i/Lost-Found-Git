import React, { useEffect, useState } from 'react';
import { Bell, Check, Mail, Megaphone } from 'lucide-react';
import { CampusAnnouncement, NotificationLog, UserProfile } from '../types';
import { formatTimestamp, markNotificationRead, updateUserPreferences } from '../services/campusService';
import { useLocalization } from '../i18n/localization';

interface AlertsViewProps {
  announcements: CampusAnnouncement[];
  notifications: NotificationLog[];
  profile: UserProfile | null;
  onProfileUpdated?: (next: UserProfile) => void;
  onStatusBanner: (msg: string) => void;
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  announcements,
  notifications,
  profile,
  onProfileUpdated,
  onStatusBanner,
}) => {
  const { intlLocale, formatNumber } = useLocalization();
  const [notifyNewItems, setNotifyNewItems] = useState(profile?.notifyNewItems ?? true);
  const [notifyMatches, setNotifyMatches] = useState(profile?.notifyMatches ?? true);
  const [notifyAnnouncements, setNotifyAnnouncements] = useState(
    profile?.notifyAnnouncements ?? true
  );
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setNotifyNewItems(profile.notifyNewItems);
    setNotifyMatches(profile.notifyMatches);
    setNotifyAnnouncements(profile.notifyAnnouncements);
  }, [profile]);

  const handleSavePrefs = async () => {
    if (!profile) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setPrefError('You are offline. Reconnect to save notification settings.');
      return;
    }
    setSavingPrefs(true);
    setPrefError(null);
    try {
      await updateUserPreferences(profile.uid, {
        displayName: profile.displayName,
        gradeOrDept: profile.gradeOrDept || '',
        notifyNewItems,
        notifyMatches,
        notifyAnnouncements,
      });
      onProfileUpdated?.({
        ...profile,
        notifyNewItems,
        notifyMatches,
        notifyAnnouncements,
      });
      onStatusBanner('Email and alert preferences saved.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save preferences.';
      setPrefError(msg);
      onStatusBanner(msg);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleMarkRead = async (n: NotificationLog) => {
    setMarkingId(n.id);
    try {
      await markNotificationRead(n.id);
    } catch (err) {
      onStatusBanner(err instanceof Error ? err.message : 'Could not update notification.');
    } finally {
      setMarkingId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section aria-labelledby="notifications-heading" className="lg:col-span-8 space-y-4">
        <div className="liquid-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
              <h2 id="notifications-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
                Email &amp; Status Notifications ({formatNumber(notifications.length)})
              </h2>
            </div>
          </div>

          {notifications.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <Bell className="w-7 h-7 text-slate-600 dark:text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-sm text-slate-600 dark:text-slate-300">
                No notifications yet. New item posts, match alerts, pickup codes, and campus announcements appear here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/80 dark:divide-white/15">
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className={`py-3.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 ${
                    n.read ? 'opacity-75' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-blue-700 dark:text-blue-300 capitalize">
                        {n.type.replace('_', ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {n.emailSent ? 'Sent via Email + In-App' : 'In-App Notification Log'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <time className="tabular-nums">{formatTimestamp(n.createdAt, intlLocale)}</time>
                      {n.read && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Read</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 wrap-anywhere">
                      {n.subject}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed wrap-anywhere">
                      {n.message}
                    </p>
                  </div>

                  {!n.read && n.recipientId !== 'campus_all' && (
                    <button
                      type="button"
                      disabled={markingId === n.id}
                      aria-label={`Mark notification "${n.subject}" as read`}
                      onClick={() => handleMarkRead(n)}
                      className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-lg hover:bg-white dark:hover:bg-white/15 shrink-0 disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{markingId === n.id ? 'Updating...' : 'Mark Read'}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <div className="lg:col-span-4 space-y-6">
        {profile && (
          <section aria-labelledby="prefs-heading" className="liquid-glass rounded-2xl p-5 space-y-4">
            <h2 id="prefs-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Email Notification Preferences
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 wrap-anywhere">
              Signed in as {profile.email}
            </p>

            <fieldset className="space-y-2">
              <legend className="sr-only">Choose which email alerts to receive</legend>

              <label className="min-h-[2.5rem] flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-slate-800 dark:text-slate-200 text-xs font-medium">
                  New item confirmations
                </span>
                <input
                  type="checkbox"
                  checked={notifyNewItems}
                  onChange={(e) => setNotifyNewItems(e.target.checked)}
                  className="w-5 h-5 accent-blue-700"
                />
              </label>

              <label className="min-h-[2.5rem] flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-slate-800 dark:text-slate-200 text-xs font-medium">
                  Smart match alerts
                </span>
                <input
                  type="checkbox"
                  checked={notifyMatches}
                  onChange={(e) => setNotifyMatches(e.target.checked)}
                  className="w-5 h-5 accent-blue-700"
                />
              </label>

              <label className="min-h-[2.5rem] flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-slate-800 dark:text-slate-200 text-xs font-medium">
                  Campus announcements
                </span>
                <input
                  type="checkbox"
                  checked={notifyAnnouncements}
                  onChange={(e) => setNotifyAnnouncements(e.target.checked)}
                  className="w-5 h-5 accent-blue-700"
                />
              </label>
            </fieldset>

            {prefError && (
              <p role="alert" aria-live="assertive" className="text-xs text-red-800 dark:text-red-300 font-medium">
                {prefError}
              </p>
            )}

            <button
              type="button"
              disabled={savingPrefs}
              onClick={handleSavePrefs}
              className="w-full min-h-[2.5rem] px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-700 rounded-xl hover:bg-slate-800 dark:hover:bg-blue-600 disabled:opacity-50"
            >
              {savingPrefs ? 'Saving Preferences...' : 'Save Preferences'}
            </button>
          </section>
        )}

        <section aria-labelledby="campus-announcements-heading" className="liquid-glass rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
            <h2 id="campus-announcements-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Campus Announcements
            </h2>
          </div>
          {announcements.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-300">No active campus-wide notices.</p>
          ) : (
            <ul className="space-y-3">
              {announcements.map((ann) => (
                <li
                  key={ann.id}
                  className="p-3 rounded-xl bg-white/70 dark:bg-white/5 border border-slate-300/70 dark:border-white/15 space-y-1"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={`font-semibold ${
                        ann.priority === 'urgent'
                          ? 'text-red-800 dark:text-red-300'
                          : 'text-blue-800 dark:text-blue-300'
                      }`}
                    >
                      {ann.priority === 'urgent' ? 'Urgent' : 'Notice'}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">{ann.authorName}</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {ann.title}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-200">{ann.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
