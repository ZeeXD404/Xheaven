import React, { useState } from 'react';
import { BookOpen } from 'lucide-react';

interface MangaCoverProps {
  src: string;
  alt: string;
  className?: string;
}

export const MangaCover: React.FC<MangaCoverProps> = ({ src, alt, className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center p-3 text-center select-none ${className}`}
        style={{
          background:
            'linear-gradient(135deg, color-mix(in srgb, var(--k-accent) 22%, var(--k-surface-alt)), var(--k-surface))',
          color: 'var(--k-text-muted)',
        }}
      >
        <BookOpen className="w-7 h-7 mb-2 opacity-70" />
        <span className="text-xs font-semibold line-clamp-3 leading-snug" style={{ color: 'var(--k-text)' }}>
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
};
