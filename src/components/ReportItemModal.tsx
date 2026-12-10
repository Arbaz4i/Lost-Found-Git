import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { Upload, X } from 'lucide-react';
import {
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

interface ReportItemModalProps {
  initialType?: ItemType;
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
  user,
  profile,
  allItems,
  existingMatches,
  onClose,
  onSuccess,
}) => {
  const [type, setType] = useState<ItemType>(initialType);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ItemCategory>('Electronics');
  const [color, setColor] = useState('');
  const [brand, setBrand] = useState('');
  const [location, setLocation] = useState(CAMPUS_LOCATIONS[0]);
  const [dateOccurred, setDateOccurred] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [identifyingDetails, setIdentifyingDetails] = useState('');
  const [photoPreview, setPhotoPreview] = useState<string>('');
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string>('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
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
    'w-full px-3 py-2 text-sm bg-white/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-item-heading"
    >
      <div className="liquid-glass-elevated rounded-2xl max-w-2xl w-full p-6 my-8 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="report-item-heading" className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Report a Lost or Found Item
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Details and photos automatically scan against active campus reports for possible matches.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report form"
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-white/10 rounded-xl">
            <button
              type="button"
              onClick={() => setType('lost')}
              className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                type === 'lost'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              I Lost Something
            </button>
            <button
              type="button"
              onClick={() => setType('found')}
              className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                type === 'found'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              I Found Something
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="item-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Item Title *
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
              <label htmlFor="item-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Category *
              </label>
              <select
                id="item-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ItemCategory)}
                className={inputCls}
              >
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="item-color" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Primary Color *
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
              <label htmlFor="item-brand" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
              <label htmlFor="item-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Date {type === 'lost' ? 'Lost' : 'Found'} *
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
              <label htmlFor="item-location" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Campus Location *
              </label>
              <select
                id="item-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className={inputCls}
              >
                {CAMPUS_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="item-description" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Description &amp; Context *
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
              <label htmlFor="item-identifying" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Item Photo (Recommended for visual matching)
              </span>
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/10 border border-slate-300/80 dark:border-white/15 rounded-xl hover:bg-white dark:hover:bg-white/15 cursor-pointer transition-colors">
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>{uploadingPhoto ? 'Uploading photo...' : 'Choose Photo'}</span>
                  <input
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
                      alt="Uploaded item preview"
                      className="w-16 h-12 object-cover rounded-lg border border-slate-200 dark:border-white/15"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoPreview('');
                        setUploadedPhotoUrl('');
                      }}
                      className="text-xs text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-800 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200/70 dark:border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/10 border border-slate-300/80 dark:border-white/15 rounded-xl hover:bg-white dark:hover:bg-white/15"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingPhoto}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Posting & Scanning Matches...' : `Post ${type === 'lost' ? 'Lost' : 'Found'} Item`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
