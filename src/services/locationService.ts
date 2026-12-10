import { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DeviceBeacon,
  DeviceBeaconStatus,
  ItemCategory,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

function makeBeaconId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `beacon_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function clampCoord(lat: number, lng: number, accuracyMeters: number) {
  return {
    lat: Math.min(90, Math.max(-90, Number(lat.toFixed(6)))),
    lng: Math.min(180, Math.max(-180, Number(lng.toFixed(6)))),
    accuracyMeters: Math.min(50000, Math.max(0, Math.round(accuracyMeters))),
  };
}

export function calculateDistanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function calculateBearingCardinal(from: LatLngPoint, to: LatLngPoint): string {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const dLng = toRad(to.lng - from.lng);
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (toDeg(Math.atan2(y, x)) + 360) % 360;
  const cardinals = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return cardinals[Math.round(deg / 45) % 8];
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function estimateWalkMinutes(meters: number): number {
  if (!Number.isFinite(meters) || meters <= 0) return 0;
  return Math.max(1, Math.round(meters / 80));
}

export function playFindMyDeviceChime(): boolean {
  if (typeof window === 'undefined') return false;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;
  try {
    const ctx = new AudioCtx();
    const notes = [880, 1174.66, 1318.51, 1760];
    const start = ctx.currentTime + 0.02;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start + idx * 0.16);
      gain.gain.setValueAtTime(0.001, start + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.22, start + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + idx * 0.16 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + idx * 0.16);
      osc.stop(start + idx * 0.16 + 0.3);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1500);
    return true;
  } catch {
    return false;
  }
}

export async function registerDeviceBeacon(params: {
  deviceName: string;
  category: ItemCategory;
  lat: number;
  lng: number;
  accuracyMeters: number;
  sharingEnabled: boolean;
  locationLabel?: string;
  linkedItemId?: string;
  user: User;
  profile: UserProfile | null;
}): Promise<DeviceBeacon> {
  const id = makeBeaconId();
  const ownerName = clampStr(
    params.profile?.displayName ||
      params.user.displayName ||
      params.user.email?.split('@')[0] ||
      'Student',
    VALIDATION_LIMITS.displayNameMax
  );
  const coords = clampCoord(params.lat, params.lng, params.accuracyMeters);

  const payload = {
    id,
    ownerId: params.user.uid,
    ownerName,
    deviceName: clampStr(params.deviceName, VALIDATION_LIMITS.deviceNameMax),
    category: params.category,
    status: 'active' as const,
    lat: coords.lat,
    lng: coords.lng,
    accuracyMeters: coords.accuracyMeters,
    sharingEnabled: params.sharingEnabled,
    ringNonce: 0,
    ...(params.locationLabel?.trim()
      ? { locationLabel: clampStr(params.locationLabel, VALIDATION_LIMITS.locationMax) }
      : {}),
    ...(params.linkedItemId?.trim()
      ? { linkedItemId: clampStr(params.linkedItemId, VALIDATION_LIMITS.idMaxLength) }
      : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'beacons', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `beacons/${id}`);
  }
}

export async function updateBeaconLocation(params: {
  beaconId: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
  locationLabel?: string;
}): Promise<void> {
  const coords = clampCoord(params.lat, params.lng, params.accuracyMeters);
  try {
    await updateDoc(doc(db, 'beacons', params.beaconId), {
      lat: coords.lat,
      lng: coords.lng,
      accuracyMeters: coords.accuracyMeters,
      ...(params.locationLabel?.trim()
        ? { locationLabel: clampStr(params.locationLabel, VALIDATION_LIMITS.locationMax) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `beacons/${params.beaconId}`);
  }
}

export async function toggleBeaconSharing(
  beaconId: string,
  sharingEnabled: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'beacons', beaconId), {
      sharingEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `beacons/${beaconId}`);
  }
}

export async function updateBeaconStatus(
  beaconId: string,
  status: DeviceBeaconStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'beacons', beaconId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `beacons/${beaconId}`);
  }
}

export async function triggerBeaconRing(
  beaconId: string,
  currentNonce: number
): Promise<void> {
  const nextNonce = Math.min(9999999999999, Math.max(1, currentNonce + 1));
  try {
    await updateDoc(doc(db, 'beacons', beaconId), {
      ringNonce: nextNonce,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `beacons/${beaconId}`);
  }
}

export async function deleteBeacon(beaconId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'beacons', beaconId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `beacons/${beaconId}`);
  }
}
