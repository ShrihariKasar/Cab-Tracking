import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, MicOff, Phone, PhoneOff, ShieldCheck } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { toast } from './AppControls';

export interface StartVRCallPayload {
  tokenKey: 'fp_admin_token' | 'fp_cust_token' | 'fp_driver_token';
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
  iceServers: RTCIceServer[];
  muted: boolean;
  startedAt?: number;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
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

export function triggerVRCall(payload: StartVRCallPayload): void {
  window.dispatchEvent(new CustomEvent('fp:start-vr-call', { detail: payload }));
}

function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const VRVoiceCallHost: React.FC<{ socket: Socket | null }> = ({ socket }) => {
  const [call, setCall] = useState<ActiveCallState | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const callRef = useRef<ActiveCallState | null>(null);
  const socketRef = useRef<Socket | null>(socket);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const ringTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const outgoingTargetRef = useRef<{ targetRole: string; targetId: string; targetName: string } | null>(null);

  const setCallSync = (updater: ActiveCallState | null | ((prev: ActiveCallState | null) => ActiveCallState | null)) => {
    setCall((prev) => {
      const next = typeof updater === 'function' ? (updater as (p: ActiveCallState | null) => ActiveCallState | null)(prev) : updater;
      callRef.current = next;
      return next;
    });
  };

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  useEffect(() => {
    socketRef.current = socket;
  }, [socket]);

  const stopRingTone = () => {
    if (ringTimerRef.current) {
      clearInterval(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    try {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    } catch {
      // ignore
    }
    try {
      navigator.vibrate?.(0);
    } catch {
      // ignore
    }
  };

  const startRingTone = (kind: 'incoming' | 'ringback') => {
    stopRingTone();
    const playPulse = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = audioCtxRef.current || new AudioCtx();
        audioCtxRef.current = ctx;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(kind === 'incoming' ? 587 : 440, now);
        if (kind === 'incoming') {
          osc.frequency.setValueAtTime(784, now + 0.18);
        }
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(kind === 'incoming' ? 0.08 : 0.04, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'incoming' ? 0.42 : 0.5));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.55);
      } catch {
        // autoplay policy may silence tone until interaction
      }
      if (kind === 'incoming') {
        try {
          navigator.vibrate?.([300, 150, 300]);
        } catch {
          // ignore
        }
      }
    };
    playPulse();
    ringTimerRef.current = setInterval(playPulse, kind === 'incoming' ? 2200 : 2800);
  };

  const clearNoAnswerTimeout = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const clearConnectingTimeout = () => {
    if (connectingTimeoutRef.current) {
      clearTimeout(connectingTimeoutRef.current);
      connectingTimeoutRef.current = null;
    }
  };

  const cleanupPeer = () => {
    stopRingTone();
    clearNoAnswerTimeout();
    clearConnectingTimeout();
    try {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => {
          try { t.stop(); } catch { /* ignore */ }
        });
      }
    } catch {
      // ignore
    }
    localStreamRef.current = null;
    try {
      if (pcRef.current) {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      }
    } catch {
      // ignore
    }
    pcRef.current = null;
    pendingIceRef.current = [];
    outgoingTargetRef.current = null;
    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
  };

  const resetCall = () => {
    cleanupPeer();
    callRef.current = null;
    setCall(null);
    setElapsedSec(0);
  };

  const startConnectingWatchdog = (callId: string) => {
    clearConnectingTimeout();
    connectingTimeoutRef.current = setTimeout(() => {
      const cur = callRef.current;
      if (cur && cur.callId === callId && cur.phase === 'CONNECTING') {
        toast('Could not establish encrypted voice audio. Please try again.', 'error');
        socketRef.current?.emit('call:end', { callId, reason: 'TIMEOUT' });
        resetCall();
      }
    }, 20000);
  };

  const acquireMic = async (): Promise<MediaStream> => {
    if (localStreamRef.current) return localStreamRef.current;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone calling requires HTTPS and a modern browser');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    localStreamRef.current = stream;
    return stream;
  };

  const flushPendingIce = async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription) return;
    while (pendingIceRef.current.length > 0) {
      const cand = pendingIceRef.current.shift();
      if (!cand) continue;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale ICE candidate
      }
    }
  };

  const buildPeerConnection = (callId: string, iceServers: RTCIceServer[], stream: MediaStream) => {
    const pc = new RTCPeerConnection({
      iceServers: iceServers.length ? iceServers : DEFAULT_ICE_SERVERS,
      iceCandidatePoolSize: 4,
    });
    pc.onicecandidate = (ev) => {
      if (ev.candidate && socketRef.current) {
        socketRef.current.emit('call:ice', { callId, candidate: ev.candidate });
      }
    };
    pc.ontrack = (ev) => {
      const audioEl = remoteAudioRef.current;
      const remoteStream = ev.streams?.[0] || (ev.track ? new MediaStream([ev.track]) : null);
      if (audioEl && remoteStream) {
        audioEl.muted = false;
        audioEl.volume = 1;
        audioEl.srcObject = remoteStream;
        audioEl.play().catch(() => {});
      }
    };
    const handleState = (st: string) => {
      if (st === 'connected' || st === 'completed') {
        stopRingTone();
        clearNoAnswerTimeout();
        clearConnectingTimeout();
        setCallSync((prev) => (prev && prev.callId === callId ? { ...prev, phase: 'CONNECTED', startedAt: prev.startedAt || Date.now() } : prev));
      } else if (st === 'failed') {
        toast('Voice call connection failed. Please try again.', 'error');
        socketRef.current?.emit('call:end', { callId, reason: 'FAILED' });
        resetCall();
      }
    };
    pc.onconnectionstatechange = () => handleState(pc.connectionState);
    pc.oniceconnectionstatechange = () => handleState(pc.iceConnectionState);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    pcRef.current = pc;
    return pc;
  };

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
    const onStartCall = async (ev: Event) => {
      const detail = (ev as CustomEvent<StartVRCallPayload>).detail;
      if (!detail?.targetId || !detail?.targetRole) return;
      if (callRef.current) {
        toast('You are already on a VR call', 'error');
        return;
      }
      // Unlock audio playback & request mic immediately inside the user tap gesture (required by iPhone Chrome/Safari!)
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = audioCtxRef.current || new AudioCtx();
          audioCtxRef.current = ctx;
          ctx.resume?.().catch(() => {});
        }
      } catch {
        // ignore
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.play().catch(() => {});
      }
      try {
        await acquireMic();
      } catch (err: any) {
        toast(err?.message || 'Microphone permission is required for free VR Voice Calls', 'error');
        return;
      }
      const s = socketRef.current;
      if (!s) {
        cleanupPeer();
        toast('Live call server is connecting. Please try again in a moment.', 'error');
        return;
      }
      if (!s.connected) {
        const connected = await new Promise<boolean>((resolve) => {
          const t = setTimeout(() => {
            s.off('connect', onC);
            resolve(s.connected);
          }, 5000);
          const onC = () => {
            clearTimeout(t);
            resolve(true);
          };
          s.once('connect', onC);
          s.connect();
        });
        if (!connected) {
          cleanupPeer();
          toast('Live call server is connecting. Please try again in a moment.', 'error');
          return;
        }
      }
      outgoingTargetRef.current = {
        targetRole: detail.targetRole,
        targetId: detail.targetId,
        targetName: detail.targetName,
      };
      setCallSync({
        callId: 'PENDING',
        direction: 'OUT',
        phase: 'CALLING',
        peerRole: detail.targetRole,
        peerId: detail.targetId,
        peerName: detail.targetName,
        iceServers: DEFAULT_ICE_SERVERS,
        muted: false,
      });
      s.emit('call:invite', {
        targetRole: detail.targetRole,
        targetId: detail.targetId,
        targetName: detail.targetName,
      });
      clearNoAnswerTimeout();
      timeoutRef.current = setTimeout(() => {
        const cur = callRef.current;
        if (cur && (cur.phase === 'CALLING' || cur.phase === 'RINGING')) {
          if (cur.callId && cur.callId !== 'PENDING') {
            socketRef.current?.emit('call:end', { callId: cur.callId, reason: 'NO_ANSWER' });
          }
          toast(`No answer from ${cur.peerName}`, 'error');
          resetCall();
        }
      }, 35000);
    };
    window.addEventListener('fp:start-vr-call', onStartCall);
    return () => window.removeEventListener('fp:start-vr-call', onStartCall);
  }, []);

  useEffect(() => {
    if (!socket) return;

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
      startRingTone('ringback');
    };

    const onIncoming = (p: any) => {
      if (callRef.current) {
        socket.emit('call:reject', { callId: p.callId, reason: 'BUSY' });
        return;
      }
      setCallSync({
        callId: p.callId,
        direction: 'IN',
        phase: 'INCOMING',
        peerRole: p.callerRole || 'USER',
        peerId: p.callerId || '',
        peerName: p.callerName || 'FleetPulse Contact',
        iceServers: Array.isArray(p.iceServers) && p.iceServers.length ? p.iceServers : DEFAULT_ICE_SERVERS,
        muted: false,
      });
      startRingTone('incoming');
    };

    const onAccepted = async (p: any) => {
      const cur = callRef.current;
      if (!cur || cur.callId !== p.callId) return;
      stopRingTone();
      clearNoAnswerTimeout();
      setCallSync((prev) => (prev ? { ...prev, phase: 'CONNECTING' } : prev));
      startConnectingWatchdog(p.callId);
      try {
        const stream = await acquireMic();
        const pc = buildPeerConnection(p.callId, cur.iceServers, stream);
        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);
        socket.emit('call:offer', { callId: p.callId, sdp: offer });
      } catch (err: any) {
        toast(err?.message || 'Unable to start call audio', 'error');
        socket.emit('call:end', { callId: p.callId, reason: 'ERROR' });
        resetCall();
      }
    };

    const onOffer = async (p: any) => {
      const cur = callRef.current;
      if (!cur || cur.callId !== p.callId || !p.sdp) return;
      try {
        const stream = await acquireMic();
        const pc = pcRef.current || buildPeerConnection(p.callId, cur.iceServers, stream);
        await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
        await flushPendingIce(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('call:answer', { callId: p.callId, sdp: answer });
      } catch (err: any) {
        toast(err?.message || 'Unable to answer VR call', 'error');
        socket.emit('call:end', { callId: p.callId, reason: 'ERROR' });
        resetCall();
      }
    };

    const onAnswer = async (p: any) => {
      const pc = pcRef.current;
      if (!pc || !p.sdp) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
        await flushPendingIce(pc);
      } catch (err: any) {
        toast(err?.message || 'Audio handshake failed', 'error');
      }
    };

    const onIce = async (p: any) => {
      if (!p?.candidate) return;
      const pc = pcRef.current;
      if (!pc || !pc.remoteDescription) {
        pendingIceRef.current.push(p.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(p.candidate));
      } catch {
        // ignore
      }
    };

    const onRejected = (p: any) => {
      toast(p?.reason === 'BUSY' ? 'Recipient is busy on another call' : 'Call was declined', 'error');
      resetCall();
    };

    const onUnavailable = (p: any) => {
      toast(p?.message || 'Recipient is currently unavailable', 'error');
      resetCall();
    };

    const onEnded = (p: any) => {
      const cur = callRef.current;
      if (!cur) return;
      if (p?.callId && cur.callId !== 'PENDING' && cur.callId !== p.callId) return;
      if (p?.reason === 'DISCONNECTED') {
        toast('Call disconnected');
      }
      resetCall();
    };

    const onAnsweredElsewhere = (p: any) => {
      const cur = callRef.current;
      if (cur && cur.callId === p?.callId && cur.phase === 'INCOMING') {
        resetCall();
      }
    };

    const onError = (p: any) => {
      toast(p?.message || 'Unable to place VR call', 'error');
      resetCall();
    };

    socket.on('call:ringing', onRinging);
    socket.on('call:incoming', onIncoming);
    socket.on('call:accepted', onAccepted);
    socket.on('call:offer', onOffer);
    socket.on('call:answer', onAnswer);
    socket.on('call:ice', onIce);
    socket.on('call:rejected', onRejected);
    socket.on('call:unavailable', onUnavailable);
    socket.on('call:ended', onEnded);
    socket.on('call:answered_elsewhere', onAnsweredElsewhere);
    socket.on('call:error', onError);

    return () => {
      socket.off('call:ringing', onRinging);
      socket.off('call:incoming', onIncoming);
      socket.off('call:accepted', onAccepted);
      socket.off('call:offer', onOffer);
      socket.off('call:answer', onAnswer);
      socket.off('call:ice', onIce);
      socket.off('call:rejected', onRejected);
      socket.off('call:unavailable', onUnavailable);
      socket.off('call:ended', onEnded);
      socket.off('call:answered_elsewhere', onAnsweredElsewhere);
      socket.off('call:error', onError);
    };
  }, [socket]);

  useEffect(() => () => cleanupPeer(), []);

  const handleAccept = async () => {
    const cur = callRef.current;
    if (!cur || !socketRef.current) return;
    stopRingTone();
    // Unlock iOS WebKit audio immediately inside the Accept tap gesture
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.play().catch(() => {});
    }
    try {
      await acquireMic();
    } catch (err: any) {
      toast(err?.message || 'Microphone access denied', 'error');
      socketRef.current.emit('call:reject', { callId: cur.callId, reason: 'MIC_DENIED' });
      resetCall();
      return;
    }
    setCallSync((prev) => (prev ? { ...prev, phase: 'CONNECTING' } : prev));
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
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !nextMuted;
        });
      }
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

  const overlay = call ? (
    <div
      style={{
        position: 'fixed',
        right: 20,
        bottom: 20,
        zIndex: 10050,
        width: 'min(340px, calc(100vw - 32px))',
        borderRadius: 20,
        padding: 20,
        background: 'linear-gradient(160deg, rgba(15,23,42,0.97) 0%, rgba(9,13,22,0.98) 100%)',
        border: '1px solid rgba(16,185,129,0.4)',
        boxShadow: '0 24px 60px rgba(0,0,0,0.45)',
        color: '#f8fafc',
        backdropFilter: 'blur(12px)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 14 }}>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '4px 10px',
            borderRadius: 999,
            background: 'rgba(16,185,129,0.16)',
            border: '1px solid rgba(16,185,129,0.38)',
            color: '#34d399',
            fontSize: 10.5,
            fontWeight: 800,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}
        >
          <ShieldCheck size={12} />
          Free Encrypted VR Voice · Number Hidden
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 6 }}>
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: 999,
            background: 'rgba(16,185,129,0.18)',
            border: '2px solid rgba(16,185,129,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 24,
            fontWeight: 900,
            color: '#34d399',
            boxShadow: '0 0 0 8px rgba(16,185,129,0.08)',
            marginBottom: 4,
          }}
        >
          {(call.peerName || 'F').trim().slice(0, 1).toUpperCase()}
        </div>

        <div style={{ fontSize: 18, fontWeight: 800, color: '#fff', lineHeight: 1.2 }}>{call.peerName}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#94a3b8' }}>
          <span style={{ padding: '2px 8px', borderRadius: 999, background: 'rgba(255,255,255,0.08)', color: '#cbd5e1', fontWeight: 700 }}>
            {call.peerRole === 'CUSTOMER' ? 'EMPLOYEE' : call.peerRole}
          </span>
          {call.callId !== 'PENDING' && <span style={{ fontFamily: 'monospace' }}>{call.callId}</span>}
        </div>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: call.phase === 'CONNECTED' ? '#34d399' : '#e2e8f0', marginTop: 4 }}>
          {statusText}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, marginTop: 18 }}>
        {call.phase === 'INCOMING' ? (
          <>
            <button
              type="button"
              onClick={handleDecline}
              style={{
                flex: 1,
                height: 44,
                borderRadius: 14,
                border: 'none',
                background: '#ef4444',
                color: '#fff',
                fontWeight: 800,
                fontSize: 13.5,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
              }}
            >
              <PhoneOff size={16} /> Decline
            </button>
            <button
              type="button"
              onClick={handleAccept}
              style={{
                flex: 1,
                height: 44,
                borderRadius: 14,
                border: 'none',
                background: '#10b981',
                color: '#052e16',
                fontWeight: 800,
                fontSize: 13.5,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
              }}
            >
              <Phone size={16} /> Accept
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMute}
              style={{
                width: 48,
                height: 48,
                borderRadius: 999,
                border: '1px solid rgba(255,255,255,0.2)',
                background: call.muted ? 'rgba(245,158,11,0.24)' : 'rgba(255,255,255,0.1)',
                color: call.muted ? '#fbbf24' : '#f8fafc',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title={call.muted ? 'Unmute microphone' : 'Mute microphone'}
              aria-label={call.muted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {call.muted ? <MicOff size={19} /> : <Mic size={19} />}
            </button>
            <button
              type="button"
              onClick={handleEnd}
              style={{
                height: 48,
                padding: '0 22px',
                borderRadius: 999,
                border: 'none',
                background: '#ef4444',
                color: '#fff',
                fontWeight: 800,
                fontSize: 14,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <PhoneOff size={18} /> End Call
            </button>
          </>
        )}
      </div>
    </div>
  ) : null;

  return (
    <>
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        controls={false}
        style={{ position: 'fixed', width: 1, height: 1, opacity: 0.001, left: -10, top: -10, pointerEvents: 'none' }}
      />
      {overlay ? createPortal(overlay, document.body) : null}
    </>
  );
};
