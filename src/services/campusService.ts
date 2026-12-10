import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { fetchWithTimeout } from '../utils/network';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  CampusAnnouncement,
  CampusItem,
  ClaimRequest,
  ItemCategory,
  ItemMatch,
  ItemType,
  NotificationLog,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';

async function getBearerHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function generateVerificationCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

function clamp(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function formatTimestamp(ts: unknown, intlLocale?: string): string {
  if (!ts) return 'Just now';
  const formatter = new Intl.DateTimeFormat(intlLocale || undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  if (typeof ts === 'string') {
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? ts : formatter.format(parsed);
  }
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
    const d = (ts as { toDate: () => Date }).toDate();
    return formatter.format(d);
  }
  return '';
}

export function timestampToMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export async function dispatchEmailNotification(params: {
  to: string[];
  subject: string;
  text: string;
}): Promise<{ emailSent: boolean; deliveryChannel: 'email_and_inapp' | 'inapp_logged' }> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetchWithTimeout('/api/notify', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
      timeoutMs: 8000,
    });
    if (!res.ok) {
      return { emailSent: false, deliveryChannel: 'inapp_logged' };
    }
    const data = (await res.json()) as {
      emailSent?: boolean;
      deliveryChannel?: 'email_and_inapp' | 'inapp_logged';
    };
    return {
      emailSent: Boolean(data.emailSent),
      deliveryChannel: data.deliveryChannel === 'email_and_inapp' ? 'email_and_inapp' : 'inapp_logged',
    };
  } catch {
    return { emailSent: false, deliveryChannel: 'inapp_logged' };
  }
}

export async function logNotification(params: {
  recipientId: string;
  recipientEmail?: string;
  type: NotificationLog['type'];
  subject: string;
  message: string;
  relatedItemId?: string;
  createdBy: string;
}): Promise<NotificationLog> {
  const id = makeSafeId('notif');
  const delivery = params.recipientEmail
    ? await dispatchEmailNotification({
        to: [params.recipientEmail],
        subject: params.subject,
        text: params.message,
      })
    : { emailSent: false, deliveryChannel: 'inapp_logged' as const };

  const payload = {
    id,
    recipientId: params.recipientId,
    ...(params.recipientEmail ? { recipientEmail: clamp(params.recipientEmail, VALIDATION_LIMITS.emailMax) } : {}),
    type: params.type,
    subject: clamp(params.subject, 160),
    message: clamp(params.message, 1000),
    ...(params.relatedItemId ? { relatedItemId: params.relatedItemId } : {}),
    deliveryChannel: delivery.deliveryChannel,
    emailSent: delivery.emailSent,
    read: false,
    createdBy: params.createdBy,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'notifications', id), payload);
    return payload as NotificationLog;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function ensureUserProfile(
  user: User,
  overrides?: { displayName?: string; gradeOrDept?: string }
): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const isBootAdmin =
    user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  try {
    const snap = await getDoc(userRef);
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    const isListedAdmin = adminSnap.exists() || isBootAdmin;

    if (isBootAdmin && !adminSnap.exists()) {
      await setDoc(doc(db, 'admins', user.uid), {
        uid: user.uid,
        email: user.email || BOOTSTRAPPED_ADMIN_EMAIL,
        addedAt: serverTimestamp(),
      });
    }

    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      return {
        ...data,
        role: isListedAdmin ? 'admin' : data.role,
      };
    }

    let pendingMeta: { displayName?: string; gradeOrDept?: string } | undefined;
    try {
      const rawPending = localStorage.getItem('campusfind_pending_signup');
      if (rawPending) {
        pendingMeta = JSON.parse(rawPending) as { displayName?: string; gradeOrDept?: string };
      }
    } catch {
      // Ignore storage errors
    }

    const effectiveDisplayName =
      overrides?.displayName || pendingMeta?.displayName || user.displayName || '';
    const effectiveGradeOrDept =
      overrides?.gradeOrDept || pendingMeta?.gradeOrDept || '';

    if (!user.emailVerified) {
      return {
        uid: user.uid,
        displayName: clamp(effectiveDisplayName || 'Student', VALIDATION_LIMITS.displayNameMax),
        email: clamp(user.email || '', VALIDATION_LIMITS.emailMax),
        role: 'student',
        gradeOrDept: clamp(effectiveGradeOrDept, VALIDATION_LIMITS.gradeOrDeptMax),
        notifyNewItems: true,
        notifyMatches: true,
        notifyAnnouncements: true,
      };
    }

    const newProfile = {
      uid: user.uid,
      displayName: clamp(
        effectiveDisplayName || user.email?.split('@')[0] || 'Student',
        VALIDATION_LIMITS.displayNameMax
      ),
      email: clamp(user.email || '', VALIDATION_LIMITS.emailMax),
      role: isListedAdmin ? ('admin' as const) : ('student' as const),
      gradeOrDept: clamp(effectiveGradeOrDept || 'General Campus', VALIDATION_LIMITS.gradeOrDeptMax),
      notifyNewItems: true,
      notifyMatches: true,
      notifyAnnouncements: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, newProfile);
    try {
      localStorage.removeItem('campusfind_pending_signup');
    } catch {
      // Ignore storage errors
    }
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function updateUserPreferences(
  uid: string,
  updates: Pick<UserProfile, 'displayName' | 'gradeOrDept' | 'notifyNewItems' | 'notifyMatches' | 'notifyAnnouncements'>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clamp(updates.displayName, VALIDATION_LIMITS.displayNameMax),
      gradeOrDept: clamp(updates.gradeOrDept || '', VALIDATION_LIMITS.gradeOrDeptMax),
      notifyNewItems: updates.notifyNewItems,
      notifyMatches: updates.notifyMatches,
      notifyAnnouncements: updates.notifyAnnouncements,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function uploadItemPhoto(dataUrl: string): Promise<string> {
  const headers = await getBearerHeaders();
  const res = await fetchWithTimeout('/api/uploads', {
    method: 'POST',
    headers,
    body: JSON.stringify({ dataUrl }),
    timeoutMs: 18000,
  });
  const data = (await res.json()) as { photoUrl?: string; error?: string };
  if (!res.ok || !data.photoUrl) {
    throw new Error(data.error || 'Failed to upload image.');
  }
  return data.photoUrl;
}

export async function findAndSaveSmartMatches(params: {
  targetItem: CampusItem;
  allItems: CampusItem[];
  currentUser: User;
  existingMatches: ItemMatch[];
}): Promise<{ createdMatches: ItemMatch[]; matchError?: string }> {
  const oppositeType: ItemType = params.targetItem.type === 'lost' ? 'found' : 'lost';
  const candidates = params.allItems.filter(
    (item) =>
      item.id !== params.targetItem.id &&
      item.type === oppositeType &&
      item.status !== 'returned'
  );

  if (candidates.length === 0) {
    return { createdMatches: [] };
  }

  try {
    const headers = await getBearerHeaders();
    const res = await fetchWithTimeout('/api/match', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        targetItem: {
          id: params.targetItem.id,
          type: params.targetItem.type,
          title: params.targetItem.title,
          category: params.targetItem.category,
          color: params.targetItem.color,
          brand: params.targetItem.brand || '',
          location: params.targetItem.location,
          dateOccurred: params.targetItem.dateOccurred,
          description: params.targetItem.description,
          photoUrl: params.targetItem.photoUrl || '',
        },
        candidates: candidates.map((c) => ({
          id: c.id,
          type: c.type,
          title: c.title,
          category: c.category,
          color: c.color,
          brand: c.brand || '',
          location: c.location,
          dateOccurred: c.dateOccurred,
          description: c.description,
          photoUrl: c.photoUrl || '',
        })),
      }),
      timeoutMs: 25000,
    });

    const data = (await res.json()) as {
      matches?: Array<{ candidateId: string; score: number; reasons: string[] }>;
      error?: string;
    };

    if (!res.ok) {
      return { createdMatches: [], matchError: data.error || 'Smart matching unavailable.' };
    }

    const returnedMatches = data.matches || [];
    const createdMatches: ItemMatch[] = [];

    for (const match of returnedMatches) {
      const candidate = candidates.find((c) => c.id === match.candidateId);
      if (!candidate) continue;

      const lostItem = params.targetItem.type === 'lost' ? params.targetItem : candidate;
      const foundItem = params.targetItem.type === 'found' ? params.targetItem : candidate;

      const alreadyExists = params.existingMatches.some(
        (m) => m.lostItemId === lostItem.id && m.foundItemId === foundItem.id
      );
      if (alreadyExists) continue;

      const matchId = makeSafeId('match');
      const matchPayload = {
        id: matchId,
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        lostOwnerId: lostItem.reporterId,
        foundOwnerId: foundItem.reporterId,
        lostTitle: clamp(lostItem.title, VALIDATION_LIMITS.titleMax),
        foundTitle: clamp(foundItem.title, VALIDATION_LIMITS.titleMax),
        score: match.score,
        reasons: match.reasons.slice(0, 4),
        status: 'suggested' as const,
        createdBy: params.currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'matches', matchId), matchPayload);
        createdMatches.push(matchPayload);

        await logNotification({
          recipientId: lostItem.reporterId,
          recipientEmail:
            lostItem.reporterId === params.currentUser.uid ? params.currentUser.email || undefined : undefined,
          type: 'match_found',
          subject: `Possible ${match.score}% match for "${lostItem.title}"`,
          message: `A found item ("${foundItem.title}" at ${foundItem.location}) scored ${match.score}% similarity with your lost item. Reasons: ${match.reasons.join('; ')}.`,
          relatedItemId: foundItem.id,
          createdBy: params.currentUser.uid,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `matches/${matchId}`);
      }
    }

    return { createdMatches };
  } catch (error) {
    return {
      createdMatches: [],
      matchError: error instanceof Error ? error.message : 'Smart matching request failed.',
    };
  }
}

export async function createCampusItem(params: {
  input: {
    type: ItemType;
    title: string;
    category: ItemCategory;
    color: string;
    brand?: string;
    location: string;
    dateOccurred: string;
    description: string;
    identifyingDetails?: string;
    photoUrl?: string;
    lat?: number;
    lng?: number;
    accuracyMeters?: number;
  };
  user: User;
  profile: UserProfile | null;
  allItems: CampusItem[];
  existingMatches: ItemMatch[];
}): Promise<{ item: CampusItem; createdMatches: ItemMatch[]; matchError?: string }> {
  const id = makeSafeId('item');
  const reporterName = clamp(
    params.profile?.displayName || params.user.displayName || params.user.email?.split('@')[0] || 'Student',
    VALIDATION_LIMITS.displayNameMax
  );

  const hasValidCoords =
    typeof params.input.lat === 'number' &&
    Number.isFinite(params.input.lat) &&
    typeof params.input.lng === 'number' &&
    Number.isFinite(params.input.lng);

  const itemDoc = {
    id,
    type: params.input.type,
    title: clamp(params.input.title, VALIDATION_LIMITS.titleMax),
    category: params.input.category,
    color: clamp(params.input.color, VALIDATION_LIMITS.colorMax),
    ...(params.input.brand?.trim() ? { brand: clamp(params.input.brand, VALIDATION_LIMITS.brandMax) } : {}),
    location: clamp(params.input.location, VALIDATION_LIMITS.locationMax),
    dateOccurred: clamp(params.input.dateOccurred, VALIDATION_LIMITS.dateMax),
    description: clamp(params.input.description, VALIDATION_LIMITS.descriptionMax),
    ...(params.input.identifyingDetails?.trim()
      ? { identifyingDetails: clamp(params.input.identifyingDetails, VALIDATION_LIMITS.identifyingDetailsMax) }
      : {}),
    ...(params.input.photoUrl?.trim()
      ? { photoUrl: clamp(params.input.photoUrl, VALIDATION_LIMITS.photoUrlMax) }
      : {}),
    ...(hasValidCoords
      ? {
          lat: Math.min(90, Math.max(-90, Number(params.input.lat!.toFixed(6)))),
          lng: Math.min(180, Math.max(-180, Number(params.input.lng!.toFixed(6)))),
          ...(typeof params.input.accuracyMeters === 'number' &&
          Number.isFinite(params.input.accuracyMeters)
            ? {
                accuracyMeters: Math.min(
                  50000,
                  Math.max(0, Math.round(params.input.accuracyMeters))
                ),
              }
            : {}),
        }
      : {}),
    status: 'open' as const,
    visibility: 'campus' as const,
    reporterId: params.user.uid,
    reporterName,
    matchedItemIds: [] as string[],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'items', id), itemDoc);
    batch.set(doc(db, 'items', id, 'private', 'contact'), {
      reporterId: params.user.uid,
      reporterEmail: clamp(params.user.email || '', VALIDATION_LIMITS.emailMax),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `items/${id}`);
  }

  const createdItem: CampusItem = { ...itemDoc };

  await logNotification({
    recipientId: params.user.uid,
    recipientEmail: params.user.email || undefined,
    type: 'new_item',
    subject: `${params.input.type === 'lost' ? 'Lost' : 'Found'} item posted: ${createdItem.title}`,
    message: `Your ${params.input.type} report for "${createdItem.title}" (${createdItem.location}) is now active in CampusFind. We'll notify you automatically if a potential match appears.`,
    relatedItemId: id,
    createdBy: params.user.uid,
  });

  const { createdMatches, matchError } = await findAndSaveSmartMatches({
    targetItem: createdItem,
    allItems: params.allItems,
    currentUser: params.user,
    existingMatches: params.existingMatches,
  });

  return { item: createdItem, createdMatches, matchError };
}

export async function updateMatchStatus(
  matchId: string,
  status: 'suggested' | 'confirmed' | 'dismissed'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'matches', matchId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function updateItemCoordinates(params: {
  itemId: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'items', params.itemId), {
      lat: Math.min(90, Math.max(-90, Number(params.lat.toFixed(6)))),
      lng: Math.min(180, Math.max(-180, Number(params.lng.toFixed(6)))),
      accuracyMeters: Math.min(50000, Math.max(0, Math.round(params.accuracyMeters))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `items/${params.itemId}`);
  }
}

export async function createPickupClaim(params: {
  item: CampusItem;
  pairedLostItemId?: string;
  pickupLocation: string;
  pickupDate: string;
  pickupSlot: string;
  ownershipNote: string;
  user: User;
  profile: UserProfile | null;
}): Promise<ClaimRequest> {
  if (params.item.status === 'returned') {
    throw new Error('This item has already been returned to its owner.');
  }
  if (params.item.status === 'claim_pending') {
    throw new Error('A pickup claim is already scheduled for this item.');
  }
  const id = makeSafeId('claim');
  const verificationCode = generateVerificationCode();
  const claimantName = clamp(
    params.profile?.displayName || params.user.displayName || params.user.email?.split('@')[0] || 'Student',
    VALIDATION_LIMITS.displayNameMax
  );

  const claimDoc = {
    id,
    itemId: params.item.id,
    ...(params.pairedLostItemId ? { pairedLostItemId: params.pairedLostItemId } : {}),
    itemTitle: clamp(params.item.title, VALIDATION_LIMITS.titleMax),
    claimantId: params.user.uid,
    claimantName,
    finderId: params.item.reporterId,
    pickupLocation: clamp(params.pickupLocation, VALIDATION_LIMITS.locationMax),
    pickupDate: clamp(params.pickupDate, VALIDATION_LIMITS.dateMax),
    pickupSlot: clamp(params.pickupSlot, 60),
    ownershipNote: clamp(params.ownershipNote, VALIDATION_LIMITS.ownershipNoteMax),
    verificationCode,
    status: 'pending_pickup' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'claims', id), claimDoc);
    if (params.item.status === 'open' || params.item.status === 'matched') {
      batch.update(doc(db, 'items', params.item.id), {
        status: 'claim_pending',
        activeClaimId: id,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `claims/${id}`);
  }

  await logNotification({
    recipientId: params.user.uid,
    recipientEmail: params.user.email || undefined,
    type: 'claim_created',
    subject: `Pickup scheduled for "${params.item.title}" — Code ${verificationCode}`,
    message: `Your pickup claim is scheduled for ${claimDoc.pickupDate} (${claimDoc.pickupSlot}) at ${claimDoc.pickupLocation}. Present verification code ${verificationCode} at handoff.`,
    relatedItemId: params.item.id,
    createdBy: params.user.uid,
  });

  if (params.item.reporterId !== params.user.uid) {
    await logNotification({
      recipientId: params.item.reporterId,
      type: 'claim_created',
      subject: `New claim request for "${params.item.title}"`,
      message: `${claimantName} scheduled a pickup for ${claimDoc.pickupDate} (${claimDoc.pickupSlot}) at ${claimDoc.pickupLocation}. Ask for verification code ${verificationCode} at handoff.`,
      relatedItemId: params.item.id,
      createdBy: params.user.uid,
    });
  }

  return claimDoc;
}

export async function confirmClaimHandoff(params: {
  claim: ClaimRequest;
  enteredCode: string;
  user: User;
  isAdmin: boolean;
}): Promise<void> {
  const normalized = params.enteredCode.trim().toUpperCase();
  if (normalized !== params.claim.verificationCode.toUpperCase()) {
    throw new Error('Verification code does not match. Please double-check the 6-character code.');
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'claims', params.claim.id), {
      status: 'handed_off',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'items', params.claim.itemId), {
      status: 'returned',
      activeClaimId: '',
      updatedAt: serverTimestamp(),
    });
    if (params.claim.pairedLostItemId && params.isAdmin) {
      batch.update(doc(db, 'items', params.claim.pairedLostItemId), {
        status: 'returned',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `claims/${params.claim.id}`);
  }

  await logNotification({
    recipientId: params.claim.claimantId,
    recipientEmail:
      params.claim.claimantId === params.user.uid ? params.user.email || undefined : undefined,
    type: 'status_update',
    subject: `Item returned: "${params.claim.itemTitle}"`,
    message: `Handoff confirmed with code ${params.claim.verificationCode}. "${params.claim.itemTitle}" is now marked as Returned.`,
    relatedItemId: params.claim.itemId,
    createdBy: params.user.uid,
  });
}

export async function cancelPickupClaim(claim: ClaimRequest, user: User): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'claims', claim.id), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'items', claim.itemId), {
      status: 'open',
      activeClaimId: '',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `claims/${claim.id}`);
  }

  await logNotification({
    recipientId: claim.claimantId,
    recipientEmail: claim.claimantId === user.uid ? user.email || undefined : undefined,
    type: 'status_update',
    subject: `Claim cancelled for "${claim.itemTitle}"`,
    message: `Your scheduled pickup for "${claim.itemTitle}" has been cancelled and the item is open again.`,
    relatedItemId: claim.itemId,
    createdBy: user.uid,
  });
}

export async function markItemReturnedByAdmin(item: CampusItem, user: User): Promise<void> {
  try {
    await updateDoc(doc(db, 'items', item.id), {
      status: 'returned',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `items/${item.id}`);
  }

  await logNotification({
    recipientId: item.reporterId,
    type: 'status_update',
    subject: `Status updated to Returned: "${item.title}"`,
    message: `An administrator marked "${item.title}" as Returned.`,
    relatedItemId: item.id,
    createdBy: user.uid,
  });
}

export async function publishCampusAnnouncement(params: {
  title: string;
  body: string;
  priority: 'normal' | 'urgent';
  user: User;
  profile: UserProfile | null;
}): Promise<CampusAnnouncement> {
  const id = makeSafeId('ann');
  const authorName = clamp(
    params.profile?.displayName || params.user.displayName || 'Campus Admin',
    VALIDATION_LIMITS.displayNameMax
  );
  const annDoc = {
    id,
    title: clamp(params.title, VALIDATION_LIMITS.announcementTitleMax),
    body: clamp(params.body, VALIDATION_LIMITS.announcementBodyMax),
    priority: params.priority,
    authorId: params.user.uid,
    authorName,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'announcements', id), annDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `announcements/${id}`);
  }

  // Gather opted-in subscriber emails for outbound email broadcast
  let subscriberEmails: string[] = [];
  try {
    const usersSnap = await getDocs(
      query(collection(db, 'users'), where('notifyAnnouncements', '==', true), limit(50))
    );
    subscriberEmails = usersSnap.docs
      .map((d) => (d.data() as UserProfile).email)
      .filter((e): e is string => Boolean(e));
  } catch {
    subscriberEmails = params.user.email ? [params.user.email] : [];
  }

  const delivery =
    subscriberEmails.length > 0
      ? await dispatchEmailNotification({
          to: subscriberEmails,
          subject: `[CampusFind ${params.priority === 'urgent' ? 'URGENT' : 'Announcement'}] ${annDoc.title}`,
          text: `${annDoc.body}\n\n— ${authorName}`,
        })
      : { emailSent: false, deliveryChannel: 'inapp_logged' as const };

  const notifId = makeSafeId('notif');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientId: 'campus_all',
      type: 'announcement',
      subject: annDoc.title,
      message: annDoc.body,
      deliveryChannel: delivery.deliveryChannel,
      emailSent: delivery.emailSent,
      read: false,
      createdBy: params.user.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${notifId}`);
  }

  return annDoc;
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function seedSampleCatalog(user: User, profile: UserProfile | null): Promise<boolean> {
  const sentinelRef = doc(db, 'meta', 'seed');
  try {
    const existingSeed = await getDoc(sentinelRef);
    if (existingSeed.exists()) {
      return false;
    }

    const reporterName = clamp(
      profile?.displayName || user.displayName || 'Campus Office',
      VALIDATION_LIMITS.displayNameMax
    );

    const sampleItems: Array<Omit<CampusItem, 'createdAt' | 'updatedAt'>> = [
      {
        id: 'sample_backpack_01',
        type: 'found',
        title: 'Navy Canvas Backpack with Geography Pin',
        category: 'Bags & Books',
        color: 'Navy Blue',
        brand: 'Northwood Classic',
        location: 'Main Library — 1st Floor',
        dateOccurred: '2026-12-08',
        description:
          'Found on the oak reading bench near the east library windows. Contains a spiral notebook in the side sleeve and a small globe enamel pin on the front pocket.',
        identifyingDetails: 'Has a small green-and-blue globe pin above the front zippered pocket.',
        photoUrl: '/src/assets/images/item_backpack_navy_1796879568059.jpg',
        status: 'open',
        visibility: 'campus',
        reporterId: user.uid,
        reporterName,
        matchedItemIds: [],
      },
      {
        id: 'sample_bottle_02',
        type: 'found',
        title: 'Slate Blue Insulated Steel Water Bottle',
        category: 'Bottles & Gear',
        color: 'Slate Blue',
        brand: 'Hydro',
        location: 'North Hallway Lockers',
        dateOccurred: '2026-12-09',
        description:
          '32oz matte slate insulated water bottle left on a hallway study desk beside class notes.',
        identifyingDetails: 'Brushed steel collar below matte slate loop cap.',
        photoUrl: '/src/assets/images/item_water_bottle_1796879567648.jpg',
        status: 'open',
        visibility: 'campus',
        reporterId: user.uid,
        reporterName,
        matchedItemIds: [],
      },
      {
        id: 'sample_headphones_03',
        type: 'lost',
        title: 'Silver Wireless Over-Ear Headphones',
        category: 'Electronics',
        color: 'Silver',
        brand: 'Sony',
        location: 'Main Library — Study Mezzanine',
        dateOccurred: '2026-12-08',
        description:
          'Left my silver Sony wireless over-ear headphones on a white study table next to a black notebook before 4th period.',
        identifyingDetails: 'Light gray padded headband with USB-C port on left earcup.',
        photoUrl: '/src/assets/images/item_headphones_silver_1796879568211.jpg',
        status: 'open',
        visibility: 'campus',
        reporterId: user.uid,
        reporterName,
        matchedItemIds: [],
      },
      {
        id: 'sample_calc_04',
        type: 'found',
        title: 'Black TI-84 Plus CE Graphing Calculator',
        category: 'Electronics',
        color: 'Black',
        brand: 'Texas Instruments',
        location: 'Science Hall — Lab Wing',
        dateOccurred: '2026-12-07',
        description:
          'Found on the birch desk in Room 204 after Algebra 2 review session.',
        identifyingDetails: 'Screen shows quadratic parabola y=x^2-2x+1 in memory.',
        photoUrl: '/src/assets/images/item_calculator_graphing_1796879567740.jpg',
        status: 'open',
        visibility: 'campus',
        reporterId: user.uid,
        reporterName,
        matchedItemIds: [],
      },
      {
        id: 'sample_hoodie_05',
        type: 'found',
        title: 'Heather Gray Athletics Crewneck Sweatshirt',
        category: 'Apparel',
        color: 'Heather Gray',
        brand: 'Varsity Fleece',
        location: 'Athletic Center & Gym',
        dateOccurred: '2026-12-06',
        description:
          'Neatly folded gray collegiate sweatshirt left on the wooden bleacher bench by the west gym doors.',
        identifyingDetails: 'Navy athletics lettering across chest, size Medium.',
        photoUrl: '/src/assets/images/item_hoodie_crimson_1796879569345.jpg',
        status: 'open',
        visibility: 'campus',
        reporterId: user.uid,
        reporterName,
        matchedItemIds: [],
      },
    ];

    const batch = writeBatch(db);
    for (const item of sampleItems) {
      batch.set(doc(db, 'items', item.id), {
        ...item,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(sentinelRef, {
      seeded: true,
      seededBy: user.uid,
      seededAt: serverTimestamp(),
    });
    await batch.commit();

    // Mark sample_calc_04 as returned in a compliant follow-up update so analytics show returned items
    await updateDoc(doc(db, 'items', 'sample_calc_04'), {
      status: 'returned',
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'meta/seed');
  }
}
