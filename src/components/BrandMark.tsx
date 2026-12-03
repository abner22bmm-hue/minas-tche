import React from 'react';

export function MinasTcheMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Minas Tchê Forno a Lenha"
    >
      <rect width="40" height="40" rx="10" fill="#2A211D" />
      <rect x="0.75" y="0.75" width="38.5" height="38.5" rx="9.25" stroke="#473830" strokeWidth="1.5" />
      {/* Wood-fired oven arch */}
      <path
        d="M8 30V21C8 14.3726 13.3726 9 20 9C26.6274 9 32 14.3726 32 21V30"
        stroke="#EFECE6"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {/* Hearth base */}
      <path d="M6.5 30.5H33.5" stroke="#C26A0A" strokeWidth="2.2" strokeLinecap="round" />
      {/* Ember flame inside oven */}
      <path
        d="M20.2 14.2C20.2 14.2 24.5 17.8 24.5 21.8C24.5 24.4 22.5 26.4 20 26.4C17.5 26.4 15.5 24.4 15.5 21.8C15.5 19.6 16.9 17.7 18.2 16.5C18.1 18.1 19 19.2 19.9 19.4C19.6 17.6 20.2 14.2 20.2 14.2Z"
        fill="#B82914"
      />
      <path
        d="M20 20.3C20 20.3 21.8 21.8 21.8 23.4C21.8 24.5 21 25.4 20 25.4C19 25.4 18.2 24.5 18.2 23.4C18.2 22.1 20 20.3 20 20.3Z"
        fill="#F59E0B"
      />
    </svg>
  );
}
