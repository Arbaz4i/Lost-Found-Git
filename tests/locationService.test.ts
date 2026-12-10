import { describe, expect, it } from 'vitest';
import {
  calculateBearingCardinal,
  calculateDistanceMeters,
  clampCoord,
  estimateWalkMinutes,
  formatDistance,
} from '../src/services/locationService';

describe('Find My Device Geospatial Utilities', () => {
  it('clamps out-of-range latitude, longitude, and accuracy safely', () => {
    expect(clampCoord(145.1234567, -210.9876543, -40)).toEqual({
      lat: 90,
      lng: -180,
      accuracyMeters: 0,
    });
    expect(clampCoord(-120, 42.5, 999999)).toEqual({
      lat: -90,
      lng: 42.5,
      accuracyMeters: 50000,
    });
    expect(clampCoord(37.4220656, -122.0840897, 14.6)).toEqual({
      lat: 37.422066,
      lng: -122.08409,
      accuracyMeters: 15,
    });
  });

  it('computes zero distance for identical points and realistic campus distance (~111m per 0.001 lat deg)', () => {
    const p1 = { lat: 37.422, lng: -122.084 };
    expect(calculateDistanceMeters(p1, p1)).toBeCloseTo(0, 5);

    const pNorth = { lat: 37.423, lng: -122.084 };
    const dist = calculateDistanceMeters(p1, pNorth);
    expect(dist).toBeGreaterThan(108);
    expect(dist).toBeLessThan(114);
  });

  it('determines cardinal direction bearings accurately', () => {
    const origin = { lat: 37.422, lng: -122.084 };
    expect(calculateBearingCardinal(origin, { lat: 37.423, lng: -122.084 })).toBe('N');
    expect(calculateBearingCardinal(origin, { lat: 37.421, lng: -122.084 })).toBe('S');
    expect(calculateBearingCardinal(origin, { lat: 37.422, lng: -122.083 })).toBe('E');
    expect(calculateBearingCardinal(origin, { lat: 37.422, lng: -122.085 })).toBe('W');
    expect(calculateBearingCardinal(origin, { lat: 37.423, lng: -122.083 })).toBe('NE');
  });

  it('formats distances and walking time estimates cleanly for UI display', () => {
    expect(formatDistance(-5)).toBe('—');
    expect(formatDistance(Number.NaN)).toBe('—');
    expect(formatDistance(42.4)).toBe('42 m');
    expect(formatDistance(1450)).toBe('1.45 km');

    expect(estimateWalkMinutes(0)).toBe(0);
    expect(estimateWalkMinutes(35)).toBe(1);
    expect(estimateWalkMinutes(240)).toBe(3);
  });
});
