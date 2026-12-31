import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppIcon } from './AppIcon';
import { Theme } from '../config/theme';
import { api } from '../services/api';
import { socketManager } from '../services/socket';
import {
  requestSystemNotificationPermission,
  showSystemNotification,
} from '../services/localNotifications';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  kind?: string;
  isRead?: number | boolean;
  createdAt?: string;
}

export function useNotifications(pollMs = 8000) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const res = await api.get('/notifications');
      const data = res.data?.data || {};
      const list = Array.isArray(data.items) ? data.items : [];
      if (!initializedRef.current) {
        list.forEach((n: NotificationItem) => {
          if (n?.id) seenIdsRef.current.add(n.id);
        });
        initializedRef.current = true;
      } else {
        list.forEach((n: NotificationItem) => {
          if (n?.id && !seenIdsRef.current.has(n.id)) {
            seenIdsRef.current.add(n.id);
            if (!n.isRead) {
              showSystemNotification(n.title, n.message, n.id);
            }
          }
        });
      }
      setItems(list);
      setUnreadCount(typeof data.unreadCount === 'number' ? data.unreadCount : list.filter((n: NotificationItem) => !n.isRead).length);
    } catch {
      // ignore transient polling errors
    }
  }, []);

  useEffect(() => {
    requestSystemNotificationPermission();
    load();
    const id = setInterval(load, pollMs);
    let activeSock: any = null;
    const onRealtimeNotif = () => {
      load();
    };
    socketManager.connect().then((s) => {
      if (s) {
        activeSock = s;
        s.on?.('notification:new', onRealtimeNotif);
      }
    }).catch(() => {});
    return () => {
      clearInterval(id);
      activeSock?.off?.('notification:new', onRealtimeNotif);
    };
  }, [load, pollMs]);

  const markAllRead = useCallback(async () => {
    setLoading(true);
    try {
      await api.patch('/notifications/read', { all: true });
      setItems((prev) => prev.map((it) => ({ ...it, isRead: 1 })));
      setUnreadCount(0);
    } catch {
      // ignore errors
    } finally {
      setLoading(false);
    }
  }, []);

  const markOneRead = useCallback(async (id: string) => {
    try {
      await api.patch('/notifications/read', { id });
      setItems((prev) => {
        const next = prev.map((it) => (it.id === id ? { ...it, isRead: 1 } : it));
        setUnreadCount(next.filter((it) => !it.isRead).length);
        return next;
      });
    } catch {
      // ignore errors
    }
  }, []);

  const toggleOpen = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next) load();
      return next;
    });
  }, [load]);

  return { items, unreadCount, open, setOpen, toggleOpen, loading, load, markAllRead, markOneRead };
}

export const NotificationBellButton: React.FC<{
  unreadCount: number;
  onPress: () => void;
  variant?: 'glass' | 'light';
}> = ({ unreadCount, onPress, variant = 'glass' }) => (
  <TouchableOpacity
    activeOpacity={0.85}
    onPress={onPress}
    accessibilityLabel="Notifications"
    style={[styles.bellBtn, variant === 'light' && styles.bellBtnLight]}
  >
    <AppIcon name="bell" size={17} color={variant === 'light' ? Theme.colors.text : '#FFFFFF'} />
    {unreadCount > 0 && (
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
      </View>
    )}
  </TouchableOpacity>
);

export const NotificationOverlay: React.FC<{
  visible: boolean;
  items: NotificationItem[];
  unreadCount: number;
  loading?: boolean;
  onClose: () => void;
  onMarkAllRead: () => void;
  onMarkOneRead: (id: string) => void;
}> = ({ visible, items, unreadCount, loading, onClose, onMarkAllRead, onMarkOneRead }) => {
  if (!visible) return null;

  const fmtTime = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <View style={styles.backdrop}>
      <View style={[styles.sheet, Theme.shadow.floating]}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <AppIcon name="bell" size={18} color={Theme.colors.primary} />
            <Text style={styles.title}>Notifications</Text>
            {unreadCount > 0 && (
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{unreadCount} new</Text>
              </View>
            )}
          </View>
          <View style={styles.headerActions}>
            {unreadCount > 0 && (
              <TouchableOpacity disabled={loading} onPress={onMarkAllRead} style={styles.markAllBtn}>
                <Text style={styles.markAllText}>Mark all read</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close notifications" style={styles.closeBtn}>
              <AppIcon name="x" size={18} color={Theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {items.length === 0 ? (
            <View style={styles.emptyWrap}>
              <AppIcon name="bell" size={28} color={Theme.colors.textMuted} />
              <Text style={styles.emptyTitle}>All caught up</Text>
              <Text style={styles.emptySub}>Ride assignments, reschedules, and trip alerts appear here.</Text>
            </View>
          ) : (
            items.map((item) => {
              const unread = !item.isRead;
              return (
                <TouchableOpacity
                  key={item.id}
                  activeOpacity={0.8}
                  onPress={() => unread && onMarkOneRead(item.id)}
                  style={[styles.itemCard, unread && styles.itemCardUnread]}
                >
                  <View style={styles.itemTop}>
                    <View style={styles.itemTitleRow}>
                      {unread && <View style={styles.unreadDot} />}
                      <Text style={styles.itemTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                    </View>
                    <Text style={styles.itemTime}>{fmtTime(item.createdAt)}</Text>
                  </View>
                  <Text style={styles.itemMsg}>{item.message}</Text>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  bellBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(15,23,42,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBtnLight: {
    backgroundColor: Theme.colors.surfaceMuted,
    borderColor: Theme.colors.border,
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  badgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(9,13,22,0.58)',
    justifyContent: 'center',
    padding: 16,
    zIndex: 60,
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    maxHeight: '78%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.border,
    gap: 8,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 16, fontWeight: '800', color: Theme.colors.text },
  countPill: {
    backgroundColor: 'rgba(16,185,129,0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  countPillText: { fontSize: 10, fontWeight: '800', color: '#059669' },
  markAllBtn: {
    backgroundColor: Theme.colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  markAllText: { fontSize: 11, fontWeight: '700', color: Theme.colors.text },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Theme.colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { maxHeight: 420 },
  listContent: { padding: 14, gap: 10 },
  emptyWrap: { alignItems: 'center', paddingVertical: 32, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  emptySub: { fontSize: 12, color: Theme.colors.textMuted, textAlign: 'center', maxWidth: 240 },
  itemCard: {
    backgroundColor: Theme.colors.background,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    gap: 4,
  },
  itemCardUnread: {
    backgroundColor: 'rgba(16,185,129,0.06)',
    borderColor: 'rgba(16,185,129,0.35)',
  },
  itemTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  itemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  unreadDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#10B981' },
  itemTitle: { fontSize: 13, fontWeight: '800', color: Theme.colors.text, flexShrink: 1 },
  itemTime: { fontSize: 10, fontWeight: '600', color: Theme.colors.textMuted },
  itemMsg: { fontSize: 12, color: Theme.colors.textSecondary, lineHeight: 17 },
});
