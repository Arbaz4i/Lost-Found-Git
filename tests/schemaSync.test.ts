import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { ITEM_CATEGORIES, VALIDATION_LIMITS } from '../src/types';
import { DIRTY_DOZEN_PAYLOADS } from '../firestore.rules.test';

const ROOT = process.cwd();
const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8')
) as {
  entities: Record<
    string,
    {
      properties: Record<string, { minLength?: number; maxLength?: number; enum?: string[] }>;
      required: string[];
    }
  >;
  firestore: Record<string, unknown>;
};

describe('Schema & Security Rules Synchronization', () => {
  it('enforces a global default-deny match block at the top of firestore.rules', () => {
    expect(rulesText).toMatch(/match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  });

  it('registers every collection path referenced in firebase-blueprint.json inside firestore.rules', () => {
    expect(rulesText).toContain('match /users/{userId}');
    expect(rulesText).toContain('match /admins/{userId}');
    expect(rulesText).toContain('match /items/{itemId}');
    expect(rulesText).toContain('match /private/{docId}');
    expect(rulesText).toContain('match /beacons/{beaconId}');
    expect(rulesText).toContain('match /matches/{matchId}');
    expect(rulesText).toContain('match /claims/{claimId}');
    expect(rulesText).toContain('match /notifications/{notificationId}');
    expect(rulesText).toContain('match /announcements/{announcementId}');
    expect(rulesText).toContain('match /meta/{docId}');
    expect(Object.keys(blueprint.firestore).length).toBeGreaterThanOrEqual(10);
  });

  it('keeps VALIDATION_LIMITS synchronized verbatim with firebase-blueprint.json', () => {
    const itemProps = blueprint.entities.CampusItem.properties;
    expect(itemProps.title.minLength).toBe(VALIDATION_LIMITS.titleMin);
    expect(itemProps.title.maxLength).toBe(VALIDATION_LIMITS.titleMax);
    expect(itemProps.color.minLength).toBe(VALIDATION_LIMITS.colorMin);
    expect(itemProps.color.maxLength).toBe(VALIDATION_LIMITS.colorMax);
    expect(itemProps.brand.maxLength).toBe(VALIDATION_LIMITS.brandMax);
    expect(itemProps.location.minLength).toBe(VALIDATION_LIMITS.locationMin);
    expect(itemProps.location.maxLength).toBe(VALIDATION_LIMITS.locationMax);
    expect(itemProps.description.minLength).toBe(VALIDATION_LIMITS.descriptionMin);
    expect(itemProps.description.maxLength).toBe(VALIDATION_LIMITS.descriptionMax);
    expect(itemProps.category.enum).toEqual(ITEM_CATEGORIES);

    const claimProps = blueprint.entities.ClaimRequest.properties;
    expect(claimProps.ownershipNote.minLength).toBe(VALIDATION_LIMITS.ownershipNoteMin);
    expect(claimProps.ownershipNote.maxLength).toBe(VALIDATION_LIMITS.ownershipNoteMax);

    const beaconProps = blueprint.entities.DeviceBeacon.properties;
    expect(beaconProps.deviceName.minLength).toBe(VALIDATION_LIMITS.deviceNameMin);
    expect(beaconProps.deviceName.maxLength).toBe(VALIDATION_LIMITS.deviceNameMax);
    expect(beaconProps.category.enum).toEqual(ITEM_CATEGORIES);

    const annProps = blueprint.entities.CampusAnnouncement.properties;
    expect(annProps.title.minLength).toBe(VALIDATION_LIMITS.announcementTitleMin);
    expect(annProps.title.maxLength).toBe(VALIDATION_LIMITS.announcementTitleMax);
    expect(annProps.body.minLength).toBe(VALIDATION_LIMITS.announcementBodyMin);
    expect(annProps.body.maxLength).toBe(VALIDATION_LIMITS.announcementBodyMax);
  });

  it('enforces geographic coordinate bounds and beacon privacy in firestore.rules', () => {
    expect(rulesText).toContain('data.lat >= -90 && data.lat <= 90');
    expect(rulesText).toContain('data.lng >= -180 && data.lng <= 180');
    expect(rulesText).toContain('data.accuracyMeters >= 0 && data.accuracyMeters <= 50000');
    // Beacons must restrict get/list to ownerId or admin (never public)
    expect(rulesText).toMatch(/match \/beacons\/\{beaconId\}[\s\S]*existing\(\)\.ownerId == request\.auth\.uid/);
    // Items public doc never exposes private contact email
    expect(blueprint.entities.CampusItem.properties).not.toHaveProperty('reporterEmail');
    expect(blueprint.entities.ItemPrivateContact.properties).toHaveProperty('reporterEmail');
  });

  it('covers all Dirty Dozen adversarial payloads cleanly', () => {
    expect(DIRTY_DOZEN_PAYLOADS.length).toBeGreaterThanOrEqual(14);
    for (const testCase of DIRTY_DOZEN_PAYLOADS) {
      expect(testCase.expectedOutcome).toBe('PERMISSION_DENIED');
      expect(testCase.name.length).toBeGreaterThan(3);
    }
  });
});
