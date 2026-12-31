import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { LocateFixed } from 'lucide-react';
import { toast } from './AppControls';

interface Props {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  style?: React.CSSProperties;
  containerStyle?: React.CSSProperties;
  required?: boolean;
  tokenKey?: 'fp_admin_token' | 'fp_driver_token' | 'fp_cust_token';
}

export const PlaceAutocompleteInput: React.FC<Props> = ({
  value,
  onChange,
  placeholder,
  style,
  containerStyle,
  required,
  tokenKey,
}) => {
  const [items, setItems] = useState<Array<{ placeId: string; displayName: string; distanceKm?: number }>>([]);
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const timerRef = useRef<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const detectLocation = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`);
          const j = await r.json();
          onChange(j?.display_name || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
        } catch {
          onChange(`${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
        } finally {
          setLocating(false);
          setOpen(false);
        }
      },
      (err) => {
        setLocating(false);
        toast(err?.message || 'Unable to detect GPS location', 'error');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleInput = (q: string) => {
    onChange(q);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (q.trim().length < 2) {
      setItems([]);
      setOpen(false);
      return;
    }
    timerRef.current = window.setTimeout(async () => {
      const tok =
        (tokenKey ? localStorage.getItem(tokenKey) : null) ||
        localStorage.getItem('fp_admin_token') ||
        localStorage.getItem('fp_driver_token') ||
        localStorage.getItem('fp_cust_token');
      try {
        if (tok) {
          const res = await axios.get('/api/places/search', {
            params: { q: q.trim() },
            headers: { Authorization: `Bearer ${tok}` },
          });
          const list = res.data?.data || [];
          setItems(list);
          setOpen(list.length > 0);
          return;
        }
      } catch {
        // fallback below
      }
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=in&q=${encodeURIComponent(q.trim())}`);
        const j = await r.json();
        const list = (Array.isArray(j) ? j : []).map((x: any) => ({
          placeId: String(x.place_id || x.display_name),
          displayName: String(x.display_name || ''),
        }));
        setItems(list);
        setOpen(list.length > 0);
      } catch {
        setItems([]);
      }
    }, 230);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', ...containerStyle }}>
      <input
        style={{ ...style, paddingRight: 34 }}
        value={value}
        onChange={(e) => handleInput(e.target.value)}
        onFocus={() => { if (items.length > 0) setOpen(true); }}
        placeholder={placeholder}
        required={required}
        autoComplete="off"
      />
      <button
        type="button"
        onClick={detectLocation}
        title="Detect live GPS location"
        aria-label="Detect live GPS location"
        style={{
          position: 'absolute',
          right: 6,
          top: '50%',
          transform: 'translateY(-50%)',
          background: 'transparent',
          border: 'none',
          color: locating ? '#10b981' : '#64748b',
          cursor: 'pointer',
          padding: 4,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <LocateFixed size={15} />
      </button>
      {open && items.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 9999,
            background: '#fff',
            border: '1px solid #cbd5e1',
            borderRadius: 10,
            marginTop: 4,
            maxHeight: 210,
            overflowY: 'auto',
            boxShadow: '0 10px 24px rgba(15,23,42,0.14)',
          }}
        >
          {items.map((item) => (
            <button
              key={item.placeId}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange(item.displayName);
                setItems([]);
                setOpen(false);
              }}
              onClick={() => {
                onChange(item.displayName);
                setItems([]);
                setOpen(false);
              }}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '9px 12px',
                border: 'none',
                borderBottom: '1px solid #f1f5f9',
                background: '#fff',
                color: '#0f172a',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              {item.displayName}
              {typeof item.distanceKm === 'number' && item.distanceKm > 0 ? ` (${item.distanceKm.toFixed(1)} km)` : ''}
            </button>
          ))}
          <div style={{ padding: '6px 12px', fontSize: 10.5, color: '#64748b', background: '#f8fafc', borderTop: '1px solid #e2e8f0' }}>
            Tip: For unlisted private offices, paste a Google Maps link or lat, lng directly.
          </div>
        </div>
      )}
    </div>
  );
};
