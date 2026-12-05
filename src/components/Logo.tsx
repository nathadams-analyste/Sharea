import React from 'react';

export const LogoIcon = ({ className = 'w-8 h-8' }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 120 120"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="prismGrad" x1="60" y1="20" x2="60" y2="105" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#34D399" />
        <stop offset="50%" stopColor="#10B981" />
        <stop offset="100%" stopColor="#059669" />
      </linearGradient>
      <linearGradient id="arrowGrad" x1="60" y1="28" x2="60" y2="78" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#6EE7B7" />
        <stop offset="100%" stopColor="#10B981" />
      </linearGradient>
    </defs>
    <polygon
      points="60,20 100,43 100,87 60,105 20,87 20,43"
      stroke="url(#prismGrad)"
      strokeWidth="3"
      strokeLinejoin="round"
      fill="rgba(16, 185, 129, 0.1)"
    />
    <line x1="60" y1="20" x2="60" y2="60" stroke="#10B981" strokeWidth="1.5" strokeOpacity="0.4" />
    <line x1="100" y1="43" x2="60" y2="60" stroke="#10B981" strokeWidth="1.5" strokeOpacity="0.4" />
    <line x1="100" y1="87" x2="60" y2="60" stroke="#10B981" strokeWidth="1.5" strokeOpacity="0.4" />
    <line x1="20" y1="43" x2="60" y2="60" stroke="#10B981" strokeWidth="1.5" strokeOpacity="0.4" />
    <line x1="20" y1="87" x2="60" y2="60" stroke="#10B981" strokeWidth="1.5" strokeOpacity="0.4" />
    <line x1="60" y1="105" x2="60" y2="60" stroke="#10B981" strokeWidth="1.5" strokeOpacity="0.4" />
    <path d="M60,28 L78,48 L67,48 L67,78 L53,78 L53,48 L42,48 Z" fill="url(#arrowGrad)" />
  </svg>
);

export const ShareaLogo = () => (
  <div className="flex items-center gap-2.5 select-none font-semibold text-xl tracking-tight">
    <LogoIcon className="w-8 h-8 shrink-0" />
    <span className="text-slate-900 dark:text-white">
      Shar<span className="text-emerald-600 dark:text-emerald-500 font-bold">ea</span>
    </span>
  </div>
);
