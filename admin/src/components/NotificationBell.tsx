import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BellRing,
  Car,
  CheckCheck,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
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

interface IncomingCard extends NotifItem {
  _localKey: string;
  _expiresAt: number;
}

const DEFAULT_TITLE = 'FleetPulse — Live Mobility & Fleet Dispatch';

function getNotifVisual(n: Pick<NotifItem, 'title' | 'message' | 'kind'>) {
  const hay = `${n.title} ${n.message}`.toLowerCase();
  if (hay.includes('sos') || hay.includes('emergency')) {
    return {
      accent: '#EF4444',
      softBg: 'rgba(239, 68, 68, 0.13)',
      border: 'rgba(239, 68, 68, 0.32)',
      tag: 'SOS ALERT',
      Icon: ShieldAlert,
    };
  }
  if (n.kind === 'error' || hay.includes('cancel') || hay.includes('not coming') || hay.includes('no show') || hay.includes('reject')) {
    return {
      accent: '#EF4444',
      softBg: 'rgba(239, 68, 68, 0.11)',
      border: 'rgba(239, 68, 68, 0.28)',
      tag: 'CANCELLATION',
      Icon: AlertTriangle,
    };
  }
  if (n.kind === 'warning' || hay.includes('reschedul') || hay.includes('delay') || hay.includes('pending')) {
    return {
      accent: '#F59E0B',
      softBg: 'rgba(245, 158, 11, 0.13)',
      border: 'rgba(245, 158, 11, 0.30)',
      tag: 'SCHEDULE UPDATE',
      Icon: Clock,
    };
  }
  if (hay.includes('ride request') || hay.includes('assign') || hay.includes('trip') || hay.includes('driver')) {
    return {
      accent: '#10B981',
      softBg: 'rgba(16, 185, 129, 0.13)',
      border: 'rgba(16, 185, 129, 0.30)',
      tag: 'RIDE DISPATCH',
      Icon: Car,
    };
  }
  if (n.kind === 'success' || hay.includes('coming') || hay.includes('complete') || hay.includes('verif')) {
    return {
      accent: '#10B981',
      softBg: 'rgba(16, 185, 129, 0.13)',
      border: 'rgba(16, 185, 129, 0.30)',
      tag: 'CONFIRMED',
      Icon: CheckCircle2,
    };
  }
  return {
    accent: '#3B82F6',
    softBg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(59, 130, 246, 0.28)',
    tag: 'NOTIFICATION',
    Icon: BellRing,
  };
}

function formatRelTime(iso?: string): string {
  if (!iso) return 'Just now';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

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
  const [incomingCards, setIncomingCards] = useState<IncomingCard[]>([]);
  const [hoveredCardKey, setHoveredCardKey] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const pushIncomingCard = (n: NotifItem) => {
    const card: IncomingCard = {
      ...n,
      _localKey: `${n.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      _expiresAt: Date.now() + 8000,
    };
    setIncomingCards((prev) => [card, ...prev].slice(0, 4));
  };

  const dismissIncomingCard = (localKey: string) => {
    setIncomingCards((prev) => prev.filter((c) => c._localKey !== localKey));
  };

  useEffect(() => {
    if (incomingCards.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setIncomingCards((prev) =>
        prev.filter((c) => c._localKey === hoveredCardKey || c._expiresAt > now)
      );
    }, 400);
    return () => window.clearInterval(timer);
  }, [incomingCards.length, hoveredCardKey]);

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
        const fresh: NotifItem[] = [];
        list.forEach((n) => {
          if (n?.id && !seenIdsRef.current.has(n.id)) {
            seenIdsRef.current.add(n.id);
            if (!n.isRead) fresh.push(n);
          }
        });
        if (fresh.length > 0) {
          fresh.slice(0, 3).forEach((n) => {
            pushIncomingCard(n);
            if (getNotificationPermission() === 'granted') {
              showWebNotification(n.title, n.message, n.id, window.location.pathname);
            }
          });
          playAlertChime();
        }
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
    window.addEventListener('fp:dispatch-updated', onDispatch);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('fp:dispatch-updated', onDispatch);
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

  const markRead = async (payload: { id?: string; all?: boolean; clear?: boolean }) => {
    if (readOnly) return;
    const tok = localStorage.getItem(tokenKey);
    if (!tok) return;
    try {
      await axios.patch('/api/notifications/read', payload, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (payload.clear) {
        setItems([]);
        setUnread(0);
        setIncomingCards([]);
        toast('Notifications cleared');
      } else {
        loadNotifs();
      }
    } catch {
      // ignore
    }
  };

  const visibleItems = items;

  const bottomRightPortal =
    typeof document !== 'undefined' && incomingCards.length > 0
      ? createPortal(
          <div
            aria-live="polite"
            style={{
              position: 'fixed',
              bottom: 20,
              right: 20,
              zIndex: 2600,
              display: 'flex',
              flexDirection: 'column-reverse',
              gap: 10,
              width: 372,
              maxWidth: 'calc(100vw - 28px)',
              pointerEvents: 'none',
            }}
          >
            {incomingCards.map((card) => {
              const vis = getNotifVisual(card);
              const IconComp = vis.Icon;
              const isLocalPreview = card.id.startsWith('local-');
              return (
                <div
                  key={card._localKey}
                  className="fp-notif-toast-card"
                  onMouseEnter={() => setHoveredCardKey(card._localKey)}
                  onMouseLeave={() => {
                    setHoveredCardKey(null);
                    setIncomingCards((prev) =>
                      prev.map((c) =>
                        c._localKey === card._localKey
                          ? { ...c, _expiresAt: Math.max(c._expiresAt, Date.now() + 2500) }
                          : c
                      )
                    );
                  }}
                  style={{
                    pointerEvents: 'auto',
                    position: 'relative',
                    overflow: 'hidden',
                    borderRadius: 16,
                    background: 'var(--fp-surface, #ffffff)',
                    border: `1px solid ${vis.border}`,
                    boxShadow: '0 18px 42px rgba(15, 23, 42, 0.18), 0 4px 12px rgba(15, 23, 42, 0.08)',
                    cursor: onSelectNotification && !isLocalPreview ? 'pointer' : 'default',
                  }}
                  onClick={() => {
                    if (!isLocalPreview && !card.isRead && !readOnly) {
                      markRead({ id: card.id });
                    }
                    if (!isLocalPreview && onSelectNotification) {
                      onSelectNotification(card);
                    }
                    dismissIncomingCard(card._localKey);
                  }}
                >
                  {/* Left semantic accent bar */}
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: 4,
                      background: vis.accent,
                    }}
                  />

                  <div style={{ padding: '13px 14px 14px 16px', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 12,
                        background: vis.softBg,
                        color: vis.accent,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        border: `1px solid ${vis.border}`,
                      }}
                    >
                      <IconComp size={18} strokeWidth={2.2} />
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 800,
                            letterSpacing: 0.6,
                            color: vis.accent,
                            background: vis.softBg,
                            padding: '2px 7px',
                            borderRadius: 999,
                            textTransform: 'uppercase',
                          }}
                        >
                          {vis.tag}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 10.5, fontWeight: 600, color: '#94a3b8' }}>
                            {formatRelTime(card.createdAt)}
                          </span>
                          <button
                            type="button"
                            aria-label="Dismiss notification"
                            onClick={(e) => {
                              e.stopPropagation();
                              dismissIncomingCard(card._localKey);
                            }}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: '#94a3b8',
                              cursor: 'pointer',
                              padding: 2,
                              display: 'inline-flex',
                              borderRadius: 6,
                            }}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>

                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 800,
                          color: 'var(--fp-text, #0f172a)',
                          marginTop: 5,
                          lineHeight: 1.25,
                        }}
                      >
                        {card.title}
                      </div>
                      <div
                        style={{
                          fontSize: 12.25,
                          color: 'var(--fp-muted, #475569)',
                          marginTop: 3,
                          lineHeight: 1.4,
                          wordBreak: 'break-word',
                        }}
                      >
                        {card.message}
                      </div>

                      {onSelectNotification && !isLocalPreview && (
                        <div
                          style={{
                            marginTop: 8,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: vis.accent,
                          }}
                        >
                          Open section <ArrowRight size={12} />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Animated auto-dismiss progress bar */}
                  <div
                    style={{
                      height: 3,
                      width: '100%',
                      background: 'rgba(148, 163, 184, 0.16)',
                    }}
                  >
                    <div
                      className="fp-notif-progress"
                      style={{
                        height: '100%',
                        width: '100%',
                        background: vis.accent,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>,
          document.body
        )
      : null;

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
          background: unread > 0 ? 'rgba(16,185,129,0.16)' : 'rgba(255,255,255,0.08)',
          color: '#f8fafc',
          border: unread > 0 ? '1px solid rgba(16,185,129,0.45)' : '1px solid rgba(255,255,255,0.16)',
          borderRadius: 10,
          padding: '6px 9px',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {unread > 0 ? <BellRing size={15} color="#34D399" /> : <Bell size={15} />}
        {unread > 0 && (
          <span
            style={{
              position: 'absolute',
              top: -5,
              right: -5,
              minWidth: 17,
              height: 17,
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
            top: 'calc(100% + 10px)',
            right: 0,
            width: 376,
            maxWidth: 'calc(100vw - 24px)',
            maxHeight: 520,
            display: 'flex',
            flexDirection: 'column',
            zIndex: 2300,
            overflow: 'hidden',
            padding: 0,
            borderRadius: 18,
            boxShadow: '0 22px 48px rgba(15, 23, 42, 0.22)',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '14px 16px 12px',
              borderBottom: '1px solid var(--fp-border, #e2e8f0)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 15, fontWeight: 800, color: 'var(--fp-text, #0f172a)' }}>
                Notifications
              </strong>
              {unread > 0 && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(16,185,129,0.14)',
                    color: '#059669',
                  }}
                >
                  {unread} new
                </span>
              )}
            </div>
            {!readOnly && (unread > 0 || items.length > 0) && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={() => markRead({ all: true })}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#10B981',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '3px 6px',
                      borderRadius: 7,
                    }}
                  >
                    <CheckCheck size={14} />
                    Mark all read
                  </button>
                )}
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => markRead({ clear: true })}
                    style={{
                      background: 'rgba(239,68,68,0.08)',
                      border: '1px solid rgba(239,68,68,0.25)',
                      color: '#DC2626',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '4px 9px',
                      borderRadius: 8,
                    }}
                  >
                    <Trash2 size={12} />
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Notification Cards List */}
          <div style={{ overflowY: 'auto', maxHeight: 420, padding: '10px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {visibleItems.length === 0 ? (
              <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--fp-muted, #64748b)' }}>
                <Bell size={26} style={{ opacity: 0.35, marginBottom: 8 }} />
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--fp-text, #0f172a)' }}>
                  No notifications yet
                </div>
                <div style={{ fontSize: 12, marginTop: 3 }}>
                  Ride requests, assignments, and alerts will appear here.
                </div>
              </div>
            ) : (
              visibleItems.map((n) => {
                const vis = getNotifVisual(n);
                const IconComp = vis.Icon;
                const unreadRow = !n.isRead;
                return (
                  <button
                    key={n.id}
                    type="button"
                    className="fp-notif-item-card"
                    onClick={() => {
                      if (unreadRow && !readOnly) markRead({ id: n.id });
                      if (onSelectNotification) {
                        onSelectNotification(n);
                        setOpen(false);
                      }
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '11px 12px',
                      borderRadius: 13,
                      border: `1px solid ${unreadRow ? vis.border : 'var(--fp-border, #e2e8f0)'}`,
                      borderLeft: `3.5px solid ${unreadRow ? vis.accent : 'transparent'}`,
                      background: unreadRow ? vis.softBg : 'var(--fp-surface, #ffffff)',
                      cursor: onSelectNotification || (!readOnly && unreadRow) ? 'pointer' : 'default',
                      display: 'flex',
                      gap: 11,
                      alignItems: 'flex-start',
                    }}
                  >
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        background: unreadRow ? 'var(--fp-surface, #ffffff)' : vis.softBg,
                        color: vis.accent,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        border: `1px solid ${vis.border}`,
                      }}
                    >
                      <IconComp size={16} strokeWidth={2.2} />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            fontSize: 9.5,
                            fontWeight: 800,
                            letterSpacing: 0.5,
                            color: vis.accent,
                            textTransform: 'uppercase',
                          }}
                        >
                          {vis.tag}
                        </span>
                        <span style={{ fontSize: 10.5, fontWeight: 600, color: '#94a3b8', whiteSpace: 'nowrap' }}>
                          {formatRelTime(n.createdAt)}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: unreadRow ? 800 : 700,
                          color: 'var(--fp-text, #0f172a)',
                          marginTop: 2,
                          lineHeight: 1.25,
                        }}
                      >
                        {n.title}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--fp-muted, #475569)',
                          marginTop: 3,
                          lineHeight: 1.38,
                          wordBreak: 'break-word',
                        }}
                      >
                        {n.message}
                      </div>
                      {onSelectNotification && (
                        <div
                          style={{
                            marginTop: 6,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            fontWeight: 700,
                            color: vis.accent,
                          }}
                        >
                          View details <ArrowRight size={11} />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {bottomRightPortal}
    </div>
  );
};
