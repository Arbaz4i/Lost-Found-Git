import type { User } from 'firebase/auth';
import { describe, expect, it } from 'vitest';
import {
  buildAssistantContextSnapshot,
  getContextQuickPrompts,
} from '../src/services/assistantService';
import type { CampusItem, DeviceBeacon } from '../src/types';

const sampleItems: CampusItem[] = [
  {
    id: 'item_1',
    type: 'found',
    title: 'Silver Headphones',
    category: 'Electronics',
    color: 'Silver',
    brand: 'Sony',
    location: 'Main Library',
    dateOccurred: '2026-12-09',
    description: 'Found near study tables',
    status: 'open',
    visibility: 'campus',
    reporterId: 'u_other',
    reporterName: 'Alex',
    matchedItemIds: [],
  },
];

const lostBeacon: DeviceBeacon = {
  id: 'beacon_1',
  ownerId: 'u_student',
  ownerName: 'Jordan',
  deviceName: 'School MacBook Air',
  category: 'Electronics',
  status: 'lost',
  lat: 37.422,
  lng: -122.084,
  accuracyMeters: 12,
  sharingEnabled: true,
  ringNonce: 0,
  locationLabel: 'Science Hall',
};

describe('Smart Recovery Assistant Context Builder', () => {
  it('excludes sensitive contact emails from the snapshot sent to AI models', () => {
    const fakeUser = {
      uid: 'u_student',
      email: 'private.student@oakridge.edu',
      displayName: 'Jordan Lee',
      emailVerified: true,
    } as unknown as User;

    const snapshot = buildAssistantContextSnapshot({
      user: fakeUser,
      isVerified: true,
      isAdmin: false,
      profile: null,
      activeView: 'locator',
      locale: 'en',
      darkMode: false,
      searchQuery: '',
      typeFilter: 'all',
      categoryFilter: 'all',
      items: sampleItems,
      matches: [],
      claims: [],
      beacons: [lostBeacon],
      announcements: [],
    });

    expect(JSON.stringify(snapshot)).not.toContain('private.student@oakridge.edu');
    expect(snapshot.beacons).toHaveLength(1);
    expect(snapshot.beacons[0].deviceName).toBe('School MacBook Air');
    expect(snapshot.user.role).toBe('student');
  });

  it('adapts suggested quick prompts dynamically to guest, unverified, and lost-beacon states', () => {
    const guestCtx = buildAssistantContextSnapshot({
      user: null,
      isVerified: false,
      isAdmin: false,
      profile: null,
      activeView: 'browse',
      locale: 'en',
      darkMode: false,
      searchQuery: '',
      typeFilter: 'all',
      categoryFilter: 'all',
      items: sampleItems,
      matches: [],
      claims: [],
      beacons: [],
      announcements: [],
    });
    expect(getContextQuickPrompts(guestCtx)[0]).toMatch(/backpack|catalog/i);

    const verifiedWithLostDevice = buildAssistantContextSnapshot({
      user: { uid: 'u_student', emailVerified: true } as unknown as User,
      isVerified: true,
      isAdmin: false,
      profile: null,
      activeView: 'locator',
      locale: 'en',
      darkMode: true,
      searchQuery: '',
      typeFilter: 'all',
      categoryFilter: 'all',
      items: sampleItems,
      matches: [],
      claims: [],
      beacons: [lostBeacon],
      announcements: [],
    });
    const prompts = getContextQuickPrompts(verifiedWithLostDevice);
    expect(prompts.some((p) => p.includes('School MacBook Air'))).toBe(true);
  });
});
