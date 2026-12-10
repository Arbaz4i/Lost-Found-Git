import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  BellRing,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  LocateFixed,
  MapPin,
  Navigation,
  Plus,
  Radio,
  ShieldAlert,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  CAMPUS_LOCATIONS,
  CampusItem,
  DeviceBeacon,
  ITEM_CATEGORIES,
  ItemCategory,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';
import {
  calculateBearingCardinal,
  calculateDistanceMeters,
  deleteBeacon,
  estimateWalkMinutes,
  formatDistance,
  LatLngPoint,
  playFindMyDeviceChime,
  registerDeviceBeacon,
  toggleBeaconSharing,
  triggerBeaconRing,
  updateBeaconLocation,
  updateBeaconStatus,
} from '../services/locationService';
import { updateItemCoordinates } from '../services/campusService';
import { useLocalization } from '../i18n/localization';

interface LiveLocatorViewProps {
  user: User | null;
  profile: UserProfile | null;
  isVerified: boolean;
  items: CampusItem[];
  beacons: DeviceBeacon[];
  focusedItemId: string | null;
  quotaExceeded: boolean;
  isOnline: boolean;
  onSelectItem: (item: CampusItem) => void;
  onRequireAuth: () => void;
  onOpenLostReportForBeacon: (beacon: DeviceBeacon) => void;
  onStatusBanner: (message: string) => void;
}

interface LiveCoords extends LatLngPoint {
  accuracyMeters: number;
  heading: number | null;
  speed: number | null;
  updatedAtMs: number;
}

type SelectedPinTarget =
  | { kind: 'beacon'; id: string }
  | { kind: 'item'; id: string }
  | { kind: 'user' }
  | null;

const NEUTRAL_FALLBACK_CENTER: LatLngPoint = { lat: 37.4221, lng: -122.0841 };

function useAdvancedMarkerRef() {
  const [marker, setMarker] = useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const refCallback = useCallback((m: google.maps.marker.AdvancedMarkerElement | null) => {
    setMarker(m);
  }, []);
  return [refCallback, marker] as const;
}

const MapCameraController: React.FC<{
  targetLat: number | null;
  targetLng: number | null;
  targetZoom: number | null;
}> = ({ targetLat, targetLng, targetZoom }) => {
  const map = useMap();

  useEffect(() => {
    if (!map || targetLat === null || targetLng === null) return;
    map.panTo({ lat: targetLat, lng: targetLng });
    if (targetZoom !== null) {
      map.setZoom(targetZoom);
    }
  }, [map, targetLat, targetLng, targetZoom]);

  return null;
};

const MapApiHealthMonitor: React.FC<{ onAuthError: () => void }> = ({ onAuthError }) => {
  const status = useApiLoadingStatus();
  const notifiedRef = useRef(false);

  useEffect(() => {
    if (
      !notifiedRef.current &&
      (status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED)
    ) {
      notifiedRef.current = true;
      onAuthError();
    }
  }, [status, onAuthError]);

  if (status === APILoadingStatus.LOADING || status === APILoadingStatus.NOT_LOADED) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2"
      >
        <Radio className="w-3.5 h-3.5 animate-pulse text-blue-700 dark:text-blue-300" aria-hidden="true" />
        <span>Loading Google Maps interactive view...</span>
      </div>
    );
  }
  return null;
};

const BeaconMarkerItem: React.FC<{
  beacon: DeviceBeacon;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onPlayRing: () => void;
  onMarkLostReport: () => void;
  userCoords: LiveCoords | null;
}> = ({
  beacon,
  isSelected,
  onSelect,
  onClose,
  onPlayRing,
  onMarkLostReport,
  userCoords,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const distMeters = userCoords
    ? calculateDistanceMeters(userCoords, { lat: beacon.lat, lng: beacon.lng })
    : null;
  const bearing = userCoords
    ? calculateBearingCardinal(userCoords, { lat: beacon.lat, lng: beacon.lng })
    : null;

  const pinBg =
    beacon.status === 'lost'
      ? '#dc2626'
      : beacon.status === 'found'
        ? '#059669'
        : '#1d4ed8';
  const pinBorder =
    beacon.status === 'lost'
      ? '#991b1b'
      : beacon.status === 'found'
        ? '#065f46'
        : '#1e3a8a';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: beacon.lat, lng: beacon.lng }}
        title={`${beacon.deviceName} (${beacon.status})`}
        onClick={onSelect}
      >
        <Pin background={pinBg} borderColor={pinBorder} glyphColor="#ffffff" scale={1.15} />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={onClose}>
          <div className="p-1 space-y-2 text-slate-900 text-xs">
            <div>
              <p className="font-bold text-sm">{beacon.deviceName}</p>
              <p className="text-slate-600 capitalize">
                {beacon.category} · Status: {beacon.status}
              </p>
              {beacon.locationLabel && (
                <p className="text-slate-700 mt-0.5">{beacon.locationLabel}</p>
              )}
            </div>
            <p className="font-mono text-[11px] text-slate-700 tabular-nums">
              {beacon.lat.toFixed(5)}, {beacon.lng.toFixed(5)} (±{beacon.accuracyMeters} m)
            </p>
            {distMeters !== null && (
              <p className="text-slate-800 font-medium tabular-nums">
                {formatDistance(distMeters)} {bearing} (~{estimateWalkMinutes(distMeters)} min walk)
              </p>
            )}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={onPlayRing}
                className="min-h-[2.75rem] sm:min-h-[2.25rem] px-2.5 py-1 bg-blue-700 text-white rounded-md font-medium hover:bg-blue-600"
              >
                Ring Device
              </button>
              {beacon.status === 'lost' && (
                <button
                  type="button"
                  onClick={onMarkLostReport}
                  className="min-h-[2.75rem] sm:min-h-[2.25rem] px-2.5 py-1 bg-amber-600 text-white rounded-md font-medium hover:bg-amber-500"
                >
                  Post Lost Report
                </button>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const CampusItemMarker: React.FC<{
  item: CampusItem;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onInspect: () => void;
  userCoords: LiveCoords | null;
}> = ({ item, isSelected, onSelect, onClose, onInspect, userCoords }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  if (typeof item.lat !== 'number' || typeof item.lng !== 'number') return null;

  const distMeters = userCoords
    ? calculateDistanceMeters(userCoords, { lat: item.lat, lng: item.lng })
    : null;

  const pinBg = item.type === 'lost' ? '#d97706' : '#0d9488';
  const pinBorder = item.type === 'lost' ? '#92400e' : '#115e59';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: item.lat, lng: item.lng }}
        title={`${item.type === 'lost' ? 'Lost' : 'Found'}: ${item.title}`}
        onClick={onSelect}
      >
        <Pin background={pinBg} borderColor={pinBorder} glyphColor="#ffffff" scale={1.0} />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={onClose}>
          <div className="p-1 space-y-2 text-slate-900 text-xs">
            <div>
              <span className="font-semibold uppercase tracking-wide text-[10px] text-slate-600">
                {item.type} · {item.category}
              </span>
              <p className="font-bold text-sm">{item.title}</p>
              <p className="text-slate-700">{item.location}</p>
            </div>
            {distMeters !== null && (
              <p className="font-medium text-slate-800 tabular-nums">
                {formatDistance(distMeters)} away (~{estimateWalkMinutes(distMeters)} min walk)
              </p>
            )}
            <button
              type="button"
              onClick={onInspect}
              className="min-h-[2.75rem] sm:min-h-[2.25rem] px-2.5 py-1 bg-slate-900 text-white rounded-md font-medium hover:bg-slate-800"
            >
              Inspect Item Details
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const LiveLocatorView: React.FC<LiveLocatorViewProps> = ({
  user,
  profile,
  isVerified,
  items,
  beacons,
  focusedItemId,
  quotaExceeded,
  isOnline,
  onSelectItem,
  onRequireAuth,
  onOpenLostReportForBeacon,
  onStatusBanner,
}) => {
  const { formatDateTime, formatNumber, locale, translateCategory } = useLocalization();
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [liveCoords, setLiveCoords] = useState<LiveCoords | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [showCampusPins, setShowCampusPins] = useState(true);
  const [pickOnMapMode, setPickOnMapMode] = useState(false);
  const [pickedPoint, setPickedPoint] = useState<LatLngPoint | null>(null);
  const [selectedPin, setSelectedPin] = useState<SelectedPinTarget>(null);
  const [mapLoadError, setMapLoadError] = useState(false);

  const [cameraFocus, setCameraFocus] = useState<{
    lat: number | null;
    lng: number | null;
    zoom: number | null;
  }>({ lat: null, lng: null, zoom: null });

  // New device beacon registration form
  const [showAddForm, setShowAddForm] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [deviceCategory, setDeviceCategory] = useState<ItemCategory>('Electronics');
  const [deviceLabel, setDeviceLabel] = useState(CAMPUS_LOCATIONS[0]);
  const [linkedItemId, setLinkedItemId] = useState('');
  const [savingBeacon, setSavingBeacon] = useState(false);
  const [busyBeaconId, setBusyBeaconId] = useState<string | null>(null);
  const [beaconError, setBeaconError] = useState<string | null>(null);
  const [ringAlertBanner, setRingAlertBanner] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastSyncRef = useRef<{ timeMs: number; coords: LatLngPoint | null }>({
    timeMs: 0,
    coords: null,
  });
  const seenRingNoncesRef = useRef<Record<string, number>>({});
  const beaconsRef = useRef<DeviceBeacon[]>(beacons);
  beaconsRef.current = beacons;

  const [userMarkerRef, userMarker] = useAdvancedMarkerRef();

  const gpsItems = useMemo(
    () =>
      items.filter(
        (it) =>
          it.status !== 'returned' &&
          typeof it.lat === 'number' &&
          typeof it.lng === 'number'
      ),
    [items]
  );

  const myUnpinnedItems = useMemo(
    () =>
      user
        ? items.filter(
            (it) =>
              it.reporterId === user.uid &&
              it.status !== 'returned' &&
              (typeof it.lat !== 'number' || typeof it.lng !== 'number')
          )
        : [],
    [items, user]
  );

  // Focus item when navigated from ItemDetailModal
  useEffect(() => {
    if (!focusedItemId) return;
    const match = items.find((it) => it.id === focusedItemId);
    if (match && typeof match.lat === 'number' && typeof match.lng === 'number') {
      setShowCampusPins(true);
      setCameraFocus({ lat: match.lat, lng: match.lng, zoom: 18 });
      setSelectedPin({ kind: 'item', id: match.id });
    }
  }, [focusedItemId, items]);

  // Remote acoustic ring detection across active sessions (Find My Device sound alert)
  useEffect(() => {
    for (const b of beacons) {
      const prev = seenRingNoncesRef.current[b.id];
      if (prev === undefined) {
        seenRingNoncesRef.current[b.id] = b.ringNonce;
      } else if (b.ringNonce > prev) {
        seenRingNoncesRef.current[b.id] = b.ringNonce;
        playFindMyDeviceChime();
        setRingAlertBanner(`Sound alert triggered for "${b.deviceName}".`);
      }
    }
  }, [beacons]);

  // Start / Stop explicit opt-in Geolocation watchPosition
  const stopLiveTracking = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setTrackingEnabled(false);
  }, []);

  const startLiveTracking = useCallback(() => {
    setGeoError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError('Browser geolocation is unavailable on this device. You can tap the map to drop a pin instead.');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }

    setTrackingEnabled(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const next: LiveCoords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: Math.round(pos.coords.accuracy || 0),
          heading: typeof pos.coords.heading === 'number' ? pos.coords.heading : null,
          speed: typeof pos.coords.speed === 'number' ? pos.coords.speed : null,
          updatedAtMs: Date.now(),
        };
        setLiveCoords(next);
        setGeoError(null);
        setCameraFocus((prev) =>
          prev.lat === null ? { lat: next.lat, lng: next.lng, zoom: 17 } : prev
        );

        // Throttled real-time Firestore sync for owner's active shared beacons (>= 6s or >= 8m moved)
        if (user && isVerified && isOnline) {
          const now = Date.now();
          const lastCoords = lastSyncRef.current.coords;
          const movedMeters = lastCoords
            ? calculateDistanceMeters(lastCoords, { lat: next.lat, lng: next.lng })
            : Infinity;
          if (now - lastSyncRef.current.timeMs >= 6000 && movedMeters >= 8) {
            const activeShared = beaconsRef.current.filter(
              (b) => b.ownerId === user.uid && b.sharingEnabled
            );
            if (activeShared.length > 0) {
              lastSyncRef.current = {
                timeMs: now,
                coords: { lat: next.lat, lng: next.lng },
              };
              for (const b of activeShared) {
                void updateBeaconLocation({
                  beaconId: b.id,
                  lat: next.lat,
                  lng: next.lng,
                  accuracyMeters: next.accuracyMeters,
                }).catch(() => {});
              }
            }
          }
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(
            'Location permission was denied. Enable browser location access or toggle "Pick Pin on Map" to mark coordinates manually.'
          );
          stopLiveTracking();
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoError('GPS signal unavailable right now. Try moving near a window or drop a pin on the map.');
        } else if (err.code === err.TIMEOUT) {
          setGeoError('Location check timed out; retrying automatically...');
        } else {
          setGeoError('Could not read live device coordinates.');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );
  }, [user, isVerified, isOnline, stopLiveTracking]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const initialMapCenter = useMemo<LatLngPoint>(() => {
    if (liveCoords) return { lat: liveCoords.lat, lng: liveCoords.lng };
    if (beacons.length > 0) return { lat: beacons[0].lat, lng: beacons[0].lng };
    if (gpsItems.length > 0 && typeof gpsItems[0].lat === 'number' && typeof gpsItems[0].lng === 'number') {
      return { lat: gpsItems[0].lat, lng: gpsItems[0].lng };
    }
    return NEUTRAL_FALLBACK_CENTER;
  }, [liveCoords, beacons, gpsItems]);

  const handleRegisterBeacon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerified) {
      onRequireAuth();
      return;
    }
    if (!isOnline) {
      setBeaconError('Connect to the internet to register a tracked device beacon.');
      return;
    }
    if (deviceName.trim().length < VALIDATION_LIMITS.deviceNameMin) {
      setBeaconError(`Device name must be at least ${VALIDATION_LIMITS.deviceNameMin} characters.`);
      return;
    }

    const coordsSource = pickedPoint
      ? { lat: pickedPoint.lat, lng: pickedPoint.lng, accuracyMeters: 15 }
      : liveCoords
        ? { lat: liveCoords.lat, lng: liveCoords.lng, accuracyMeters: liveCoords.accuracyMeters }
        : null;

    if (!coordsSource) {
      setBeaconError(
        'Enable "Start Live GPS" or tap "Pick Pin on Map" first so the device has real starting coordinates.'
      );
      return;
    }

    setSavingBeacon(true);
    setBeaconError(null);
    try {
      const created = await registerDeviceBeacon({
        deviceName,
        category: deviceCategory,
        lat: coordsSource.lat,
        lng: coordsSource.lng,
        accuracyMeters: coordsSource.accuracyMeters,
        sharingEnabled: trackingEnabled,
        locationLabel: deviceLabel,
        linkedItemId: linkedItemId || undefined,
        user,
        profile,
      });
      setDeviceName('');
      setLinkedItemId('');
      setPickedPoint(null);
      setPickOnMapMode(false);
      setShowAddForm(false);
      setCameraFocus({ lat: created.lat, lng: created.lng, zoom: 18 });
      setSelectedPin({ kind: 'beacon', id: created.id });
      onStatusBanner(`Registered "${created.deviceName}" in Find My Device.`);
    } catch (err) {
      setBeaconError(err instanceof Error ? err.message : 'Could not register device beacon.');
    } finally {
      setSavingBeacon(false);
    }
  };

  const handleRingDevice = async (beacon: DeviceBeacon) => {
    playFindMyDeviceChime();
    setRingAlertBanner(`Playing finder chime for "${beacon.deviceName}".`);
    if (!user || !isVerified || !isOnline) return;
    setBusyBeaconId(beacon.id);
    try {
      await triggerBeaconRing(beacon.id, beacon.ringNonce);
    } catch (err) {
      setBeaconError(err instanceof Error ? err.message : 'Could not send remote ring signal.');
    } finally {
      setBusyBeaconId(null);
    }
  };

  const handleUpdateBeaconToCurrent = async (beacon: DeviceBeacon) => {
    if (!user || !isVerified) {
      onRequireAuth();
      return;
    }
    const target = pickedPoint
      ? { lat: pickedPoint.lat, lng: pickedPoint.lng, accuracyMeters: 15 }
      : liveCoords
        ? { lat: liveCoords.lat, lng: liveCoords.lng, accuracyMeters: liveCoords.accuracyMeters }
        : null;
    if (!target) {
      setBeaconError('Enable Live GPS or drop a map pin first to update this device location.');
      return;
    }
    setBusyBeaconId(beacon.id);
    setBeaconError(null);
    try {
      await updateBeaconLocation({
        beaconId: beacon.id,
        lat: target.lat,
        lng: target.lng,
        accuracyMeters: target.accuracyMeters,
      });
      setCameraFocus({ lat: target.lat, lng: target.lng, zoom: 18 });
      setPickedPoint(null);
      setPickOnMapMode(false);
      onStatusBanner(`Updated "${beacon.deviceName}" pin to latest coordinates.`);
    } catch (err) {
      setBeaconError(err instanceof Error ? err.message : 'Could not update device coordinates.');
    } finally {
      setBusyBeaconId(null);
    }
  };

  const handlePinItemHere = async (item: CampusItem) => {
    if (!liveCoords && !pickedPoint) {
      setBeaconError('Enable Live GPS or tap a point on the map first to attach coordinates.');
      return;
    }
    const target = pickedPoint
      ? { lat: pickedPoint.lat, lng: pickedPoint.lng, accuracyMeters: 15 }
      : { lat: liveCoords!.lat, lng: liveCoords!.lng, accuracyMeters: liveCoords!.accuracyMeters };
    try {
      await updateItemCoordinates({
        itemId: item.id,
        lat: target.lat,
        lng: target.lng,
        accuracyMeters: target.accuracyMeters,
      });
      setCameraFocus({ lat: target.lat, lng: target.lng, zoom: 18 });
      onStatusBanner(`Attached live GPS pin to "${item.title}".`);
    } catch (err) {
      setBeaconError(err instanceof Error ? err.message : 'Could not pin item location.');
    }
  };

  const mapAvailable = Boolean(mapsApiKey) && !quotaExceeded && !mapLoadError;

  const inputCls =
    'w-full min-h-[2.5rem] px-3 py-1.5 text-xs bg-white/95 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-300 border border-slate-300 dark:border-white/20 rounded-xl focus:outline-none focus:border-blue-600';

  return (
    <div className="space-y-6">
      {/* Header & Live Geolocation Consent Controls */}
      <section aria-labelledby="locator-heading" className="liquid-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Compass className="w-5 h-5 text-blue-700 dark:text-blue-300 shrink-0" aria-hidden="true" />
              <h1 id="locator-heading" className="text-xl font-bold text-slate-900 dark:text-white">
                Find My Device &amp; Live Campus Map
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Track your registered devices in real time, trigger an audible finder chime, and view GPS-pinned lost and found items on campus.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={trackingEnabled ? stopLiveTracking : startLiveTracking}
              aria-pressed={trackingEnabled}
              className={`min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl transition-colors ${
                trackingEnabled
                  ? 'bg-emerald-700 text-white hover:bg-emerald-600'
                  : 'bg-blue-700 text-white hover:bg-blue-600'
              }`}
            >
              <LocateFixed className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{trackingEnabled ? 'Live GPS Active (Stop)' : 'Start Live GPS'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (liveCoords) {
                  setCameraFocus({ lat: liveCoords.lat, lng: liveCoords.lng, zoom: 18 });
                  setSelectedPin({ kind: 'user' });
                } else {
                  startLiveTracking();
                }
              }}
              className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15"
            >
              <Crosshair className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Center on Me</span>
            </button>

            <button
              type="button"
              onClick={() => setPickOnMapMode((m) => !m)}
              aria-pressed={pickOnMapMode}
              className={`min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border transition-colors ${
                pickOnMapMode
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-white/90 dark:bg-white/10 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-white/20 hover:bg-white dark:hover:bg-white/15'
              }`}
            >
              <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{pickOnMapMode ? 'Tap Map to Set Pin...' : 'Pick Pin on Map'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCampusPins((s) => !s)}
              aria-pressed={showCampusPins}
              className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15"
            >
              {showCampusPins ? (
                <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <EyeOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>Campus Items ({formatNumber(gpsItems.length)})</span>
            </button>
          </div>
        </div>

        {/* Explicit Opt-in & Privacy Notice */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-white/15 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {trackingEnabled && liveCoords
                ? `GPS Locked: ${liveCoords.lat.toFixed(5)}, ${liveCoords.lng.toFixed(5)} (±${liveCoords.accuracyMeters} m)`
                : pickedPoint
                  ? `Map Pin Ready: ${pickedPoint.lat.toFixed(5)}, ${pickedPoint.lng.toFixed(5)}`
                  : 'Location sharing is off until you start Live GPS or drop a map pin.'}
            </span>
          </div>
          <span>
            Personal device beacons are private to your account. Integrates Google Maps Platform (subject to Google Maps End User Terms).
          </span>
        </div>

        {geoError && (
          <div
            role="alert"
            aria-live="polite"
            className="p-3 rounded-xl bg-amber-500/10 border border-amber-600/30 text-xs text-amber-950 dark:text-amber-100"
          >
            {geoError}
          </div>
        )}

        {ringAlertBanner && (
          <div
            role="status"
            aria-live="polite"
            className="p-3 rounded-xl bg-blue-500/15 border border-blue-600/30 text-xs text-blue-950 dark:text-blue-100 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-blue-700 dark:text-blue-300 shrink-0 animate-bounce" aria-hidden="true" />
              <span>{ringAlertBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setRingAlertBanner(null)}
              className="underline font-medium shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Main Split Grid: Google Map + Find My Device Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Interactive Google Map (explicit CSS height required by CF2) */}
        <section aria-label="Interactive Campus Live Map" className="lg:col-span-8 space-y-3 min-w-0">
          {mapAvailable ? (
            <APIProvider
              apiKey={mapsApiKey}
              libraries={['marker']}
              language={locale}
              region="US"
            >
              <MapApiHealthMonitor onAuthError={() => setMapLoadError(true)} />
              <div className="w-full h-[24rem] sm:h-[32rem] rounded-2xl overflow-hidden border border-slate-300/70 dark:border-white/20 shadow-sm relative">
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={initialMapCenter}
                  defaultZoom={16}
                  gestureHandling="greedy"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  style={{ width: '100%', height: '100%' }}
                  onClick={(ev) => {
                    const latLng = ev.detail.latLng;
                    if (!pickOnMapMode || !latLng) return;
                    setPickedPoint({
                      lat: Number(latLng.lat.toFixed(6)),
                      lng: Number(latLng.lng.toFixed(6)),
                    });
                    setPickOnMapMode(false);
                    onStatusBanner(
                      `Pin selected at ${latLng.lat.toFixed(5)}, ${latLng.lng.toFixed(5)}.`
                    );
                  }}
                >
                  <MapCameraController
                    targetLat={cameraFocus.lat}
                    targetLng={cameraFocus.lng}
                    targetZoom={cameraFocus.zoom}
                  />

                  {/* Live Current User GPS Marker */}
                  {liveCoords && (
                    <>
                      <AdvancedMarker
                        ref={userMarkerRef}
                        position={{ lat: liveCoords.lat, lng: liveCoords.lng }}
                        title="Your Current Location"
                        onClick={() => setSelectedPin({ kind: 'user' })}
                      >
                        <div className="relative flex items-center justify-center" aria-hidden="true">
                          <span className="absolute w-9 h-9 rounded-full bg-blue-500/30 animate-ping motion-reduce:animate-none" />
                          <span className="relative w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-md" />
                        </div>
                      </AdvancedMarker>
                      {selectedPin?.kind === 'user' && userMarker && (
                        <InfoWindow
                          anchor={userMarker}
                          maxWidth={220}
                          onCloseClick={() => setSelectedPin(null)}
                        >
                          <div className="p-1 text-xs text-slate-900 space-y-1">
                            <p className="font-bold">Your Current Device</p>
                            <p className="font-mono text-[11px] tabular-nums">
                              {liveCoords.lat.toFixed(5)}, {liveCoords.lng.toFixed(5)}
                            </p>
                            <p className="text-slate-600">Accuracy ±{liveCoords.accuracyMeters} m</p>
                          </div>
                        </InfoWindow>
                      )}
                    </>
                  )}

                  {/* Manual Map Pick Preview Marker */}
                  {pickedPoint && (
                    <AdvancedMarker
                      position={pickedPoint}
                      title="Selected Map Coordinates"
                    >
                      <Pin
                        background="#7c3aed"
                        borderColor="#4c1d95"
                        glyphColor="#ffffff"
                        scale={1.1}
                      />
                    </AdvancedMarker>
                  )}

                  {/* Registered User Device Beacons */}
                  {beacons.map((b) => (
                    <BeaconMarkerItem
                      key={b.id}
                      beacon={b}
                      isSelected={selectedPin?.kind === 'beacon' && selectedPin.id === b.id}
                      onSelect={() => setSelectedPin({ kind: 'beacon', id: b.id })}
                      onClose={() => setSelectedPin(null)}
                      onPlayRing={() => void handleRingDevice(b)}
                      onMarkLostReport={() => onOpenLostReportForBeacon(b)}
                      userCoords={liveCoords}
                    />
                  ))}

                  {/* Public GPS-Pinned Lost/Found Campus Items */}
                  {showCampusPins &&
                    gpsItems.map((it) => (
                      <CampusItemMarker
                        key={it.id}
                        item={it}
                        isSelected={selectedPin?.kind === 'item' && selectedPin.id === it.id}
                        onSelect={() => setSelectedPin({ kind: 'item', id: it.id })}
                        onClose={() => setSelectedPin(null)}
                        onInspect={() => onSelectItem(it)}
                        userCoords={liveCoords}
                      />
                    ))}
                </GoogleMap>
              </div>
            </APIProvider>
          ) : (
            <div className="liquid-glass rounded-2xl p-6 sm:p-8 space-y-3 text-sm text-slate-700 dark:text-slate-200">
              <p className="font-semibold text-slate-900 dark:text-white">
                Interactive map canvas is currently unavailable
              </p>
              <p className="text-xs leading-relaxed">
                {quotaExceeded
                  ? 'Google Maps Platform usage limit was reached for this key. Live GPS distance telemetry and device chime controls below remain active.'
                  : !mapsApiKey
                    ? 'Set VITE_GOOGLE_MAPS_API_KEY in your environment to render interactive Google Maps tiles.'
                    : 'Unable to load Google Maps tiles right now. Live GPS telemetry and beacon distance tracking remain active below.'}
              </p>
            </div>
          )}

          {/* Legend Strip */}
          <div className="liquid-glass rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-200">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-blue-600 border border-white inline-block" />
              Your Live GPS / Active Device
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-red-600 border border-white inline-block" />
              Lost Device Beacon
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-amber-600 border border-white inline-block" />
              Lost Campus Item
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-teal-600 border border-white inline-block" />
              Found Campus Item
            </span>
          </div>
        </section>

        {/* Right: Find My Device Console */}
        <aside aria-label="My Devices and Beacons" className="lg:col-span-4 space-y-4 min-w-0">
          <div className="liquid-glass rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  My Devices ({formatNumber(beacons.length)})
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Private beacons for laptops, tablets, keys, or bags
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!user || !isVerified) {
                    onRequireAuth();
                    return;
                  }
                  setShowAddForm((s) => !s);
                }}
                aria-expanded={showAddForm}
                className="min-h-[2.5rem] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-600 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Device</span>
              </button>
            </div>

            {beaconError && (
              <div
                id="locator-beacon-error"
                role="alert"
                aria-live="assertive"
                className="p-3 rounded-xl bg-red-500/10 border border-red-600/30 text-xs text-red-900 dark:text-red-200"
              >
                {beaconError}
              </div>
            )}

            {showAddForm && (
              <form
                onSubmit={handleRegisterBeacon}
                className="p-3.5 rounded-xl bg-white/75 dark:bg-slate-950/60 border border-slate-300/80 dark:border-white/15 space-y-3"
              >
                <div>
                  <label htmlFor="beacon-name" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                    Device / Tracker Name
                  </label>
                  <input
                    id="beacon-name"
                    type="text"
                    required
                    minLength={VALIDATION_LIMITS.deviceNameMin}
                    maxLength={VALIDATION_LIMITS.deviceNameMax}
                    aria-invalid={Boolean(beaconError)}
                    aria-describedby={beaconError ? 'locator-beacon-error' : undefined}
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="e.g., MacBook Air, Backpack Tag, Keychain"
                    className={inputCls}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="beacon-cat" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                      Category
                    </label>
                    <select
                      id="beacon-cat"
                      value={deviceCategory}
                      onChange={(e) => setDeviceCategory(e.target.value as ItemCategory)}
                      className={inputCls}
                    >
                      {ITEM_CATEGORIES.map((c) => (
                        <option key={c} value={c} className="dark:bg-slate-900">
                          {translateCategory(c)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="beacon-loc" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                      Campus Zone
                    </label>
                    <select
                      id="beacon-loc"
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      className={inputCls}
                    >
                      {CAMPUS_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc} className="dark:bg-slate-900">
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {items.some((i) => user && i.reporterId === user.uid && i.status !== 'returned') && (
                  <div>
                    <label htmlFor="beacon-linked-item" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                      Link to Active Report (Optional)
                    </label>
                    <select
                      id="beacon-linked-item"
                      value={linkedItemId}
                      onChange={(e) => setLinkedItemId(e.target.value)}
                      className={inputCls}
                    >
                      <option value="" className="dark:bg-slate-900">None</option>
                      {items
                        .filter((i) => user && i.reporterId === user.uid && i.status !== 'returned')
                        .map((i) => (
                          <option key={i.id} value={i.id} className="dark:bg-slate-900">
                            {i.title}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingBeacon}
                    className="min-h-[2.25rem] px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-600 disabled:opacity-50"
                  >
                    {savingBeacon ? 'Saving...' : 'Save Device Pin'}
                  </button>
                </div>
              </form>
            )}

            {!user || !isVerified ? (
              <div className="p-4 rounded-xl bg-white/60 dark:bg-white/5 border border-slate-300/70 dark:border-white/15 space-y-2.5 text-xs text-slate-700 dark:text-slate-200">
                <p>
                  Sign in with a verified school account to save personal device beacons, broadcast live GPS updates, and trigger remote sound alerts.
                </p>
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="min-h-[2.25rem] px-3 py-1.5 font-semibold text-white bg-slate-900 dark:bg-blue-700 rounded-lg"
                >
                  {user ? 'Verify Email to Unlock' : 'Sign In'}
                </button>
              </div>
            ) : beacons.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                No tracked devices yet. Start Live GPS (or tap Pick Pin on Map), then click <strong>Add Device</strong> to start tracking.
              </p>
            ) : (
              <ul className="space-y-3">
                {beacons.map((b) => {
                  const dist = liveCoords
                    ? calculateDistanceMeters(liveCoords, { lat: b.lat, lng: b.lng })
                    : null;
                  const bearing = liveCoords
                    ? calculateBearingCardinal(liveCoords, { lat: b.lat, lng: b.lng })
                    : null;
                  const isBusy = busyBeaconId === b.id;

                  return (
                    <li
                      key={b.id}
                      className={`p-3.5 rounded-xl border space-y-2.5 ${
                        b.status === 'lost'
                          ? 'bg-red-500/10 border-red-500/35'
                          : 'bg-white/75 dark:bg-white/5 border-slate-300/70 dark:border-white/15'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-slate-900 dark:text-white wrap-anywhere">
                              {b.deviceName}
                            </span>
                            <span
                              className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-md capitalize ${
                                b.status === 'lost'
                                  ? 'bg-red-600 text-white'
                                  : b.status === 'found'
                                    ? 'bg-emerald-700 text-white'
                                    : 'bg-blue-700/15 text-blue-800 dark:text-blue-200'
                              }`}
                            >
                              {b.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {translateCategory(b.category)} · Updated {formatDateTime(b.updatedAt) || 'just now'}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setCameraFocus({ lat: b.lat, lng: b.lng, zoom: 18 });
                            setSelectedPin({ kind: 'beacon', id: b.id });
                          }}
                          title="Focus device on map"
                          className="min-h-[2.25rem] px-2.5 py-1 text-xs font-medium text-blue-800 dark:text-blue-200 bg-blue-500/15 rounded-lg hover:bg-blue-500/25 shrink-0 inline-flex items-center gap-1"
                        >
                          <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Locate</span>
                        </button>
                      </div>

                      <div className="text-xs text-slate-700 dark:text-slate-200 font-mono tabular-nums flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {b.lat.toFixed(5)}, {b.lng.toFixed(5)}
                        </span>
                        {dist !== null && (
                          <span className="font-sans font-semibold text-slate-900 dark:text-white">
                            {formatDistance(dist)} {bearing}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRingDevice(b)}
                          className="min-h-[2.25rem] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-white bg-white dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-lg hover:bg-slate-50 dark:hover:bg-white/15 disabled:opacity-50"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                          <span>Play Sound</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUpdateBeaconToCurrent(b)}
                          className="min-h-[2.25rem] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-lg hover:bg-slate-50 dark:hover:bg-white/15 disabled:opacity-50"
                        >
                          <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Update Pin</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void toggleBeaconSharing(b.id, !b.sharingEnabled).catch((err) =>
                              setBeaconError(
                                err instanceof Error ? err.message : 'Failed to toggle live sync.'
                              )
                            )
                          }
                          aria-pressed={b.sharingEnabled}
                          className={`min-h-[2.25rem] px-2.5 py-1 text-xs font-medium rounded-lg border ${
                            b.sharingEnabled
                              ? 'bg-emerald-500/15 border-emerald-600/35 text-emerald-900 dark:text-emerald-200'
                              : 'bg-slate-200/70 dark:bg-white/5 border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {b.sharingEnabled ? 'Auto-Sync On' : 'Auto-Sync Off'}
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void updateBeaconStatus(
                              b.id,
                              b.status === 'lost' ? 'active' : 'lost'
                            ).catch((err) =>
                              setBeaconError(
                                err instanceof Error ? err.message : 'Failed to update status.'
                              )
                            )
                          }
                          className="min-h-[2.25rem] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-900 dark:text-amber-200 bg-amber-500/15 border border-amber-600/30 rounded-lg hover:bg-amber-500/25"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{b.status === 'lost' ? 'Mark Safe' : 'Mark Lost'}</span>
                        </button>

                        {b.status === 'lost' && (
                          <button
                            type="button"
                            onClick={() => onOpenLostReportForBeacon(b)}
                            className="min-h-[2.25rem] px-2.5 py-1 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-600"
                          >
                            Post Campus Report
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={`Remove ${b.deviceName}`}
                          onClick={() =>
                            void deleteBeacon(b.id).catch((err) =>
                              setBeaconError(
                                err instanceof Error ? err.message : 'Failed to remove device.'
                              )
                            )
                          }
                          className="min-h-[2.25rem] px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Quick action to pin user's unpinned campus items */}
            {myUnpinnedItems.length > 0 && (
              <div className="pt-3 border-t border-slate-200/80 dark:border-white/15 space-y-2">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Your Reports Without GPS Pin ({formatNumber(myUnpinnedItems.length)})
                </h3>
                <ul className="space-y-1.5">
                  {myUnpinnedItems.slice(0, 4).map((it) => (
                    <li
                      key={it.id}
                      className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200"
                    >
                      <span className="truncate">{it.title}</span>
                      <button
                        type="button"
                        onClick={() => void handlePinItemHere(it)}
                        className="min-h-[2.75rem] sm:min-h-[2.25rem] px-2 py-1 text-xs font-medium text-blue-700 dark:text-blue-300 underline shrink-0"
                      >
                        Pin Current GPS
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
