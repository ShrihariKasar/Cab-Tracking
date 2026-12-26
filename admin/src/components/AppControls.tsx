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
