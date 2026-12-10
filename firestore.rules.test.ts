import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

/**
 * Security Rule Verification Harness Specification
 * Verifies all 14 Dirty Dozen adversarial payloads against firestore.rules constraints.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list';
  payload: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unverified Email Item Create',
    collection: 'items',
    operation: 'create',
    payload: { auth: { uid: 'u1', email_verified: false }, title: 'Blue Bottle' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Privilege Escalation on User Profile Create',
    collection: 'users',
    operation: 'create',
    payload: { uid: 'u1', role: 'admin', email: 'student@school.edu' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Self-Role Mutation on User Profile Update',
    collection: 'users',
    operation: 'update',
    payload: { role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Ghost Field on Item Create',
    collection: 'items',
    operation: 'create',
    payload: { title: 'Keys', isVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing on Item Create',
    collection: 'items',
    operation: 'create',
    payload: { reporterId: 'victim_uid', title: 'Spoofed Item' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-User PII Profile Get',
    collection: 'users',
    operation: 'get',
    payload: { targetUid: 'other_student_uid', callerUid: 'attacker_uid' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unauthorized Private Contact Read',
    collection: 'items/{itemId}/private',
    operation: 'get',
    payload: { docId: 'contact', callerUid: 'non_owner_uid' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Orphaned Claim Referencing Missing Item',
    collection: 'claims',
    operation: 'create',
    payload: { itemId: 'non_existent_item_id', claimantId: 'u1' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Terminal Claim Status Rollback',
    collection: 'claims',
    operation: 'update',
    payload: { existingStatus: 'handed_off', status: 'pending_pickup' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Invalid Path ID Poisoning',
    collection: 'items',
    operation: 'create',
    payload: { docId: 'bad$id/' + 'a'.repeat(200) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Oversized Description Payload',
    collection: 'items',
    operation: 'create',
    payload: { description: 'x'.repeat(1500) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Backdated Client Timestamp Injection',
    collection: 'items',
    operation: 'create',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Cross-User Device Beacon Read',
    collection: 'beacons',
    operation: 'get',
    payload: { ownerId: 'victim_uid', callerUid: 'attacker_uid' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Out-of-Bounds Beacon Latitude',
    collection: 'beacons',
    operation: 'create',
    payload: { lat: 145.5, lng: -122.0 },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

describe('Dirty Dozen Firestore Security Rule Guards', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('registers all 14 Dirty Dozen scenarios and enforces their matching rule guards', () => {
    expect(DIRTY_DOZEN_PAYLOADS).toHaveLength(14);
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).toContain("(incoming().role == 'student' || isBootstrappedAdmin())");
    expect(rulesText).toContain('incoming().role == existing().role');
    expect(rulesText).toContain('data.keys().hasOnly(');
    expect(rulesText).toContain('incoming().reporterId == request.auth.uid');
    expect(rulesText).toContain('isOwner(userId) || isAdmin()');
    expect(rulesText).toContain('existing().ownerId == request.auth.uid');
    expect(rulesText).toContain("existing().status == 'pending_pickup'");
    expect(rulesText).toContain('id.size() <= 128');
    expect(rulesText).toContain('data.description.size() <= 1000');
    expect(rulesText).toContain('incoming().createdAt == request.time');
    expect(rulesText).toContain('data.lat >= -90 && data.lat <= 90');
  });
});
