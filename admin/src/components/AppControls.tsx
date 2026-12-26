import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export function toast(msg: string, kind: 'success' | 'error' | 'info' = 'success') {
  window.dispatchEvent(new CustomEvent('fp-toast', { detail: { id: Date.now() + Math.random(), msg, kind } }));
}

export const ToastHost: React.FC = () => {
  const [items, setItems] = useState<Array<{ id: number; msg: string; kind: string }>>([]);

  useEffect(() => {
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail?.msg) return;
      setItems((prev) => [...prev.slice(-3), detail]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== detail.id));
      }, 3000);
    };
    window.addEventListener('fp-toast', onToast);
    return () => window.removeEventListener('fp-toast', onToast);
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="fp-toast-wrap">
      {items.map((t) => (
        <div
          key={t.id}
          className="fp-toast"
          style={{
            background: t.kind === 'error' ? '#991b1b' : t.kind === 'info' ? '#1e293b' : '#065f46',
            borderColor: t.kind === 'error' ? '#ef4444' : t.kind === 'info' ? '#475569' : '#10b981',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span style={{ flex: 1 }}>{t.msg}</span>
          <button
            type="button"
            onClick={() => setItems((prev) => prev.filter((x) => x.id !== t.id))}
            aria-label="Close notification"
            style={{
              background: 'rgba(255,255,255,0.18)',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '2px 8px',
              fontSize: 14,
              fontWeight: 800,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
};

export const ThemeToggle: React.FC = () => {
  const [dark, setDark] = useState<boolean>(() => localStorage.getItem('fp_theme') === 'dark');

  useEffect(() => {
    document.body.classList.toggle('fp-dark', dark);
    localStorage.setItem('fp_theme', dark ? 'dark' : 'light');
  }, [dark]);

  return (
    <button
      type="button"
      onClick={() => setDark((d) => !d)}
      title={dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      aria-label="Toggle dark/light mode"
      style={{
        background: '#1e293b',
        color: '#f8fafc',
        border: '1px solid #334155',
        borderRadius: 6,
        padding: '6px 9px',
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {dark ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
};

export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export const fileToWebPDataUrl = (file: File, quality = 0.82): Promise<string> =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/webp', quality));
        } else {
          resolve(String(reader.result || ''));
        }
      };
      img.onerror = () => resolve(String(reader.result || ''));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

export const SkeletonBlock: React.FC<{ height?: number; borderRadius?: number }> = ({ height = 64, borderRadius = 12 }) => (
  <div
    className="fp-skeleton"
    style={{
      width: '100%',
      height,
      borderRadius,
      background: 'linear-gradient(90deg, rgba(148,163,184,0.16) 25%, rgba(148,163,184,0.28) 50%, rgba(148,163,184,0.16) 75%)',
      backgroundSize: '200% 100%',
    }}
  />
);

if (typeof document !== 'undefined' && !document.getElementById('fp-ux-anim-css')) {
  const st = document.createElement('style');
  st.id = 'fp-ux-anim-css';
  st.textContent = `
    @keyframes fpShimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
    @keyframes fpFadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
    .fp-skeleton { animation: fpShimmer 1.4s infinite linear; }
    .fp-admin-page { animation: fpFadeIn 0.18s ease-out; }
  `;
  document.head.appendChild(st);
}
