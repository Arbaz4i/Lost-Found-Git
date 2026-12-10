import { User } from 'firebase/auth';
import { auth } from '../firebase';
import {
  AppView,
  AssistantContextSnapshot,
  AssistantMessage,
  AssistantResponse,
  CampusAnnouncement,
  CampusItem,
  ClaimRequest,
  DeviceBeacon,
  ItemCategory,
  ItemMatch,
  UserProfile,
} from '../types';
import { fetchWithTimeout } from '../utils/network';

export function buildAssistantContextSnapshot(params: {
  user: User | null;
  isVerified: boolean;
  isAdmin: boolean;
  profile: UserProfile | null;
  activeView: AppView;
  locale: string;
  darkMode: boolean;
  searchQuery: string;
  typeFilter: 'all' | 'lost' | 'found' | 'returned';
  categoryFilter: 'all' | ItemCategory;
  items: CampusItem[];
  matches: ItemMatch[];
  claims: ClaimRequest[];
  beacons?: DeviceBeacon[];
  announcements: CampusAnnouncement[];
}): AssistantContextSnapshot {
  const uid = params.user?.uid;
  const openLost = params.items.filter((i) => i.type === 'lost' && i.status !== 'returned').length;
  const openFound = params.items.filter((i) => i.type === 'found' && i.status !== 'returned').length;
  const returned = params.items.filter((i) => i.status === 'returned').length;
  const myItemsCount = uid ? params.items.filter((i) => i.reporterId === uid).length : 0;

  return {
    user: {
      signedIn: Boolean(params.user),
      emailVerified: params.isVerified,
      role: !params.user ? 'guest' : params.isAdmin ? 'admin' : 'student',
      displayName: params.profile?.displayName || params.user?.displayName || 'Guest',
    },
    ui: {
      activeView: params.activeView,
      locale: params.locale,
      darkMode: params.darkMode,
      currentSearch: params.searchQuery,
      currentTypeFilter: params.typeFilter,
      currentCategoryFilter: params.categoryFilter,
    },
    catalogSummary: {
      totalItems: params.items.length,
      openLost,
      openFound,
      returned,
      myItemsCount,
    },
    catalogItems: params.items.slice(0, 40).map((item) => ({
      id: item.id,
      type: item.type,
      title: item.title,
      category: item.category,
      color: item.color,
      ...(item.brand ? { brand: item.brand } : {}),
      location: item.location,
      dateOccurred: item.dateOccurred,
      status: item.status,
      isMine: Boolean(uid && item.reporterId === uid),
    })),
    suggestedMatches: params.matches
      .filter((m) => m.status !== 'dismissed')
      .slice(0, 15)
      .map((m) => ({
        id: m.id,
        lostItemId: m.lostItemId,
        foundItemId: m.foundItemId,
        lostTitle: m.lostTitle,
        foundTitle: m.foundTitle,
        score: m.score,
        status: m.status,
      })),
    pendingClaims: params.claims
      .filter((c) => c.status === 'pending_pickup')
      .slice(0, 15)
      .map((c) => ({
        id: c.id,
        itemId: c.itemId,
        itemTitle: c.itemTitle,
        pickupLocation: c.pickupLocation,
        pickupDate: c.pickupDate,
        pickupSlot: c.pickupSlot,
        userRoleInClaim:
          uid && c.claimantId === uid
            ? 'claimant'
            : uid && c.finderId === uid
              ? 'finder'
              : 'admin',
      })),
    beacons: (params.beacons || []).slice(0, 15).map((b) => ({
      id: b.id,
      deviceName: b.deviceName,
      category: b.category,
      status: b.status,
      sharingEnabled: b.sharingEnabled,
      ...(b.locationLabel ? { locationLabel: b.locationLabel } : {}),
      accuracyMeters: b.accuracyMeters,
    })),
    latestAnnouncements: params.announcements.slice(0, 3).map((a) => ({
      title: a.title,
      body: a.body,
      priority: a.priority,
    })),
  };
}

export function getContextQuickPrompts(ctx: AssistantContextSnapshot): string[] {
  const prompts: string[] = [];

  if (!ctx.user.signedIn) {
    prompts.push('Find a blue backpack or water bottle in the catalog');
    prompts.push('How do I report a lost item and schedule pickup?');
  } else if (!ctx.user.emailVerified) {
    prompts.push('Why are posting and claims locked on my account?');
    prompts.push('Search found electronics while I verify my email');
  } else {
    const lostBeacon = ctx.beacons.find((b) => b.status === 'lost');
    if (lostBeacon) {
      prompts.push(`Help me track or report my lost ${lostBeacon.deviceName}`);
    }
    if (ctx.pendingClaims.length > 0) {
      prompts.push('What do I need for my pending pickup?');
    }
    if (ctx.suggestedMatches.length > 0) {
      prompts.push('Review my strongest suggested item matches');
    }
    if (ctx.user.role === 'admin') {
      prompts.push('Summarize today’s recovery priorities and pending claims');
    }
    if (prompts.length < 3 && ctx.beacons.length > 0 && !lostBeacon) {
      prompts.push('How can I ring or share GPS for my registered devices?');
    }
  }

  if (prompts.length < 3) {
    prompts.push('I lost my silver headphones in the Main Library yesterday');
  }
  if (prompts.length < 3) {
    prompts.push('Draft a found item report for a black graphing calculator');
  }

  return prompts.slice(0, 3);
}

export async function askRecoveryAssistant(params: {
  message: string;
  history: AssistantMessage[];
  context: AssistantContextSnapshot;
}): Promise<AssistantResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetchWithTimeout('/api/assistant', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message: params.message,
      history: params.history.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      })),
      context: params.context,
    }),
    timeoutMs: 25000,
  });

  const data = (await res.json()) as Partial<AssistantResponse> & { error?: string };
  if (!res.ok || typeof data.reply !== 'string') {
    throw new Error(data.error || 'Smart assistant could not process your request.');
  }

  return {
    reply: data.reply,
    reasoningSummary:
      typeof data.reasoningSummary === 'string'
        ? data.reasoningSummary
        : 'Recommendation tailored to your current campus context.',
    recommendedActions: Array.isArray(data.recommendedActions) ? data.recommendedActions : [],
    draftPost: data.draftPost ?? null,
  };
}
