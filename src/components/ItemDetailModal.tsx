import React, { useRef, useState } from 'react';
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
import { useAccessibleModal } from '../hooks/useAccessibleModal';
import { useLocalization } from '../i18n/localization';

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
  onViewOnLiveMap?: (itemId: string) => void;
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
  onViewOnLiveMap,
}) => {
  const { formatDateISO, formatPercent, getPickupSlotOptions, translateCategory } = useLocalization();
  const slotOptions = getPickupSlotOptions();
  const [showClaimForm, setShowClaimForm] = useState(false);
  const [pickupLocation, setPickupLocation] = useState(CAMPUS_LOCATIONS[7]);
  const [pickupDate, setPickupDate] = useState(new Date().toISOString().slice(0, 10));
  const [pickupSlot, setPickupSlot] = useState(PICKUP_SLOTS[2]);
  const [ownershipNote, setOwnershipNote] = useState('');
  const [pairedLostItemId, setPairedLostItemId] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [scanningMatches, setScanningMatches] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useAccessibleModal(modalRef, onClose);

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
    'w-full min-h-[2.75rem] sm:min-h-[2.5rem] px-3 py-2 text-sm bg-white/95 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-300 border border-slate-300 dark:border-white/20 rounded-xl focus:outline-none focus:border-blue-600';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-detail-title"
        className="liquid-glass-elevated rounded-2xl max-w-3xl w-full modal-scroll-safe md:overflow-hidden my-4 sm:my-8"
      >
        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Left media column */}
          <div className="md:col-span-5 bg-white/50 dark:bg-slate-950/40 border-b md:border-b-0 md:border-e border-slate-200/80 dark:border-white/15 flex flex-col justify-between">
            <ItemImage
              src={item.photoUrl}
              alt={`${item.type === 'lost' ? 'Lost' : 'Found'} item: ${item.title}`}
              category={item.category}
              className="w-full h-56 sm:h-64 md:h-72 object-cover"
            />
            <dl className="p-4 space-y-2 text-xs text-slate-700 dark:text-slate-200">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600 dark:text-slate-400">Status</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100 text-end">{statusText}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600 dark:text-slate-400">Color</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200 text-end wrap-anywhere">{item.color}</dd>
              </div>
              {item.brand && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Brand</dt>
                  <dd className="font-medium text-slate-800 dark:text-slate-200 text-end wrap-anywhere">{item.brand}</dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600 dark:text-slate-400">Reported by</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200 text-end wrap-anywhere">{item.reporterName}</dd>
              </div>
            </dl>
          </div>

          {/* Right details & workflow column */}
          <div className="md:col-span-7 p-5 sm:p-6 space-y-5 modal-detail-right-scroll min-w-0">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 mb-1">
                  <span
                    className={
                      item.type === 'lost'
                        ? 'font-semibold text-amber-800 dark:text-amber-300'
                        : 'font-semibold text-emerald-800 dark:text-emerald-300'
                    }
                  >
                    {item.type === 'lost' ? 'Lost Item' : 'Found Item'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{translateCategory(item.category)}</span>
                  <span aria-hidden="true">·</span>
                  <time dateTime={item.dateOccurred} className="tabular-nums">
                    {formatDateISO(item.dateOccurred)}
                  </time>
                </div>
                <h2 id="item-detail-title" className="text-xl font-bold text-slate-900 dark:text-slate-100 wrap-anywhere">
                  {item.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close item details"
                className="min-w-[2.75rem] min-h-[2.75rem] sm:min-w-[2.5rem] sm:min-h-[2.5rem] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-700 dark:text-slate-200">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
                <span className="wrap-anywhere">{item.location}</span>
              </div>
              {typeof item.lat === 'number' && typeof item.lng === 'number' && onViewOnLiveMap && (
                <button
                  type="button"
                  onClick={() => onViewOnLiveMap(item.id)}
                  className="text-xs font-semibold text-blue-700 dark:text-blue-300 hover:underline shrink-0 tabular-nums"
                >
                  View on Live Map ({item.lat.toFixed(4)}, {item.lng.toFixed(4)})
                </button>
              )}
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed wrap-anywhere">{item.description}</p>

            {item.identifyingDetails && (
              <div className="p-3 bg-white/70 dark:bg-white/5 border border-slate-300/70 dark:border-white/15 rounded-xl text-xs text-slate-700 dark:text-slate-200">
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
                    aria-expanded={showClaimForm}
                    onClick={() => {
                      if (!isVerified) {
                        onRequireAuth();
                        return;
                      }
                      setShowClaimForm((prev) => !prev);
                    }}
                    className="min-h-[2.5rem] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 transition-colors"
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
                    className="min-h-[2.5rem] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white/85 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15 disabled:opacity-50 transition-colors"
                  >
                    <ScanSearch className="w-4 h-4" aria-hidden="true" />
                    {scanningMatches ? 'Scanning Campus Items...' : 'Run Smart Match Scan'}
                  </button>
                )}

                {isAdmin && (
                  <button
                    type="button"
                    onClick={handleAdminMarkReturned}
                    className="min-h-[2.5rem] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-emerald-900 dark:text-emerald-200 bg-emerald-500/15 border border-emerald-600/35 rounded-xl hover:bg-emerald-500/25 transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    Mark Returned
                  </button>
                )}
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                aria-live="assertive"
                className="p-3 rounded-xl bg-red-500/10 border border-red-600/30 text-xs text-red-900 dark:text-red-200"
              >
                {errorMsg}
              </div>
            )}

            {showClaimForm && item.status !== 'returned' && (
              <form
                onSubmit={handleSubmitClaim}
                aria-busy={submittingClaim}
                className="p-4 bg-white/70 dark:bg-slate-950/50 border border-slate-300/80 dark:border-white/15 rounded-xl space-y-3.5"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Clock className="w-4 h-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                  Schedule Pickup &amp; Generate Verification Code
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="claim-location" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                      Pickup Desk
                    </label>
                    <select
                      id="claim-location"
                      value={pickupLocation}
                      onChange={(e) => setPickupLocation(e.target.value)}
                      className={inputCls}
                    >
                      {CAMPUS_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc} className="dark:bg-slate-900">
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="claim-date" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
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
                    <label htmlFor="claim-slot" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                      Preferred Time Window
                    </label>
                    <select
                      id="claim-slot"
                      value={pickupSlot}
                      onChange={(e) => setPickupSlot(e.target.value)}
                      className={inputCls}
                    >
                      {slotOptions.map((slot) => (
                        <option key={slot.value} value={slot.value} className="dark:bg-slate-900">
                          {slot.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {userOpenLostItems.length > 0 && (
                    <div className="sm:col-span-2">
                      <label htmlFor="claim-paired-lost" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                        Link to Your Lost Report (Optional)
                      </label>
                      <select
                        id="claim-paired-lost"
                        value={pairedLostItemId}
                        onChange={(e) => setPairedLostItemId(e.target.value)}
                        className={inputCls}
                      >
                        <option value="" className="dark:bg-slate-900">None</option>
                        {userOpenLostItems.map((lost) => (
                          <option key={lost.id} value={lost.id} className="dark:bg-slate-900">
                            {lost.title} ({formatDateISO(lost.dateOccurred)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="sm:col-span-2">
                    <label htmlFor="claim-proof" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                      Proof of Ownership Note <span className="text-slate-600 dark:text-slate-400">(required)</span>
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
                    className="min-h-[2.5rem] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingClaim}
                    className="min-h-[2.5rem] px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 disabled:opacity-50"
                  >
                    {submittingClaim ? 'Creating Claim...' : 'Confirm Pickup & Get Verification Code'}
                  </button>
                </div>
              </form>
            )}

            {(isOwner || isAdmin || relatedMatches.length > 0) && (
              <section
                aria-label="Suggested Matches"
                className="pt-4 border-t border-slate-200/80 dark:border-white/15 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Suggested Matches ({relatedMatches.length})
                  </h3>
                </div>

                {relatedMatches.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    No suggested matches yet. Use "Run Smart Match Scan" to compare against active campus reports.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {relatedMatches.map((m) => {
                      const otherId = m.lostItemId === item.id ? m.foundItemId : m.lostItemId;
                      const otherItem = allItems.find((it) => it.id === otherId);
                      const otherTitle =
                        otherItem?.title ||
                        (m.lostItemId === item.id ? m.foundTitle : m.lostTitle);

                      return (
                        <li
                          key={m.id}
                          className="p-3.5 border border-slate-300/70 dark:border-white/15 rounded-xl bg-white/70 dark:bg-white/5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 wrap-anywhere">
                                {otherTitle}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                                <span className="font-mono font-semibold text-blue-700 dark:text-blue-300 tabular-nums">
                                  {formatPercent(m.score)} match
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{m.status === 'confirmed' ? 'Confirmed' : 'Suggested'}</span>
                              </div>
                            </div>
                            {otherItem && (
                              <button
                                type="button"
                                onClick={() => onSelectItem(otherItem)}
                                className="min-h-[2.75rem] sm:min-h-[2.25rem] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-800 dark:text-blue-200 bg-blue-500/15 rounded-lg hover:bg-blue-500/25 shrink-0"
                              >
                                <span>View Item</span>
                                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
                              </button>
                            )}
                          </div>

                          <ul className="text-xs text-slate-700 dark:text-slate-200 space-y-0.5 list-disc list-inside wrap-anywhere">
                            {m.reasons.map((reason, idx) => (
                              <li key={idx}>{reason}</li>
                            ))}
                          </ul>

                          {(isOwner || isAdmin) && m.status === 'suggested' && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleMatchAction(m.id, 'confirmed')}
                                className="min-h-[2.75rem] sm:min-h-[2.25rem] px-3 py-1.5 text-xs font-medium text-emerald-900 dark:text-emerald-200 bg-emerald-500/15 rounded-lg hover:bg-emerald-500/25"
                              >
                                Confirm Match
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMatchAction(m.id, 'dismissed')}
                                className="min-h-[2.75rem] sm:min-h-[2.25rem] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-200/80 dark:bg-white/10 rounded-lg hover:bg-slate-200 dark:hover:bg-white/15"
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
