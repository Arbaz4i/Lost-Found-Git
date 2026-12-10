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

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-white/10 flex flex-col items-center justify-center gap-2 text-slate-400 dark:text-slate-500 px-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="w-8 h-8 text-slate-400 dark:text-slate-500" aria-hidden="true" />
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{category}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
