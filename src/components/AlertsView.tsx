import React, { useEffect, useState } from 'react';
import { Bell, Check, Mail, Megaphone } from 'lucide-react';
import { CampusAnnouncement, NotificationLog, UserProfile } from '../types';
import { formatTimestamp, markNotificationRead, updateUserPreferences } from '../services/campusService';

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
  const [notifyNewItems, setNotifyNewItems] = useState(profile?.notifyNewItems ?? true);
  const [notifyMatches, setNotifyMatches] = useState(profile?.notifyMatches ?? true);
  const [notifyAnnouncements, setNotifyAnnouncements] = useState(
    profile?.notifyAnnouncements ?? true
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setNotifyNewItems(profile.notifyNewItems);
    setNotifyMatches(profile.notifyMatches);
    setNotifyAnnouncements(profile.notifyAnnouncements);
  }, [profile]);

  const handleSavePrefs = async () => {
    if (!profile) return;
    setSavingPrefs(true);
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
      onStatusBanner(err instanceof Error ? err.message : 'Could not save preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-8 space-y-4">
        <div className="liquid-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Email &amp; Status Notifications ({notifications.length})
              </h2>
            </div>
          </div>

          {notifications.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <Bell className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No notifications yet. New item posts, match alerts, pickup codes, and campus announcements appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-white/10">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`py-3.5 flex items-start justify-between gap-4 ${
                    n.read ? 'opacity-70' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-blue-700 dark:text-blue-400 capitalize">
                        {n.type.replace('_', ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {n.emailSent ? 'Sent via Email + In-App' : 'In-App Notification Log'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatTimestamp(n.createdAt)}</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {n.subject}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {n.message}
                    </p>
                  </div>

                  {!n.read && n.recipientId !== 'campus_all' && (
                    <button
                      type="button"
                      onClick={() => markNotificationRead(n.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-lg hover:bg-white dark:hover:bg-white/15 shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Mark Read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lg:col-span-4 space-y-6">
        {profile && (
          <div className="liquid-glass rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Email Notification Preferences
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Signed in as {profile.email}
            </p>

            <div className="space-y-3 text-sm">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-slate-700 dark:text-slate-300 text-xs font-medium">
                  New item confirmations
                </span>
                <input
                  type="checkbox"
                  checked={notifyNewItems}
                  onChange={(e) => setNotifyNewItems(e.target.checked)}
                  className="w-4 h-4 accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-slate-700 dark:text-slate-300 text-xs font-medium">
                  Smart match alerts
                </span>
                <input
                  type="checkbox"
                  checked={notifyMatches}
                  onChange={(e) => setNotifyMatches(e.target.checked)}
                  className="w-4 h-4 accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-slate-700 dark:text-slate-300 text-xs font-medium">
                  Campus announcements
                </span>
                <input
                  type="checkbox"
                  checked={notifyAnnouncements}
                  onChange={(e) => setNotifyAnnouncements(e.target.checked)}
                  className="w-4 h-4 accent-blue-600"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={savingPrefs}
              onClick={handleSavePrefs}
              className="w-full px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-xl hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50"
            >
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        )}

        <div className="liquid-glass rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Campus Announcements
            </h3>
          </div>
          {announcements.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No active campus-wide notices.</p>
          ) : (
            <div className="space-y-3">
              {announcements.map((ann) => (
                <div
                  key={ann.id}
                  className="p-3 rounded-xl bg-white/55 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className={`font-semibold ${
                        ann.priority === 'urgent'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-blue-700 dark:text-blue-400'
                      }`}
                    >
                      {ann.priority === 'urgent' ? 'Urgent' : 'Notice'}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">{ann.authorName}</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {ann.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{ann.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
