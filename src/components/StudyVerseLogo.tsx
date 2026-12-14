import React, { useId } from 'react';

interface StudyVerseLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<StudyVerseLogoProps['size']>, string> = {
  xs: 'w-7 h-7',
  sm: 'w-9 h-9',
  md: 'w-10 h-10',
  lg: 'w-16 h-16',
};

export const StudyVerseLogo: React.FC<StudyVerseLogoProps> = ({
  size = 'sm',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `sv-bg-${uid}`;
  const orbitId = `sv-orbit-${uid}`;
  const sparkId = `sv-spark-${uid}`;
  const pageLeftId = `sv-page-l-${uid}`;
  const pageRightId = `sv-page-r-${uid}`;
  const glowId = `sv-glow-${uid}`;

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none group ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-sm transition-transform duration-200 ease-out group-hover:scale-[1.04]"
      >
        <defs>
          <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E1B4B" />
            <stop offset="52%" stopColor="#3730A3" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>

          <linearGradient id={orbitId} x1="8" y1="46" x2="56" y2="18" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="50%" stopColor="#818CF8" />
            <stop offset="100%" stopColor="#FB923C" />
          </linearGradient>

          <linearGradient id={sparkId} x1="32" y1="10" x2="32" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="55%" stopColor="#FB923C" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>

          <linearGradient id={pageLeftId} x1="16" y1="24" x2="32" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#C7D2FE" />
          </linearGradient>

          <linearGradient id={pageRightId} x1="48" y1="24" x2="32" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F8FAFC" />
            <stop offset="100%" stopColor="#A5B4FC" />
          </linearGradient>

          <radialGradient id={glowId} cx="50%" cy="32%" r="55%">
            <stop offset="0%" stopColor="#6366F1" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#6366F1" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Sculpted rounded emblem backdrop */}
        <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
        <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.25" stroke="white" strokeOpacity="0.16" strokeWidth="1.5" />

        {/* Subtle ambient radial glow */}
        <circle cx="32" cy="28" r="24" fill={`url(#${glowId})`} />

        {/* Back orbital arc (behind codex) */}
        <path
          d="M11.5 39.5C9.2 33.4 16.5 24.4 28.2 19.6C39.9 14.8 51.3 15.8 53.6 21.9"
          stroke={`url(#${orbitId})`}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeOpacity="0.45"
        />

        {/* Open Codex / Geometric Prism Book */}
        <path
          d="M16.5 27.5C16.5 26.2 17.6 25.3 18.9 25.6L31.2 28.7V47.6L18.1 43.9C17.1 43.6 16.5 42.7 16.5 41.7V27.5Z"
          fill={`url(#${pageLeftId})`}
        />
        <path
          d="M47.5 27.5C47.5 26.2 46.4 25.3 45.1 25.6L32.8 28.7V47.6L45.9 43.9C46.9 43.6 47.5 42.7 47.5 41.7V27.5Z"
          fill={`url(#${pageRightId})`}
        />

        {/* Crisp inner page ruling lines */}
        <path
          d="M20.5 31.2L27.5 33M20.5 35.8L27.5 37.6"
          stroke="#4F46E5"
          strokeOpacity="0.45"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M43.5 31.2L36.5 33M43.5 35.8L36.5 37.6"
          stroke="#4338CA"
          strokeOpacity="0.4"
          strokeWidth="1.6"
          strokeLinecap="round"
        />

        {/* Front orbital arc (sweeping across book for 3D StudyVerse depth) */}
        <path
          d="M53.6 21.9C55.9 28 48.5 37 36.8 41.8C25.1 46.6 13.8 45.6 11.5 39.5"
          stroke={`url(#${orbitId})`}
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {/* Orbital constellation nodes */}
        <circle cx="13.2" cy="41.4" r="2.6" fill="#38BDF8" />
        <circle cx="13.2" cy="41.4" r="1.1" fill="#FFFFFF" />
        <circle cx="51.4" cy="20.4" r="2.3" fill="#FB923C" />

        {/* Guiding North-Star / Mind Spark above the open book */}
        <path
          d="M32 10.5L34.1 16.4L40 18.5L34.1 20.6L32 26.5L29.9 20.6L24 18.5L29.9 16.4L32 10.5Z"
          fill={`url(#${sparkId})`}
        />
        <circle cx="32" cy="18.5" r="1.4" fill="#FFFBEB" />
      </svg>
    </div>
  );
};
