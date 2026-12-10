import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { ItemCategory } from '../types';

interface ItemImageProps {
  src?: string;
  alt: string;
  category: ItemCategory;
  className?: string;
}

export const ItemImage: React.FC<ItemImageProps> = ({
  src,
  alt,
  category,
  className = 'w-full h-48 object-cover',
}) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`bg-slate-200/80 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-white/15 flex flex-col items-center justify-center gap-2 text-slate-700 dark:text-slate-200 px-4 text-center ${className}`}
        role="img"
        aria-label={`${alt} (photo unavailable, category: ${category})`}
      >
        <Package className="w-8 h-8 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
        <span className="text-xs font-medium text-slate-700 dark:text-slate-200">{category}</span>
      </div>
    );
  }

  return (
    <div className="relative bg-slate-200/70 dark:bg-slate-800/70 overflow-hidden">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`${className} transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-90'
        }`}
      />
    </div>
  );
};
