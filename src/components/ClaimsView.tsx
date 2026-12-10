import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { Calendar, CheckCircle2, KeyRound, MapPin, XCircle } from 'lucide-react';
import { ClaimRequest } from '../types';
import { cancelPickupClaim, confirmClaimHandoff } from '../services/campusService';
import { useLocalization } from '../i18n/localization';

interface ClaimsViewProps {
  claims: ClaimRequest[];
  user: User;
  isAdmin: boolean;
  onStatusBanner: (msg: string) => void;
}

export const ClaimsView: React.FC<ClaimsViewProps> = ({
  claims,
  user,
  isAdmin,
  onStatusBanner,
}) => {
  const { formatDateISO, formatPickupSlotLabel } = useLocalization();
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorById, setErrorById] = useState<Record<string, string>>({});

  const handleConfirm = async (claim: ClaimRequest) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorById((prev) => ({
        ...prev,
        [claim.id]: 'You are offline. Reconnect to confirm this handoff.',
      }));
      return;
    }
    const code = codeInputs[claim.id] || '';
    setBusyId(claim.id);
    setErrorById((prev) => ({ ...prev, [claim.id]: '' }));
    try {
      await confirmClaimHandoff({
        claim,
        enteredCode: code,
        user,
        isAdmin,
      });
      onStatusBanner(`Handoff confirmed for "${claim.itemTitle}". Item marked as returned.`);
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [claim.id]: err instanceof Error ? err.message : 'Verification failed.',
      }));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (claim: ClaimRequest) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorById((prev) => ({
        ...prev,
        [claim.id]: 'You are offline. Reconnect to cancel this pickup.',
      }));
      return;
    }
    setBusyId(claim.id);
    setErrorById((prev) => ({ ...prev, [claim.id]: '' }));
    try {
      await cancelPickupClaim(claim, user);
      onStatusBanner(`Pickup claim for "${claim.itemTitle}" cancelled.`);
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [claim.id]: err instanceof Error ? err.message : 'Could not cancel claim.',
      }));
    } finally {
      setBusyId(null);
    }
  };

  if (claims.length === 0) {
    return (
      <section aria-label="Empty pickup claims" className="liquid-glass rounded-2xl p-10 text-center space-y-2">
        <KeyRound className="w-8 h-8 text-slate-600 dark:text-slate-300 mx-auto" aria-hidden="true" />
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          No Pickup Claims Yet
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          When you claim a found item or someone schedules a pickup for an item you found, the handoff schedule and 6-character verification code will appear here.
        </p>
      </section>
    );
  }

  return (
    <ul aria-label="Pickup claims list" className="space-y-4">
      {claims.map((claim) => {
        const isClaimant = claim.claimantId === user.uid;
        const canConfirmHandoff =
          claim.status === 'pending_pickup' && (claim.finderId === user.uid || isAdmin);
        const canCancel =
          claim.status === 'pending_pickup' && (isClaimant || isAdmin);

        const statusLabel =
          claim.status === 'handed_off'
            ? 'Handed Off & Returned'
            : claim.status === 'cancelled'
              ? 'Cancelled'
              : 'Pending Pickup';

        const statusColor =
          claim.status === 'handed_off'
            ? 'text-emerald-800 dark:text-emerald-300'
            : claim.status === 'cancelled'
              ? 'text-slate-700 dark:text-slate-300'
              : 'text-amber-800 dark:text-amber-300';

        const claimError = errorById[claim.id];

        return (
          <li
            key={claim.id}
            className="liquid-glass rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5"
          >
            <div className="space-y-2 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="wrap-anywhere">Claimant: {claim.claimantName}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={claim.pickupDate} className="tabular-nums">
                  {formatDateISO(claim.pickupDate)}
                </time>
              </div>

              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 wrap-anywhere">
                {claim.itemTitle}
              </h2>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-700 dark:text-slate-200">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
                  <span className="wrap-anywhere">{claim.pickupLocation}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Calendar className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
                  <span className="wrap-anywhere">{formatPickupSlotLabel(claim.pickupSlot)}</span>
                </span>
              </div>

              <p className="text-xs text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/5 border border-slate-300/70 dark:border-white/15 rounded-xl px-3 py-2 wrap-anywhere">
                <span className="font-semibold text-slate-900 dark:text-slate-100">Ownership Note: </span>
                {claim.ownershipNote}
              </p>

              {claimError && (
                <p
                  id={`claim-error-${claim.id}`}
                  role="alert"
                  aria-live="assertive"
                  className="text-xs text-red-800 dark:text-red-300 font-medium"
                >
                  {claimError}
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
              {(isClaimant || isAdmin) && claim.status === 'pending_pickup' && (
                <div className="px-4 py-2.5 bg-slate-900 dark:bg-blue-950/80 border border-slate-800 dark:border-blue-400/40 text-white rounded-xl text-center">
                  <span className="block text-xs text-slate-200 dark:text-blue-200">
                    Pickup Verification Code
                  </span>
                  <span className="font-mono text-lg font-bold tracking-widest tabular-nums">
                    {claim.verificationCode}
                  </span>
                </div>
              )}

              {canConfirmHandoff && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    maxLength={8}
                    aria-label={`Enter verification code for ${claim.itemTitle}`}
                    aria-invalid={Boolean(claimError)}
                    aria-describedby={claimError ? `claim-error-${claim.id}` : undefined}
                    value={codeInputs[claim.id] || ''}
                    onChange={(e) =>
                      setCodeInputs((prev) => ({
                        ...prev,
                        [claim.id]: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="6-char code"
                    className="w-32 min-h-[2.75rem] sm:min-h-[2.5rem] px-3 py-2 text-sm font-mono uppercase bg-white/95 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-300 border border-slate-300 dark:border-white/20 rounded-xl focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    disabled={busyId === claim.id}
                    aria-label={`Confirm handoff for ${claim.itemTitle}`}
                    onClick={() => handleConfirm(claim)}
                    className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 rounded-xl hover:bg-emerald-600 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{busyId === claim.id ? 'Confirming...' : 'Confirm Handoff'}</span>
                  </button>
                </div>
              )}

              {canCancel && (
                <button
                  type="button"
                  disabled={busyId === claim.id}
                  aria-label={`Cancel pickup for ${claim.itemTitle}`}
                  onClick={() => handleCancel(claim)}
                  className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-red-800 dark:hover:text-red-300 border border-slate-300 dark:border-white/20 rounded-xl hover:border-red-400 dark:hover:border-red-400/50 disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{busyId === claim.id ? 'Updating...' : 'Cancel Pickup'}</span>
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
};
