import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowRight, CheckCircle2, Clock, MapPin, ScanSearch, ShieldCheck, X } from 'lucide-react';
import {
  CAMPUS_LOCATIONS,
  CampusItem,
  ClaimRequest,
  ItemMatch,
  PICKUP_SLOTS,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';
import {
  createPickupClaim,
  findAndSaveSmartMatches,
  markItemReturnedByAdmin,
  updateMatchStatus,
} from '../services/campusService';
import { ItemImage } from './ItemImage';

interface ItemDetailModalProps {
  item: CampusItem;
  allItems: CampusItem[];
  matches: ItemMatch[];
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  onClose: () => void;
  onSelectItem: (item: CampusItem) => void;
  onClaimCreated: (claim: ClaimRequest) => void;
  onRequireAuth: () => void;
  onNotifyBanner: (message: string) => void;
}

export const ItemDetailModal: React.FC<ItemDetailModalProps> = ({
  item,
  allItems,
  matches,
  user,
  profile,
  isAdmin,
  onClose,
  onSelectItem,
  onClaimCreated,
  onRequireAuth,
  onNotifyBanner,
}) => {
  const [showClaimForm, setShowClaimForm] = useState(false);
  const [pickupLocation, setPickupLocation] = useState(CAMPUS_LOCATIONS[7]);
  const [pickupDate, setPickupDate] = useState(new Date().toISOString().slice(0, 10));
  const [pickupSlot, setPickupSlot] = useState(PICKUP_SLOTS[2]);
  const [ownershipNote, setOwnershipNote] = useState('');
  const [pairedLostItemId, setPairedLostItemId] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [scanningMatches, setScanningMatches] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isOwner = Boolean(user && item.reporterId === user.uid);
  const isVerified = Boolean(user && user.emailVerified);

  const relatedMatches = matches
    .filter(
      (m) =>
        m.status !== 'dismissed' &&
        (m.lostItemId === item.id || m.foundItemId === item.id)
    )
    .sort((a, b) => b.score - a.score);

  const userOpenLostItems = allItems.filter(
    (it) => user && it.reporterId === user.uid && it.type === 'lost' && it.status !== 'returned'
  );

  const handleScanMatches = async () => {
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }
    setScanningMatches(true);
    setErrorMsg(null);
    const { createdMatches, matchError } = await findAndSaveSmartMatches({
      targetItem: item,
      allItems,
      currentUser: user,
      existingMatches: matches,
    });
    setScanningMatches(false);
    if (matchError) {
      setErrorMsg(matchError);
    } else if (createdMatches.length === 0) {
      onNotifyBanner('Smart match scan completed — no new matches above 45% similarity found.');
    } else {
      onNotifyBanner(`Found ${createdMatches.length} new potential match(es)!`);
    }
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      onRequireAuth();
      return;
    }
    if (ownershipNote.trim().length < VALIDATION_LIMITS.ownershipNoteMin) {
      setErrorMsg(
        `Please add at least ${VALIDATION_LIMITS.ownershipNoteMin} characters describing proof of ownership.`
      );
      return;
    }
    setSubmittingClaim(true);
    setErrorMsg(null);
    try {
      const claim = await createPickupClaim({
        item,
        pairedLostItemId: pairedLostItemId || undefined,
        pickupLocation,
        pickupDate,
        pickupSlot,
        ownershipNote,
        user,
        profile,
      });
      onClaimCreated(claim);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit pickup claim.');
    } finally {
      setSubmittingClaim(false);
    }
  };

  const handleAdminMarkReturned = async () => {
    if (!user || !isAdmin) return;
    try {
      await markItemReturnedByAdmin(item, user);
      onNotifyBanner(`"${item.title}" marked as returned.`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleMatchAction = async (matchId: string, status: 'confirmed' | 'dismissed') => {
    setErrorMsg(null);
    try {
      await updateMatchStatus(matchId, status);
      onNotifyBanner(
        status === 'confirmed' ? 'Match confirmed.' : 'Match suggestion dismissed.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update match status.');
    }
  };

  const statusText =
    item.status === 'returned'
      ? 'Returned to Owner'
      : item.status === 'claim_pending'
        ? 'Pickup Scheduled'
        : item.status === 'matched'
          ? 'Match Identified'
          : 'Active Listing';

  const inputCls =
    'w-full px-3 py-2 text-sm bg-white/85 dark:bg-slate-950/65 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-detail-title"
    >
      <div className="liquid-glass-elevated rounded-2xl max-w-3xl w-full overflow-hidden my-8">
        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Left media column */}
          <div className="md:col-span-5 bg-white/40 dark:bg-slate-950/35 border-b md:border-b-0 md:border-r border-slate-200/70 dark:border-white/10 flex flex-col justify-between">
            <ItemImage
              src={item.photoUrl}
              alt={item.title}
              category={item.category}
              className="w-full h-64 md:h-72 object-cover"
            />
            <div className="p-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Status</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{statusText}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Color</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{item.color}</span>
              </div>
              {item.brand && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Brand</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{item.brand}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Reported by</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{item.reporterName}</span>
              </div>
            </div>
          </div>

          {/* Right details & workflow column */}
          <div className="md:col-span-7 p-6 space-y-5 max-h-[82vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                  <span
                    className={
                      item.type === 'lost'
                        ? 'font-semibold text-amber-700 dark:text-amber-400'
                        : 'font-semibold text-emerald-700 dark:text-emerald-400'
                    }
                  >
                    {item.type === 'lost' ? 'Lost Item' : 'Found Item'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{item.dateOccurred}</span>
                </div>
                <h2 id="item-detail-title" className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {item.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close item details"
                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <MapPin className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span>{item.location}</span>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{item.description}</p>

            {item.identifyingDetails && (
              <div className="p-3 bg-white/55 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 rounded-xl text-xs text-slate-700 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100 block mb-0.5">
                  Distinguishing Detail
                </span>
                {item.identifyingDetails}
              </div>
            )}

            {item.status !== 'returned' && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {item.type === 'found' && item.status !== 'claim_pending' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!isVerified) {
                        onRequireAuth();
                        return;
                      }
                      setShowClaimForm((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    {showClaimForm ? 'Hide Claim Form' : 'Claim & Schedule Pickup'}
                  </button>
                )}

                {(isOwner || isAdmin) && (
                  <button
                    type="button"
                    disabled={scanningMatches}
                    onClick={handleScanMatches}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/10 border border-slate-200/80 dark:border-white/15 rounded-xl hover:bg-white dark:hover:bg-white/15 disabled:opacity-50 transition-colors"
                  >
                    <ScanSearch className="w-4 h-4" aria-hidden="true" />
                    {scanningMatches ? 'Scanning Campus Items...' : 'Run Smart Match Scan'}
                  </button>
                )}

                {isAdmin && (
                  <button
                    type="button"
                    onClick={handleAdminMarkReturned}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-xl hover:bg-emerald-500/25 transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    Mark Returned
                  </button>
                )}
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-800 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            {showClaimForm && item.status !== 'returned' && (
              <form
                onSubmit={handleSubmitClaim}
                className="p-4 bg-white/55 dark:bg-slate-950/45 border border-slate-200/80 dark:border-white/10 rounded-xl space-y-3.5"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  Schedule Pickup &amp; Generate Verification Code
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="claim-location" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Pickup Desk
                    </label>
                    <select
                      id="claim-location"
                      value={pickupLocation}
                      onChange={(e) => setPickupLocation(e.target.value)}
                      className={inputCls}
                    >
                      {CAMPUS_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="claim-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Pickup Date
                    </label>
                    <input
                      id="claim-date"
                      type="date"
                      required
                      value={pickupDate}
                      onChange={(e) => setPickupDate(e.target.value)}
                      className={`${inputCls} tabular-nums`}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="claim-slot" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Preferred Time Window
                    </label>
                    <select
                      id="claim-slot"
                      value={pickupSlot}
                      onChange={(e) => setPickupSlot(e.target.value)}
                      className={inputCls}
                    >
                      {PICKUP_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  </div>

                  {userOpenLostItems.length > 0 && (
                    <div className="sm:col-span-2">
                      <label htmlFor="claim-paired-lost" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Link to Your Lost Report (Optional)
                      </label>
                      <select
                        id="claim-paired-lost"
                        value={pairedLostItemId}
                        onChange={(e) => setPairedLostItemId(e.target.value)}
                        className={inputCls}
                      >
                        <option value="">None</option>
                        {userOpenLostItems.map((lost) => (
                          <option key={lost.id} value={lost.id}>
                            {lost.title} ({lost.dateOccurred})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="sm:col-span-2">
                    <label htmlFor="claim-proof" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Proof of Ownership Note *
                    </label>
                    <textarea
                      id="claim-proof"
                      rows={2}
                      required
                      minLength={VALIDATION_LIMITS.ownershipNoteMin}
                      maxLength={VALIDATION_LIMITS.ownershipNoteMax}
                      value={ownershipNote}
                      onChange={(e) => setOwnershipNote(e.target.value)}
                      placeholder="Describe a sticker, contents, serial number, or mark that confirms this item is yours."
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowClaimForm(false)}
                    className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingClaim}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-50"
                  >
                    {submittingClaim ? 'Creating Claim...' : 'Confirm Pickup & Get Verification Code'}
                  </button>
                </div>
              </form>
            )}

            {(isOwner || isAdmin || relatedMatches.length > 0) && (
              <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Suggested Matches ({relatedMatches.length})
                  </h3>
                </div>

                {relatedMatches.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No suggested matches yet. Use "Run Smart Match Scan" to compare against active campus reports.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {relatedMatches.map((m) => {
                      const otherId = m.lostItemId === item.id ? m.foundItemId : m.lostItemId;
                      const otherItem = allItems.find((it) => it.id === otherId);
                      const otherTitle =
                        otherItem?.title ||
                        (m.lostItemId === item.id ? m.foundTitle : m.lostTitle);

                      return (
                        <div
                          key={m.id}
                          className="p-3.5 border border-slate-200/80 dark:border-white/10 rounded-xl bg-white/55 dark:bg-white/5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {otherTitle}
                              </p>
                              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                <span className="font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                                  {m.score}% match score
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{m.status === 'confirmed' ? 'Confirmed' : 'Suggested'}</span>
                              </div>
                            </div>
                            {otherItem && (
                              <button
                                type="button"
                                onClick={() => onSelectItem(otherItem)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-500/15 rounded-lg hover:bg-blue-500/25 whitespace-nowrap shrink-0"
                              >
                                View Item
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>

                          <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5 list-disc list-inside">
                            {m.reasons.map((reason, idx) => (
                              <li key={idx}>{reason}</li>
                            ))}
                          </ul>

                          {(isOwner || isAdmin) && m.status === 'suggested' && (
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleMatchAction(m.id, 'confirmed')}
                                className="px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-500/15 rounded-lg hover:bg-emerald-500/25"
                              >
                                Confirm Match
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMatchAction(m.id, 'dismissed')}
                                className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-200/70 dark:bg-white/10 rounded-lg hover:bg-slate-200 dark:hover:bg-white/15"
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
