import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Bell, CheckCheck } from 'lucide-react';

interface NotifItem {
  id: string;
  title: string;
  message: string;
  kind: string;
  isRead: number;
  createdAt: string;
}

export const NotificationBell: React.FC<{
  tokenKey: 'fp_cust_token' | 'fp_driver_token' | 'fp_admin_token';
  readOnly?: boolean;
}> = ({ tokenKey, readOnly = false }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotifItem[]>([]);
  const [unread, setUnread] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const loadNotifs = async () => {
    const tok = localStorage.getItem(tokenKey);
    if (!tok) return;
    try {
      const res = await axios.get('/api/notifications', {
        headers: { Authorization: `Bearer ${tok}` },
      });
      const d = res.data?.data || {};
      setItems(Array.isArray(d.items) ? d.items : []);
      setUnread(Number(d.unreadCount || 0));
    } catch {
      // ignore transient poll errors
    }
  };

  useEffect(() => {
    loadNotifs();
    const id = window.setInterval(loadNotifs, 6000);
    return () => window.clearInterval(id);
  }, [tokenKey]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const markRead = async (payload: { id?: string; all?: boolean }) => {
    if (readOnly) return;
    const tok = localStorage.getItem(tokenKey);
    if (!tok) return;
    try {
      await axios.patch('/api/notifications/read', payload, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      loadNotifs();
    } catch {
      // ignore
    }
  };

  const dotColor = (kind: string) => {
    if (kind === 'error') return '#EF4444';
    if (kind === 'warning') return '#F59E0B';
    if (kind === 'success') return '#10B981';
    return '#3B82F6';
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) loadNotifs();
        }}
        aria-label="Notifications"
        title="Notifications"
        style={{
          position: 'relative',
          background: 'rgba(255,255,255,0.08)',
          color: '#f8fafc',
          border: '1px solid rgba(255,255,255,0.16)',
          borderRadius: 10,
          padding: '6px 9px',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Bell size={15} />
        {unread > 0 && (
          <span
            style={{
              position: 'absolute',
              top: -5,
              right: -5,
              minWidth: 16,
              height: 16,
              padding: '0 4px',
              borderRadius: 999,
              background: '#EF4444',
              color: '#fff',
              fontSize: 10,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1.5px solid #090D16',
            }}
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          className="fp-floating-card"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            width: 320,
            maxWidth: 'calc(100vw - 24px)',
            maxHeight: 380,
            display: 'flex',
            flexDirection: 'column',
            zIndex: 2300,
            overflow: 'hidden',
            padding: 0,
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              borderBottom: '1px solid var(--fp-border, #e2e8f0)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <strong style={{ fontSize: 14, color: 'var(--fp-text, #0f172a)' }}>
              Notifications {unread > 0 ? `(${unread})` : ''}
            </strong>
            {!readOnly && unread > 0 && (
              <button
                type="button"
                onClick={() => markRead({ all: true })}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#10B981',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: 0,
                }}
              >
                <CheckCheck size={14} />
                Mark all read
              </button>
            )}
          </div>

          <div style={{ overflowY: 'auto', maxHeight: 320 }}>
            {items.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', fontSize: 12.5, color: 'var(--fp-muted, #64748b)' }}>
                No notifications yet.
              </div>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (!n.isRead) markRead({ id: n.id });
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 14px',
                    border: 'none',
                    borderBottom: '1px solid var(--fp-border, #f1f5f9)',
                    background: n.isRead ? 'transparent' : 'rgba(16,185,129,0.08)',
                    cursor: !readOnly && !n.isRead ? 'pointer' : 'default',
                    display: 'flex',
                    gap: 10,
                    alignItems: 'flex-start',
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: n.isRead ? '#94a3b8' : dotColor(n.kind),
                      marginTop: 5,
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12.5, fontWeight: n.isRead ? 600 : 800, color: 'var(--fp-text, #0f172a)' }}>
                      {n.title}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)', marginTop: 2, lineHeight: 1.35 }}>
                      {n.message}
                    </div>
                    <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 4 }}>
                      {n.createdAt ? new Date(n.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
