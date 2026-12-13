export type NotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as NotificationPermissionState;
}

export async function requestPushNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result as NotificationPermissionState;
  } catch {
    return 'denied';
  }
}

export async function triggerDevicePushAlert(params: {
  title: string;
  body: string;
  tag?: string;
}): Promise<void> {
  // 1. Vibration feedback on supported mobile devices
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([220, 100, 220, 100, 220]);
    } catch {
      // Ignore vibration block if user hasn't interacted yet
    }
  }

  // 2. Web Notification API (prefer ServiceWorkerRegistration for Android PWA support)
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    const options: NotificationOptions = {
      body: params.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: params.tag || 'mivtsaim-alert',
      requireInteraction: true,
    };

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.showNotification(params.title, options);
          return;
        }
      }
      new Notification(params.title, options);
    } catch {
      // Fallback safely if browser restricts notification constructor
    }
  }
}
