export type ItemType = 'lost' | 'found';
export type ItemStatus = 'open' | 'matched' | 'claim_pending' | 'returned';
export type ItemCategory =
  | 'Electronics'
  | 'Apparel'
  | 'Bags & Books'
  | 'Keys & IDs'
  | 'Bottles & Gear'
  | 'Other';

export const ITEM_CATEGORIES: ItemCategory[] = [
  'Electronics',
  'Apparel',
  'Bags & Books',
  'Keys & IDs',
  'Bottles & Gear',
  'Other',
];

export const CAMPUS_LOCATIONS = [
  'Main Library — 1st Floor',
  'Main Library — Study Mezzanine',
  'Science Hall — Lab Wing',
  'Student Union & Cafeteria',
  'Athletic Center & Gym',
  'North Hallway Lockers',
  'Auditorium & Arts Wing',
  'Main Front Office',
  'Campus Courtyard',
];

export const PICKUP_SLOTS = [
  'Morning Homeroom (7:45 AM – 8:15 AM)',
  'Mid-Morning Break (10:15 AM – 10:35 AM)',
  'Lunch Period A (11:45 AM – 12:25 PM)',
  'Lunch Period B (12:30 PM – 1:10 PM)',
  'After School (3:15 PM – 4:00 PM)',
];

// Validation constants synchronized verbatim with firebase-blueprint.json and firestore.rules
export const VALIDATION_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  idMaxLength: 128,
  displayNameMax: 80,
  emailMax: 160,
  gradeOrDeptMax: 60,
  titleMin: 3,
  titleMax: 120,
  colorMin: 1,
  colorMax: 40,
  brandMax: 60,
  locationMin: 2,
  locationMax: 100,
  dateMax: 30,
  descriptionMin: 5,
  descriptionMax: 1000,
  identifyingDetailsMax: 400,
  photoUrlMax: 500,
  matchedItemIdsMax: 10,
  ownershipNoteMin: 5,
  ownershipNoteMax: 500,
  announcementTitleMin: 3,
  announcementTitleMax: 120,
  announcementBodyMin: 5,
  announcementBodyMax: 1000,
  deviceNameMin: 2,
  deviceNameMax: 80,
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: 'student' | 'admin';
  gradeOrDept?: string;
  notifyNewItems: boolean;
  notifyMatches: boolean;
  notifyAnnouncements: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CampusItem {
  id: string;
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
  status: ItemStatus;
  visibility: 'campus';
  reporterId: string;
  reporterName: string;
  activeClaimId?: string;
  matchedItemIds: string[];
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DeviceBeaconStatus = 'active' | 'lost' | 'found';

export interface DeviceBeacon {
  id: string;
  ownerId: string;
  ownerName: string;
  deviceName: string;
  category: ItemCategory;
  status: DeviceBeaconStatus;
  lat: number;
  lng: number;
  accuracyMeters: number;
  sharingEnabled: boolean;
  ringNonce: number;
  locationLabel?: string;
  linkedItemId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ItemMatch {
  id: string;
  lostItemId: string;
  foundItemId: string;
  lostOwnerId: string;
  foundOwnerId: string;
  lostTitle: string;
  foundTitle: string;
  score: number;
  reasons: string[];
  status: 'suggested' | 'confirmed' | 'dismissed';
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClaimRequest {
  id: string;
  itemId: string;
  pairedLostItemId?: string;
  itemTitle: string;
  claimantId: string;
  claimantName: string;
  finderId: string;
  pickupLocation: string;
  pickupDate: string;
  pickupSlot: string;
  ownershipNote: string;
  verificationCode: string;
  status: 'pending_pickup' | 'handed_off' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationLog {
  id: string;
  recipientId: string;
  recipientEmail?: string;
  type: 'new_item' | 'match_found' | 'claim_created' | 'status_update' | 'announcement';
  subject: string;
  message: string;
  relatedItemId?: string;
  deliveryChannel: 'email_and_inapp' | 'inapp_logged';
  emailSent: boolean;
  read: boolean;
  createdBy: string;
  createdAt?: unknown;
}

export interface CampusAnnouncement {
  id: string;
  title: string;
  body: string;
  priority: 'normal' | 'urgent';
  authorId: string;
  authorName: string;
  createdAt?: unknown;
}

export type AppView = 'browse' | 'locator' | 'my-items' | 'claims' | 'alerts' | 'admin';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'loxesanimation@gmail.com';

export interface AssistantDraftReport {
  type: ItemType;
  title?: string;
  category?: ItemCategory;
  color?: string;
  brand?: string;
  location?: string;
  description?: string;
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
}

export type AssistantActionType =
  | 'filter_catalog'
  | 'inspect_item'
  | 'open_report'
  | 'navigate'
  | 'open_auth'
  | 'toggle_theme';

export interface AssistantAction {
  type: AssistantActionType;
  label: string;
  searchQuery?: string;
  typeFilter?: 'all' | 'lost' | 'found' | 'returned';
  categoryFilter?: 'all' | ItemCategory;
  itemId?: string;
  reportType?: ItemType;
  view?: AppView;
}

export interface AssistantContextSnapshot {
  user: {
    signedIn: boolean;
    emailVerified: boolean;
    role: 'guest' | 'student' | 'admin';
    displayName: string;
  };
  ui: {
    activeView: AppView;
    locale: string;
    darkMode: boolean;
    currentSearch: string;
    currentTypeFilter: 'all' | 'lost' | 'found' | 'returned';
    currentCategoryFilter: 'all' | ItemCategory;
  };
  catalogSummary: {
    totalItems: number;
    openLost: number;
    openFound: number;
    returned: number;
    myItemsCount: number;
  };
  catalogItems: Array<{
    id: string;
    type: ItemType;
    title: string;
    category: ItemCategory;
    color: string;
    brand?: string;
    location: string;
    dateOccurred: string;
    status: ItemStatus;
    isMine: boolean;
  }>;
  suggestedMatches: Array<{
    id: string;
    lostItemId: string;
    foundItemId: string;
    lostTitle: string;
    foundTitle: string;
    score: number;
    status: 'suggested' | 'confirmed' | 'dismissed';
  }>;
  pendingClaims: Array<{
    id: string;
    itemId: string;
    itemTitle: string;
    pickupLocation: string;
    pickupDate: string;
    pickupSlot: string;
    userRoleInClaim: 'claimant' | 'finder' | 'admin';
  }>;
  beacons: Array<{
    id: string;
    deviceName: string;
    category: ItemCategory;
    status: DeviceBeaconStatus;
    sharingEnabled: boolean;
    locationLabel?: string;
    accuracyMeters: number;
  }>;
  latestAnnouncements: Array<{
    title: string;
    body: string;
    priority: 'normal' | 'urgent';
  }>;
}

export interface AssistantResponse {
  reply: string;
  reasoningSummary: string;
  recommendedActions: AssistantAction[];
  draftPost?: AssistantDraftReport | null;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoningSummary?: string;
  actions?: AssistantAction[];
  draftPost?: AssistantDraftReport | null;
  createdAt: number;
}

