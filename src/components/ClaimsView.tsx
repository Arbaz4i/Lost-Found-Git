import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { Calendar, CheckCircle2, KeyRound, MapPin, XCircle } from 'lucide-react';
import { ClaimRequest } from '../types';
import { cancelPickupClaim, confirmClaimHandoff } from '../services/campusService';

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
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorById, setErrorById] = useState<Record<string, string>>({});

  const handleConfirm = async (claim: ClaimRequest) => {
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
    setBusyId(claim.id);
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
      <div className="liquid-glass rounded-2xl p-10 text-center space-y-2">
        <KeyRound className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" aria-hidden="true" />
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          No Pickup Claims Yet
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          When you claim a found item or someone schedules a pickup for an item you found, the handoff schedule and 6-character verification code will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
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
            ? 'text-emerald-700 dark:text-emerald-400'
            : claim.status === 'cancelled'
              ? 'text-slate-500 dark:text-slate-400'
              : 'text-amber-700 dark:text-amber-400';

        return (
          <div
            key={claim.id}
            className="liquid-glass rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5"
          >
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                <span aria-hidden="true">·</span>
                <span>Claimant: {claim.claimantName}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{claim.pickupDate}</span>
              </div>

              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {claim.itemTitle}
              </h3>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  {claim.pickupLocation}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  {claim.pickupSlot}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 bg-white/55 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2">
                <span className="font-semibold text-slate-800 dark:text-slate-100">Ownership Note: </span>
                {claim.ownershipNote}
              </p>

              {errorById[claim.id] && (
                <p className="text-xs text-red-700 dark:text-red-400 font-medium">
                  {errorById[claim.id]}
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
              {(isClaimant || isAdmin) && claim.status === 'pending_pickup' && (
                <div className="px-4 py-2.5 bg-slate-900/90 dark:bg-blue-600/25 border border-slate-800 dark:border-blue-400/30 text-white rounded-xl text-center backdrop-blur-md">
                  <span className="block text-[11px] text-slate-300 dark:text-blue-200">
                    Pickup Verification Code
                  </span>
                  <span className="font-mono text-lg font-bold tracking-widest tabular-nums">
                    {claim.verificationCode}
                  </span>
                </div>
              )}

              {canConfirmHandoff && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={8}
                    aria-label={`Enter verification code for ${claim.itemTitle}`}
                    value={codeInputs[claim.id] || ''}
                    onChange={(e) =>
                      setCodeInputs((prev) => ({
                        ...prev,
                        [claim.id]: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="6-char code"
                    className="w-28 px-3 py-2 text-sm font-mono uppercase bg-white/85 dark:bg-slate-950/65 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={busyId === claim.id}
                    onClick={() => handleConfirm(claim)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 rounded-xl hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    Confirm Handoff
                  </button>
                </div>
              )}

              {canCancel && (
                <button
                  type="button"
                  disabled={busyId === claim.id}
                  onClick={() => handleCancel(claim)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 border border-slate-200/80 dark:border-white/15 rounded-xl hover:border-red-300 dark:hover:border-red-400/40"
                >
                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  Cancel Pickup
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
