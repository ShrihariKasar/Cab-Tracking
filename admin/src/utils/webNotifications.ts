export type WebNotifPermission = NotificationPermission | 'unsupported';

let swPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): WebNotifPermission {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function ensureServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!swPromise) {
    swPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => reg)
      .catch(() => null);
  }
  return swPromise;
}

export async function requestWebNotificationPermission(): Promise<WebNotifPermission> {
  if (!isNotificationSupported()) return 'unsupported';
  await ensureServiceWorker();
  try {
    const result = await Notification.requestPermission();
    window.dispatchEvent(new CustomEvent('fp:notif-permission', { detail: result }));
    return result;
  } catch {
    return getNotificationPermission();
  }
}

export async function showWebNotification(
  title: string,
  body: string,
  tag?: string,
  url?: string
): Promise<boolean> {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }
  const targetUrl = url || window.location.pathname || '/monitor';
  const options: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body,
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    tag: tag || `fp-${Date.now()}`,
    renotify: true,
    vibrate: [120, 60, 120],
    data: { url: targetUrl },
  };
  try {
    const reg = await ensureServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    // Fallback to Notification constructor on desktop if SW is unavailable
  }
  try {
    const n = new Notification(title, {
      body,
      icon: '/favicon.ico',
      tag: options.tag,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function playAlertChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // Ignore autoplay restrictions
  }
}
