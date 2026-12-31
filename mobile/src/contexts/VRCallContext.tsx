import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Alert,
  PermissionsAndroid,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { AppIcon } from '../components/AppIcon';
import { ENV } from '../config/env';
import { Theme } from '../config/theme';
import { socketManager } from '../services/socket';

export interface StartVRCallArgs {
  targetRole: 'DRIVER' | 'CUSTOMER';
  targetId: string;
  targetName: string;
}

type CallPhase = 'CALLING' | 'RINGING' | 'INCOMING' | 'CONNECTING' | 'CONNECTED';

interface ActiveCallState {
  callId: string;
  direction: 'OUT' | 'IN';
  phase: CallPhase;
  peerRole: string;
  peerId: string;
  peerName: string;
  iceServers: any[];
  muted: boolean;
  mountEngine: boolean;
  startedAt?: number;
}

interface VRCallContextValue {
  startVRCall: (args: StartVRCallArgs) => void;
  activeCall: ActiveCallState | null;
}

const VRCallContext = createContext<VRCallContextValue>({
  startVRCall: () => {},
  activeCall: null,
});

export const useVRCall = (): VRCallContextValue => useContext(VRCallContext);

const DEFAULT_ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
  { urls: ['stun:stun.cloudflare.com:3478'] },
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
      'turns:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function stopVibrationSafe(): void {
  try {
    if (Vibration && typeof Vibration.cancel === 'function') {
      Vibration.cancel();
    }
  } catch {
    // ignore
  }
}

function startIncomingVibrationSafe(): void {
  try {
    if (Vibration && typeof Vibration.vibrate === 'function') {
      Vibration.vibrate([0, 400, 200, 400], true);
    }
  } catch {
    // ignore
  }
}

async function ensureAudioPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const perm = (PermissionsAndroid.PERMISSIONS as any).RECORD_AUDIO || 'android.permission.RECORD_AUDIO';
    const has = await PermissionsAndroid.check(perm);
    if (has) return true;
    const res = await PermissionsAndroid.request(perm, {
      title: 'Microphone Permission',
      message: 'FleetPulse needs microphone access for free encrypted in-app VR Voice Calls.',
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    });
    return res === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export const VRCallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [call, setCall] = useState<ActiveCallState | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const callRef = useRef<ActiveCallState | null>(null);
  const socketRef = useRef<any>(null);
  const webViewRef = useRef<WebView | null>(null);
  const engineReadyRef = useRef(false);
  const pendingCommandsRef = useRef<any[]>([]);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setCallSync = useCallback((updater: ActiveCallState | null | ((prev: ActiveCallState | null) => ActiveCallState | null)) => {
    setCall((prev) => {
      const next = typeof updater === 'function' ? (updater as (p: ActiveCallState | null) => ActiveCallState | null)(prev) : updater;
      callRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  const clearNoAnswerTimeout = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const clearConnectingTimeout = useCallback(() => {
    if (connectingTimeoutRef.current) {
      clearTimeout(connectingTimeoutRef.current);
      connectingTimeoutRef.current = null;
    }
  }, []);

  const sendToEngine = useCallback((cmd: any) => {
    if (!engineReadyRef.current || !webViewRef.current) {
      pendingCommandsRef.current.push(cmd);
      return;
    }
    const serialized = JSON.stringify(cmd).replace(/</g, '\\u003c');
    webViewRef.current.injectJavaScript(`window.__fpRtcCommand && window.__fpRtcCommand(${serialized}); true;`);
  }, []);

  const resetCall = useCallback(() => {
    stopVibrationSafe();
    clearNoAnswerTimeout();
    clearConnectingTimeout();
    try {
      if (engineReadyRef.current && webViewRef.current) {
        webViewRef.current.injectJavaScript(`window.__fpRtcCommand && window.__fpRtcCommand({type:'HANGUP'}); true;`);
      }
    } catch {
      // ignore
    }
    engineReadyRef.current = false;
    pendingCommandsRef.current = [];
    callRef.current = null;
    setCall(null);
    setElapsedSec(0);
  }, [clearNoAnswerTimeout, clearConnectingTimeout]);

  const startConnectingWatchdog = useCallback(
    (callId: string) => {
      clearConnectingTimeout();
      connectingTimeoutRef.current = setTimeout(() => {
        const cur = callRef.current;
        if (cur && cur.callId === callId && cur.phase === 'CONNECTING') {
          socketRef.current?.emit?.('call:end', { callId, reason: 'TIMEOUT' });
          resetCall();
          Alert.alert('VR Call Failed', 'Could not establish encrypted voice audio. Please check your internet and try again.');
        }
      }, 20000);
    },
    [clearConnectingTimeout, resetCall]
  );

  useEffect(() => {
    if (call?.phase !== 'CONNECTED' || !call.startedAt) {
      setElapsedSec(0);
      return;
    }
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - (call.startedAt || Date.now())) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [call?.phase, call?.startedAt]);

  useEffect(() => {
    let mounted = true;
    let activeSock: any = null;

    const onRinging = (p: any) => {
      setCallSync((prev) =>
        prev
          ? {
              ...prev,
              callId: p.callId,
              phase: 'RINGING',
              peerName: p.targetName || prev.peerName,
              iceServers: Array.isArray(p.iceServers) && p.iceServers.length ? p.iceServers : DEFAULT_ICE_SERVERS,
            }
          : prev
      );
    };

    const onIncoming = (p: any) => {
      if (callRef.current) {
        activeSock?.emit?.('call:reject', { callId: p.callId, reason: 'BUSY' });
        return;
      }
      engineReadyRef.current = false;
      pendingCommandsRef.current = [];
      setCallSync({
        callId: p.callId,
        direction: 'IN',
        phase: 'INCOMING',
        peerRole: p.callerRole || 'USER',
        peerId: p.callerId || '',
        peerName: p.callerName || 'FleetPulse Contact',
        iceServers: Array.isArray(p.iceServers) && p.iceServers.length ? p.iceServers : DEFAULT_ICE_SERVERS,
        muted: false,
        mountEngine: true,
      });
      startIncomingVibrationSafe();
    };

    const onAccepted = (p: any) => {
      const cur = callRef.current;
      if (!cur || cur.callId !== p.callId) return;
      clearNoAnswerTimeout();
      setCallSync((prev) => (prev ? { ...prev, phase: 'CONNECTING', mountEngine: true } : prev));
      startConnectingWatchdog(p.callId);
      sendToEngine({
        type: 'START_CALLER',
        callId: p.callId,
        iceServers: cur.iceServers?.length ? cur.iceServers : DEFAULT_ICE_SERVERS,
      });
    };

    const onOffer = (p: any) => {
      const cur = callRef.current;
      if (!cur || cur.callId !== p.callId || !p.sdp) return;
      setCallSync((prev) => (prev ? { ...prev, mountEngine: true } : prev));
      sendToEngine({
        type: 'START_CALLEE',
        callId: p.callId,
        iceServers: cur.iceServers?.length ? cur.iceServers : DEFAULT_ICE_SERVERS,
        offer: p.sdp,
      });
    };

    const onAnswer = (p: any) => {
      if (!p?.sdp) return;
      sendToEngine({ type: 'REMOTE_ANSWER', callId: p.callId, sdp: p.sdp });
    };

    const onIce = (p: any) => {
      if (!p?.candidate) return;
      sendToEngine({ type: 'REMOTE_ICE', callId: p.callId, candidate: p.candidate });
    };

    const onRejected = (p: any) => {
      const msg = p?.reason === 'BUSY' ? 'Recipient is busy on another call.' : 'Call was declined.';
      resetCall();
      Alert.alert('VR Call', msg);
    };

    const onUnavailable = (p: any) => {
      const msg = p?.message || 'Recipient is currently unavailable.';
      resetCall();
      Alert.alert('VR Call Unavailable', msg);
    };

    const onEnded = (p: any) => {
      const cur = callRef.current;
      if (!cur) return;
      if (p?.callId && cur.callId !== 'PENDING' && cur.callId !== p.callId) return;
      resetCall();
      if (p?.reason === 'DISCONNECTED') {
        Alert.alert('VR Call Ended', 'The other participant disconnected.');
      }
    };

    const onAnsweredElsewhere = (p: any) => {
      const cur = callRef.current;
      if (cur && cur.callId === p?.callId && cur.phase === 'INCOMING') {
        resetCall();
      }
    };

    const onError = (p: any) => {
      resetCall();
      Alert.alert('VR Call Failed', p?.message || 'Unable to place VR call.');
    };

    (async () => {
      activeSock = await socketManager.connect();
      if (!mounted || !activeSock) return;
      socketRef.current = activeSock;
      activeSock.on('call:ringing', onRinging);
      activeSock.on('call:incoming', onIncoming);
      activeSock.on('call:accepted', onAccepted);
      activeSock.on('call:offer', onOffer);
      activeSock.on('call:answer', onAnswer);
      activeSock.on('call:ice', onIce);
      activeSock.on('call:rejected', onRejected);
      activeSock.on('call:unavailable', onUnavailable);
      activeSock.on('call:ended', onEnded);
      activeSock.on('call:answered_elsewhere', onAnsweredElsewhere);
      activeSock.on('call:error', onError);
    })();

    return () => {
      mounted = false;
      clearNoAnswerTimeout();
      clearConnectingTimeout();
      stopVibrationSafe();
      if (activeSock) {
        activeSock.off('call:ringing', onRinging);
        activeSock.off('call:incoming', onIncoming);
        activeSock.off('call:accepted', onAccepted);
        activeSock.off('call:offer', onOffer);
        activeSock.off('call:answer', onAnswer);
        activeSock.off('call:ice', onIce);
        activeSock.off('call:rejected', onRejected);
        activeSock.off('call:unavailable', onUnavailable);
        activeSock.off('call:ended', onEnded);
        activeSock.off('call:answered_elsewhere', onAnsweredElsewhere);
        activeSock.off('call:error', onError);
      }
    };
  }, [clearNoAnswerTimeout, clearConnectingTimeout, resetCall, sendToEngine, setCallSync, startConnectingWatchdog]);

  const startVRCall = useCallback(
    async ({ targetRole, targetId, targetName }: StartVRCallArgs) => {
      if (!targetId || !targetRole) return;
      if (callRef.current) {
        Alert.alert('VR Call Active', 'You are already on a call.');
        return;
      }
      const granted = await ensureAudioPermission();
      if (!granted) {
        Alert.alert('Microphone Required', 'Please allow microphone access to place free encrypted VR Voice Calls.');
        return;
      }
      const sock = await socketManager.ensureConnected(6000);
      socketRef.current = sock;
      if (!sock || !sock.connected) {
        Alert.alert('Connection Issue', 'Unable to reach the live call server. Please check your internet and try again.');
        return;
      }

      engineReadyRef.current = false;
      pendingCommandsRef.current = [];
      setCallSync({
        callId: 'PENDING',
        direction: 'OUT',
        phase: 'CALLING',
        peerRole: targetRole,
        peerId: targetId,
        peerName: targetName,
        iceServers: DEFAULT_ICE_SERVERS,
        muted: false,
        mountEngine: true,
      });
      sock.emit('call:invite', { targetRole, targetId, targetName });
      clearNoAnswerTimeout();
      timeoutRef.current = setTimeout(() => {
        const cur = callRef.current;
        if (cur && (cur.phase === 'CALLING' || cur.phase === 'RINGING')) {
          if (cur.callId && cur.callId !== 'PENDING') {
            socketRef.current?.emit?.('call:end', { callId: cur.callId, reason: 'NO_ANSWER' });
          }
          resetCall();
          Alert.alert('No Answer', `${cur.peerName} did not answer the call.`);
        }
      }, 35000);
    },
    [clearNoAnswerTimeout, resetCall, setCallSync]
  );

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let msg: any = null;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (!msg?.type) return;

      if (msg.type === 'READY') {
        engineReadyRef.current = true;
        const queued = pendingCommandsRef.current.splice(0, pendingCommandsRef.current.length);
        for (const cmd of queued) {
          const serialized = JSON.stringify(cmd).replace(/</g, '\\u003c');
          webViewRef.current?.injectJavaScript(`window.__fpRtcCommand && window.__fpRtcCommand(${serialized}); true;`);
        }
        return;
      }

      const sock = socketRef.current;
      if (msg.type === 'OFFER') {
        sock?.emit?.('call:offer', { callId: msg.callId, sdp: msg.sdp });
      } else if (msg.type === 'ANSWER') {
        sock?.emit?.('call:answer', { callId: msg.callId, sdp: msg.sdp });
      } else if (msg.type === 'ICE') {
        sock?.emit?.('call:ice', { callId: msg.callId, candidate: msg.candidate });
      } else if (msg.type === 'STATE' || msg.type === 'ICE_STATE') {
        if (msg.state === 'connected' || msg.state === 'completed') {
          clearNoAnswerTimeout();
          clearConnectingTimeout();
          setCallSync((prev) =>
            prev && prev.callId === msg.callId
              ? { ...prev, phase: 'CONNECTED', startedAt: prev.startedAt || Date.now() }
              : prev
          );
        } else if (msg.state === 'failed') {
          sock?.emit?.('call:end', { callId: msg.callId, reason: 'FAILED' });
          resetCall();
          Alert.alert('VR Call Failed', 'Voice connection failed. Please check your internet and try again.');
        }
      } else if (msg.type === 'ERROR') {
        const cur = callRef.current;
        if (cur?.callId && cur.callId !== 'PENDING') {
          sock?.emit?.('call:end', { callId: cur.callId, reason: 'ERROR' });
        }
        resetCall();
        Alert.alert('VR Call Error', msg.message || 'Unable to connect call audio.');
      }
    },
    [clearNoAnswerTimeout, clearConnectingTimeout, resetCall, setCallSync]
  );

  const handleAccept = async () => {
    const cur = callRef.current;
    if (!cur || !socketRef.current) return;
    stopVibrationSafe();
    const granted = await ensureAudioPermission();
    if (!granted) {
      socketRef.current.emit('call:reject', { callId: cur.callId, reason: 'MIC_DENIED' });
      resetCall();
      Alert.alert('Microphone Required', 'Please allow microphone access to answer VR Voice Calls.');
      return;
    }
    setCallSync((prev) => (prev ? { ...prev, phase: 'CONNECTING', mountEngine: true } : prev));
    startConnectingWatchdog(cur.callId);
    socketRef.current.emit('call:accept', { callId: cur.callId });
  };

  const handleDecline = () => {
    const cur = callRef.current;
    if (cur && socketRef.current && cur.callId !== 'PENDING') {
      socketRef.current.emit('call:reject', { callId: cur.callId, reason: 'DECLINED' });
    }
    resetCall();
  };

  const handleEnd = () => {
    const cur = callRef.current;
    if (cur && socketRef.current && cur.callId !== 'PENDING') {
      socketRef.current.emit('call:end', { callId: cur.callId, reason: 'ENDED' });
    }
    resetCall();
  };

  const toggleMute = () => {
    setCall((prev) => {
      if (!prev) return prev;
      const nextMuted = !prev.muted;
      sendToEngine({ type: 'SET_MUTE', muted: nextMuted });
      return { ...prev, muted: nextMuted };
    });
  };

  const statusText =
    call?.phase === 'CALLING'
      ? 'Calling via VR Voice...'
      : call?.phase === 'RINGING'
        ? 'Ringing...'
        : call?.phase === 'INCOMING'
          ? 'Incoming VR Voice Call'
          : call?.phase === 'CONNECTING'
            ? 'Connecting encrypted audio...'
            : `${fmtDuration(elapsedSec)} · Connected`;

  return (
    <VRCallContext.Provider value={{ startVRCall, activeCall: call }}>
      {children}

      {call?.mountEngine ? (
        <View pointerEvents="none" style={styles.hiddenEngine}>
          <WebView
            ref={webViewRef}
            source={{ uri: `${ENV.SOCKET_URL}/vr-voice-bridge` }}
            javaScriptEnabled
            domStorageEnabled
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            mediaCapturePermissionGrantType="grant"
            originWhitelist={['*']}
            mixedContentMode="always"
            onMessage={handleWebViewMessage}
            onError={() => {
              const cur = callRef.current;
              if (cur?.callId && cur.callId !== 'PENDING') {
                socketRef.current?.emit?.('call:end', { callId: cur.callId, reason: 'ERROR' });
              }
              resetCall();
              Alert.alert('VR Call Error', 'Unable to load VR Voice audio engine. Check your internet connection.');
            }}
            onHttpError={() => {
              const cur = callRef.current;
              if (cur?.callId && cur.callId !== 'PENDING') {
                socketRef.current?.emit?.('call:end', { callId: cur.callId, reason: 'ERROR' });
              }
              resetCall();
              Alert.alert('VR Call Error', 'Unable to load VR Voice audio engine. Check your internet connection.');
            }}
          />
        </View>
      ) : null}

      {call ? (
        <View style={styles.overlay}>
          <View style={styles.card}>
            <View style={styles.badge}>
              <AppIcon name="shield" size={13} color="#34d399" />
              <Text style={styles.badgeText}>FREE ENCRYPTED VR CALL · NUMBER HIDDEN</Text>
            </View>

            <View style={styles.avatar}>
              <Text style={styles.avatarLetter}>{(call.peerName || 'F').trim().slice(0, 1).toUpperCase()}</Text>
            </View>

            <Text style={styles.peerName}>{call.peerName}</Text>
            <View style={styles.metaRow}>
              <View style={styles.rolePill}>
                <Text style={styles.roleText}>{call.peerRole === 'CUSTOMER' ? 'EMPLOYEE' : call.peerRole}</Text>
              </View>
              {call.callId !== 'PENDING' ? <Text style={styles.callIdText}>{call.callId}</Text> : null}
            </View>

            <Text style={[styles.statusText, call.phase === 'CONNECTED' && styles.statusConnected]}>
              {statusText}
            </Text>

            <View style={styles.actionsRow}>
              {call.phase === 'INCOMING' ? (
                <>
                  <TouchableOpacity activeOpacity={0.85} onPress={handleDecline} style={[styles.pillBtn, styles.declineBtn]}>
                    <AppIcon name="phone-off" size={18} color="#fff" />
                    <Text style={styles.pillBtnText}>Decline</Text>
                  </TouchableOpacity>
                  <TouchableOpacity activeOpacity={0.85} onPress={handleAccept} style={[styles.pillBtn, styles.acceptBtn]}>
                    <AppIcon name="phone" size={18} color="#052e16" />
                    <Text style={[styles.pillBtnText, { color: '#052e16' }]}>Accept</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={toggleMute}
                    style={[styles.iconBtn, call.muted && styles.iconBtnMuted]}
                    accessibilityLabel={call.muted ? 'Unmute microphone' : 'Mute microphone'}
                  >
                    <AppIcon name={call.muted ? 'mic-off' : 'mic'} size={22} color={call.muted ? '#fbbf24' : '#f8fafc'} />
                  </TouchableOpacity>
                  <TouchableOpacity activeOpacity={0.85} onPress={handleEnd} style={[styles.pillBtn, styles.declineBtn]}>
                    <AppIcon name="phone-off" size={19} color="#fff" />
                    <Text style={styles.pillBtnText}>End Call</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>
        </View>
      ) : null}
    </VRCallContext.Provider>
  );
};

const styles = StyleSheet.create({
  hiddenEngine: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0.01,
    left: -10,
    top: -10,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    elevation: 9999,
    backgroundColor: 'rgba(9,13,22,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    padding: 24,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.45)',
    alignItems: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(16,185,129,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.4)',
    marginBottom: 22,
  },
  badgeText: {
    color: '#34d399',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  avatar: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: 'rgba(16,185,129,0.18)',
    borderWidth: 2,
    borderColor: Theme.colors.accent,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  avatarLetter: {
    fontSize: 34,
    fontWeight: '900',
    color: '#34d399',
  },
  peerName: {
    fontSize: 22,
    fontWeight: '800',
    color: '#ffffff',
    textAlign: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  rolePill: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  roleText: {
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: '700',
  },
  callIdText: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '600',
  },
  statusText: {
    marginTop: 14,
    fontSize: 15,
    fontWeight: '700',
    color: '#e2e8f0',
  },
  statusConnected: {
    color: '#34d399',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    marginTop: 26,
    width: '100%',
  },
  pillBtn: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  declineBtn: {
    backgroundColor: '#ef4444',
  },
  acceptBtn: {
    backgroundColor: '#10b981',
  },
  pillBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  iconBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnMuted: {
    backgroundColor: 'rgba(245,158,11,0.22)',
    borderColor: '#f59e0b',
  },
});
