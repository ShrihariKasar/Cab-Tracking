import React, { useRef } from 'react';
import { Calendar } from 'lucide-react';

interface Props {
  value: string;
  onChange: (val: string) => void;
  style?: React.CSSProperties;
  className?: string;
  required?: boolean;
  placeholder?: string;
}

export const DateInputDMY: React.FC<Props> = ({ value, onChange, style, className, required, placeholder = 'dd/mm/yyyy' }) => {
  const ref = useRef<HTMLInputElement>(null);
  const formatted = value && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`
    : '';

  const openPicker = () => {
    try {
      (ref.current as any)?.showPicker?.();
    } catch {}
    ref.current?.focus();
    ref.current?.click();
  };

  return (
    <div className={className} style={{ position: 'relative', display: 'inline-flex', width: '100%' }}>
      <input
        ref={ref}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        tabIndex={-1}
        style={{ position: 'absolute', inset: 0, opacity: 0, pointerEvents: 'none' }}
      />
      <button
        type="button"
        onClick={openPicker}
        style={{
          ...style,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          cursor: 'pointer',
          textAlign: 'left',
          color: formatted ? '#0f172a' : '#64748b',
        }}
      >
        <span>{formatted || placeholder}</span>
        <Calendar size={15} />
      </button>
    </div>
  );
};
