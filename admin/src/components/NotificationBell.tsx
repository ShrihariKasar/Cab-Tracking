import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Bell, BellRing, CheckCheck, X } from 'lucide-react';
import { toast } from './AppControls';
import {
  WebNotifPermission,
  ensureServiceWorker,
  getNotificationPermission,
  playAlertChime,
  requestWebNotificationPermission,
  showWebNotification,
} from '../utils/webNotifications';

export interface NotifItem {
  id: string;
  title: string;
  message: string;
  kind: string;
  isRead: number;
  createdAt: string;
}

const DEFAULT_TITLE = 'FleetPulse — Live Mobility & Fleet Dispatch';

export const EnableWebAlertsBanner: React.FC = () => {
  const [perm, setPerm] = useState<WebNotifPermission>(() => getNotificationPermission());
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('fp_alerts_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    ensureServiceWorker();
    const onPerm = (e: Event) => {
      const next = (e as CustomEvent<WebNotifPermission>).detail;
      setPerm(next || getNotificationPermission());
    };
    window.addEventListener('fp:notif-permission', onPerm);
    return () => window.removeEventListener('fp:notif-permission', onPerm);
  }, []);

  if (dismissed || perm !== 'default') return null;

  const handleEnable = async () => {
    const result = await requestWebNotificationPermission();
    setPerm(result);
    if (result === 'granted') {
      await showWebNotification(
        'FleetPulse Alerts Enabled',
        'You will now receive instant ride alerts on this device.',
        'fp-alerts-enabled',
        window.location.pathname
      );
      toast('Desktop & mobile browser alerts enabled!');
    } else if (result === 'denied') {
      toast('Notifications blocked in browser settings', 'info');
    }
  };

  return (
    <div
      style={{
        background: 'rgba(16,185,129,0.12)',
        borderBottom: '1px solid rgba(16,185,129,0.32)',
        padding: '9px 18px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12.5, fontWeight: 700, color: 'var(--fp-text, #0f172a)' }}>
        <BellRing size={16} color="#10B981" />
        <span>Enable desktop &amp; mobile browser notifications for instant ride requests and alerts.</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          onClick={handleEnable}
          style={{
            background: '#10B981',
            color: '#052E16',
            border: 'none',
            borderRadius: 9,
            padding: '6px 13px',
            fontSize: 12,
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          Enable Alerts
        </button>
        <button
          type="button"
          aria-label="Dismiss alert banner"
          onClick={() => {
            setDismissed(true);
            try {
              sessionStorage.setItem('fp_alerts_banner_dismissed', '1');
            } catch {
              // ignore
            }
          }}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--fp-muted, #64748b)',
            cursor: 'pointer',
            padding: 4,
            display: 'inline-flex',
          }}
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
};

export const NotificationBell: React.FC<{
  tokenKey: 'fp_cust_token' | 'fp_driver_token' | 'fp_admin_token';
  readOnly?: boolean;
  onSelectNotification?: (n: NotifItem) => void;
}> = ({ tokenKey, readOnly = false, onSelectNotification }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotifItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [perm, setPerm] = useState<WebNotifPermission>(() => getNotificationPermission());
  const wrapRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const loadNotifs = async () => {
    const tok = localStorage.getItem(tokenKey);
    if (!tok) return;
    try {
      const res = await axios.get('/api/notifications', {
        headers: { Authorization: `Bearer ${tok}` },
      });
      const d = res.data?.data || {};
      const list: NotifItem[] = Array.isArray(d.items) ? d.items : [];
      const unreadCount = Number(d.unreadCount || 0);

      if (!initializedRef.current) {
        list.forEach((n) => {
          if (n?.id) seenIdsRef.current.add(n.id);
        });
        initializedRef.current = true;
      } else {
        list.forEach((n) => {
          if (n?.id && !seenIdsRef.current.has(n.id)) {
            seenIdsRef.current.add(n.id);
            if (!n.isRead) {
              const kind = n.kind === 'error' ? 'error' : n.kind === 'warning' ? 'info' : 'success';
              toast(`${n.title}: ${n.message}`, kind);
              if (getNotificationPermission() === 'granted') {
                showWebNotification(n.title, n.message, n.id, window.location.pathname);
                playAlertChime();
              }
            }
          }
        });
      }

      setItems(list);
      setUnread(unreadCount);
    } catch {
      // ignore transient poll errors
    }
  };

  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) ${DEFAULT_TITLE}` : DEFAULT_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [unread]);

  useEffect(() => {
    ensureServiceWorker();
    loadNotifs();
    const id = window.setInterval(loadNotifs, 6000);
    const onDispatch = () => {
      loadNotifs();
    };
    const onPerm = (e: Event) => {
      const next = (e as CustomEvent<WebNotifPermission>).detail;
      setPerm(next || getNotificationPermission());
    };
    window.addEventListener('fp:dispatch-updated', onDispatch);
    window.addEventListener('fp:notif-permission', onPerm);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('fp:dispatch-updated', onDispatch);
      window.removeEventListener('fp:notif-permission', onPerm);
    };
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

  const handleEnableAlerts = async () => {
    const res = await requestWebNotificationPermission();
    setPerm(res);
    if (res === 'granted') {
      await showWebNotification(
        'FleetPulse Alerts Enabled',
        'Desktop and mobile browser alerts are active.',
        'fp-alerts-test',
        window.location.pathname
      );
      toast('Browser alerts enabled!');
    } else if (res === 'denied') {
      toast('Notifications blocked in browser settings', 'info');
    }
  };

  const handleTestAlert = async () => {
    const ok = await showWebNotification(
      'FleetPulse Test Alert',
      'Web notifications are working on this device.',
      `fp-test-${Date.now()}`,
      window.location.pathname
    );
    playAlertChime();
    if (ok) toast('Test notification sent!');
    else toast('Allow notifications in browser settings to test.', 'info');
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
          setPerm(getNotificationPermission());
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
            width: 330,
            maxWidth: 'calc(100vw - 24px)',
            maxHeight: 440,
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

          {/* Browser Alerts Status Bar */}
          <div
            style={{
              padding: '8px 14px',
              borderBottom: '1px solid var(--fp-border, #e2e8f0)',
              background: perm === 'granted' ? 'rgba(16,185,129,0.08)' : 'var(--fp-surface-2, #f8fafc)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              fontSize: 11.5,
            }}
          >
            {perm === 'granted' ? (
              <>
                <span style={{ color: '#059669', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <BellRing size={13} />
                  Browser Alerts ON
                </span>
                <button
                  type="button"
                  onClick={handleTestAlert}
                  style={{
                    background: 'transparent',
                    border: '1px solid rgba(16,185,129,0.45)',
                    color: '#059669',
                    borderRadius: 7,
                    padding: '3px 8px',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Test
                </button>
              </>
            ) : perm === 'denied' ? (
              <span style={{ color: '#D97706', fontWeight: 600 }}>
                Blocked in browser settings — allow notifications for this site to enable.
              </span>
            ) : perm === 'unsupported' ? (
              <span style={{ color: 'var(--fp-muted, #64748b)' }}>
                Browser alerts unsupported (on iOS, Add to Home Screen first).
              </span>
            ) : (
              <button
                type="button"
                onClick={handleEnableAlerts}
                style={{
                  width: '100%',
                  background: '#10B981',
                  color: '#052E16',
                  border: 'none',
                  borderRadius: 8,
                  padding: '6px 10px',
                  fontSize: 11.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Enable Desktop &amp; Mobile Browser Alerts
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
                    if (!n.isRead && !readOnly) markRead({ id: n.id });
                    if (onSelectNotification) {
                      onSelectNotification(n);
                      setOpen(false);
                    }
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 14px',
                    border: 'none',
                    borderBottom: '1px solid var(--fp-border, #f1f5f9)',
                    background: n.isRead ? 'transparent' : 'rgba(16,185,129,0.08)',
                    cursor: onSelectNotification || (!readOnly && !n.isRead) ? 'pointer' : 'default',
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
