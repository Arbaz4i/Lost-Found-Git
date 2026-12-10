import React, { useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { LocateFixed, MapPin, Upload, X } from 'lucide-react';
import {
  AssistantDraftReport,
  CAMPUS_LOCATIONS,
  CampusItem,
  ITEM_CATEGORIES,
  ItemCategory,
  ItemMatch,
  ItemType,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';
import { createCampusItem, uploadItemPhoto } from '../services/campusService';
import { useAccessibleModal } from '../hooks/useAccessibleModal';
import { handleTablistKeyDown } from '../hooks/useTablistKeyboard';
import { useLocalization } from '../i18n/localization';

interface ReportItemModalProps {
  initialType?: ItemType;
  initialDraft?: AssistantDraftReport | null;
  user: User;
  profile: UserProfile | null;
  allItems: CampusItem[];
  existingMatches: ItemMatch[];
  onClose: () => void;
  onSuccess: (item: CampusItem, matchCount: number, matchError?: string) => void;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1000;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process image.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export const ReportItemModal: React.FC<ReportItemModalProps> = ({
  initialType = 'lost',
  initialDraft = null,
  user,
  profile,
  allItems,
  existingMatches,
  onClose,
  onSuccess,
}) => {
  const { translateCategory } = useLocalization();
  const matchedLocation = initialDraft?.location
    ? CAMPUS_LOCATIONS.find((loc) =>
        loc.toLowerCase().includes(initialDraft.location!.toLowerCase()) ||
        initialDraft.location!.toLowerCase().includes(loc.split('—')[0].trim().toLowerCase())
      ) || CAMPUS_LOCATIONS[0]
    : CAMPUS_LOCATIONS[0];
  const [type, setType] = useState<ItemType>(initialDraft?.type || initialType);
  const [title, setTitle] = useState(initialDraft?.title || '');
  const [category, setCategory] = useState<ItemCategory>(initialDraft?.category || 'Electronics');
  const [color, setColor] = useState(initialDraft?.color || '');
  const [brand, setBrand] = useState(initialDraft?.brand || '');
  const [location, setLocation] = useState(matchedLocation);
  const [dateOccurred, setDateOccurred] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState(initialDraft?.description || '');
  const [identifyingDetails, setIdentifyingDetails] = useState('');
  const [photoPreview, setPhotoPreview] = useState<string>('');
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string>('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<{
    lat: number;
    lng: number;
    accuracyMeters: number;
  } | null>(() =>
    typeof initialDraft?.lat === 'number' && typeof initialDraft?.lng === 'number'
      ? {
          lat: initialDraft.lat,
          lng: initialDraft.lng,
          accuracyMeters: initialDraft.accuracyMeters ?? 15,
        }
      : null
  );
  const [capturingGps, setCapturingGps] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useAccessibleModal(modalRef, onClose);

  const handleCaptureGps = () => {
    setGpsNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice('Location services are not available in this browser.');
      return;
    }
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracyMeters: Math.round(pos.coords.accuracy || 0),
        });
        setCapturingGps(false);
      },
      (err) => {
        setCapturingGps(false);
        setGpsNotice(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. You can still post using the campus building dropdown.'
            : 'Could not lock current GPS coordinates right now.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please choose a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('Photo file is too large (over 15 MB). Please choose a smaller image.');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('Cannot upload photos while offline. You can still enter details once connected.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setPhotoPreview(dataUrl);
      const url = await uploadItemPhoto(dataUrl);
      setUploadedPhotoUrl(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload photo.');
      setPhotoPreview('');
      setUploadedPhotoUrl('');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('You are offline. Please reconnect to post this item.');
      return;
    }

    if (title.trim().length < VALIDATION_LIMITS.titleMin) {
      setErrorMsg(`Title must be at least ${VALIDATION_LIMITS.titleMin} characters.`);
      return;
    }
    if (description.trim().length < VALIDATION_LIMITS.descriptionMin) {
      setErrorMsg(`Description must be at least ${VALIDATION_LIMITS.descriptionMin} characters.`);
      return;
    }

    setSubmitting(true);
    try {
      const result = await createCampusItem({
        input: {
          type,
          title,
          category,
          color,
          brand,
          location,
          dateOccurred,
          description,
          identifyingDetails,
          photoUrl: uploadedPhotoUrl,
          ...(gpsCoords
            ? {
                lat: gpsCoords.lat,
                lng: gpsCoords.lng,
                accuracyMeters: gpsCoords.accuracyMeters,
              }
            : {}),
        },
        user,
        profile,
        allItems,
        existingMatches,
      });
      onSuccess(result.item, result.createdMatches.length, result.matchError);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not post item.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full min-h-[2.75rem] sm:min-h-[2.5rem] px-3 py-2 text-sm bg-white/95 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-300 border border-slate-300 dark:border-white/20 rounded-xl focus:outline-none focus:border-blue-600';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-item-heading"
        className="liquid-glass-elevated rounded-2xl max-w-2xl w-full p-5 sm:p-6 my-4 sm:my-8 space-y-5 modal-scroll-safe"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="report-item-heading" className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Report a Lost or Found Item
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Details and photos automatically scan against active campus reports for possible matches.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report form"
            className="min-w-[2.75rem] min-h-[2.75rem] sm:min-w-[2.5rem] sm:min-h-[2.5rem] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" aria-busy={submitting || uploadingPhoto}>
          <div
            role="tablist"
            aria-label="Report type"
            className="grid grid-cols-2 gap-1 p-1 bg-slate-200/80 dark:bg-slate-950/70 border border-slate-300/70 dark:border-white/15 rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={type === 'lost'}
              tabIndex={type === 'lost' ? 0 : -1}
              onKeyDown={(e) =>
                handleTablistKeyDown(e, ['lost', 'found'] as const, type, setType)
              }
              onClick={() => setType('lost')}
              className={`min-h-[2.75rem] sm:min-h-[2.5rem] py-2 px-2 text-sm font-medium rounded-lg transition-colors ${
                type === 'lost'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              I Lost Something
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={type === 'found'}
              tabIndex={type === 'found' ? 0 : -1}
              onKeyDown={(e) =>
                handleTablistKeyDown(e, ['lost', 'found'] as const, type, setType)
              }
              onClick={() => setType('found')}
              className={`min-h-[2.75rem] sm:min-h-[2.5rem] py-2 px-2 text-sm font-medium rounded-lg transition-colors ${
                type === 'found'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              I Found Something
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="item-title" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Item Title <span className="text-slate-600 dark:text-slate-400">(required)</span>
              </label>
              <input
                id="item-title"
                type="text"
                required
                minLength={VALIDATION_LIMITS.titleMin}
                maxLength={VALIDATION_LIMITS.titleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Navy Canvas Backpack or Silver Wireless Headphones"
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="item-category" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Category <span className="text-slate-600 dark:text-slate-400">(required)</span>
              </label>
              <select
                id="item-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ItemCategory)}
                className={inputCls}
              >
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} className="dark:bg-slate-900">
                    {translateCategory(cat)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="item-color" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Primary Color <span className="text-slate-600 dark:text-slate-400">(required)</span>
              </label>
              <input
                id="item-color"
                type="text"
                required
                minLength={VALIDATION_LIMITS.colorMin}
                maxLength={VALIDATION_LIMITS.colorMax}
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="e.g., Navy Blue, Matte Black, Silver"
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="item-brand" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Brand / Model (Optional)
              </label>
              <input
                id="item-brand"
                type="text"
                maxLength={VALIDATION_LIMITS.brandMax}
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g., Hydro Flask, TI-84, Apple"
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="item-date" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Date {type === 'lost' ? 'Lost' : 'Found'} <span className="text-slate-600 dark:text-slate-400">(required)</span>
              </label>
              <input
                id="item-date"
                type="date"
                required
                value={dateOccurred}
                onChange={(e) => setDateOccurred(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="item-location" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Campus Location <span className="text-slate-600 dark:text-slate-400">(required)</span>
              </label>
              <select
                id="item-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className={inputCls}
              >
                {CAMPUS_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc} className="dark:bg-slate-900">
                    {loc}
                  </option>
                ))}
              </select>

              <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={capturingGps}
                  onClick={handleCaptureGps}
                  className="min-h-[2.25rem] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 dark:text-blue-200 bg-blue-500/10 dark:bg-blue-500/20 border border-blue-600/30 rounded-xl hover:bg-blue-500/20 disabled:opacity-50"
                >
                  <LocateFixed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {capturingGps
                      ? 'Detecting GPS...'
                      : gpsCoords
                        ? 'Refresh Live GPS Pin'
                        : 'Attach Live GPS Pin (Optional)'}
                  </span>
                </button>
                {gpsCoords && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-emerald-800 dark:text-emerald-300 font-mono tabular-nums">
                    <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {gpsCoords.lat.toFixed(5)}, {gpsCoords.lng.toFixed(5)} (±{gpsCoords.accuracyMeters} m)
                    <button
                      type="button"
                      onClick={() => setGpsCoords(null)}
                      className="font-sans underline text-slate-600 dark:text-slate-300 ms-1"
                    >
                      Clear
                    </button>
                  </span>
                )}
              </div>
              {gpsNotice && (
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-1">{gpsNotice}</p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="item-description" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Description &amp; Context <span className="text-slate-600 dark:text-slate-400">(required)</span>
              </label>
              <textarea
                id="item-description"
                rows={3}
                required
                minLength={VALIDATION_LIMITS.descriptionMin}
                maxLength={VALIDATION_LIMITS.descriptionMax}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe visible wear, stickers, accessories, or where exactly it was seen."
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="item-identifying" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Ownership Clue / Distinguishing Detail (Optional)
              </label>
              <input
                id="item-identifying"
                type="text"
                maxLength={VALIDATION_LIMITS.identifyingDetailsMax}
                value={identifyingDetails}
                onChange={(e) => setIdentifyingDetails(e.target.value)}
                placeholder="e.g., Enamel globe pin, engraved initials, custom lock screen"
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="item-photo-upload" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                Item Photo (Recommended for visual matching)
              </label>
              <div className="flex flex-wrap items-center gap-4">
                <label
                  htmlFor="item-photo-upload"
                  className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15 cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-blue-600"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>{uploadingPhoto ? 'Uploading photo...' : 'Choose Photo'}</span>
                  <input
                    id="item-photo-upload"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
                {photoPreview && (
                  <div className="flex items-center gap-3">
                    <img
                      src={photoPreview}
                      alt={title ? `Preview of ${title}` : 'Uploaded item photo preview'}
                      className="w-16 h-12 object-cover rounded-lg border border-slate-300 dark:border-white/20"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoPreview('');
                        setUploadedPhotoUrl('');
                      }}
                      className="min-h-[2.75rem] sm:min-h-[2.25rem] px-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-300 underline"
                    >
                      Remove photo
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              aria-live="assertive"
              className="p-3 rounded-xl bg-red-500/10 border border-red-600/30 text-xs text-red-900 dark:text-red-200"
            >
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200/80 dark:border-white/15">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[2.5rem] px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white/85 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingPhoto}
              className="min-h-[2.5rem] px-5 py-2 text-sm font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Posting & Scanning Matches...' : `Post ${type === 'lost' ? 'Lost' : 'Found'} Item`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
