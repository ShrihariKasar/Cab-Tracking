import React from 'react';

export const VehicleSvg: React.FC<{ carType?: string; size?: number }> = ({ carType = 'Sedan', size = 44 }) => {
  const ct = (carType || 'Sedan').toLowerCase();
  if (ct === 'bus') {
    return (
      <svg width={size} height={size * 0.68} viewBox="0 0 64 44" fill="none" aria-hidden="true">
        <rect x="3" y="6" width="58" height="28" rx="6" fill="#10B981" fillOpacity="0.16" stroke="#10B981" strokeWidth="2.2" />
        <rect x="8" y="11" width="10" height="8" rx="2" fill="#10B981" fillOpacity="0.45" />
        <rect x="21" y="11" width="10" height="8" rx="2" fill="#10B981" fillOpacity="0.45" />
        <rect x="34" y="11" width="10" height="8" rx="2" fill="#10B981" fillOpacity="0.45" />
        <rect x="47" y="11" width="9" height="12" rx="2" fill="#10B981" fillOpacity="0.6" />
        <circle cx="16" cy="36" r="4.5" fill="#0F172A" stroke="#10B981" strokeWidth="2" />
        <circle cx="48" cy="36" r="4.5" fill="#0F172A" stroke="#10B981" strokeWidth="2" />
      </svg>
    );
  }
  if (ct === 'suv' || ct === '7 seater') {
    return (
      <svg width={size} height={size * 0.65} viewBox="0 0 64 42" fill="none" aria-hidden="true">
        <path
          d="M8 24L13 12C14.2 9.5 16.5 8 19.2 8H42C45 8 47.4 9.6 48.8 12.2L53 19L58 21C59.8 21.6 61 23.2 61 25V30C61 31.7 59.7 33 58 33H6C4.3 33 3 31.7 3 30V26C3 24.9 3.8 24 5 24H8Z"
          fill="#10B981"
          fillOpacity="0.16"
          stroke="#10B981"
          strokeWidth="2.2"
        />
        <path d="M16 12H30V19H13L16 12Z" fill="#10B981" fillOpacity="0.45" />
        <path d="M33 12H43L46 19H33V12Z" fill="#10B981" fillOpacity="0.45" />
        <circle cx="16" cy="34" r="4.5" fill="#0F172A" stroke="#10B981" strokeWidth="2" />
        <circle cx="48" cy="34" r="4.5" fill="#0F172A" stroke="#10B981" strokeWidth="2" />
      </svg>
    );
  }
  if (ct === 'hatchback') {
    return (
      <svg width={size} height={size * 0.65} viewBox="0 0 64 42" fill="none" aria-hidden="true">
        <path
          d="M9 24L14 13C15.2 10.5 17.5 9 20.2 9H36C39.2 9 42 10.8 43.5 13.5L47 19L56 21C58.2 21.6 60 23.4 60 25.8V30C60 31.7 58.7 33 57 33H7C5.3 33 4 31.7 4 30V26.5C4 25.1 5.1 24 6.5 24H9Z"
          fill="#10B981"
          fillOpacity="0.16"
          stroke="#10B981"
          strokeWidth="2.2"
        />
        <path d="M17 13H35L41 19H14L17 13Z" fill="#10B981" fillOpacity="0.45" />
        <circle cx="16" cy="34" r="4.5" fill="#0F172A" stroke="#10B981" strokeWidth="2" />
        <circle cx="47" cy="34" r="4.5" fill="#0F172A" stroke="#10B981" strokeWidth="2" />
      </svg>
    );
  }
  // Sedan default
  return (
    <svg width={size} height={size * 0.65} viewBox="0 0 64 42" fill="none" aria-hidden="true">
      <path
        d="M7 24L14 13C15.5 10.5 18 9 21 9H38C41 9 43.5 10.5 45 13L50 19L58 21.5C59.8 22.1 61 23.7 61 25.5V30C61 31.7 59.7 33 58 33H6C4.3 33 3 31.7 3 30V26.5C3 25.1 4.1 24 5.5 24H7Z"
        fill="#10B981"
        fillOpacity="0.16"
        stroke="#10B981"
        strokeWidth="2.2"
      />
      <path d="M18 13H38L44 19H14L18 13Z" fill="#10B981" fillOpacity="0.45" />
      <circle cx="16" cy="34" r="4.5" fill="#0F172A" stroke="#10B981" strokeWidth="2" />
      <circle cx="48" cy="34" r="4.5" fill="#0F172A" stroke="#10B981" strokeWidth="2" />
    </svg>
  );
};
