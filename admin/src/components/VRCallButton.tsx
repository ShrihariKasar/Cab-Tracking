import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Mic, MicOff, Phone, PhoneOff, ShieldCheck } from 'lucide-react';
import { toast } from './AppControls';

interface VRCallButtonProps {
  tokenKey: 'fp_admin_token' | 'fp_cust_token' | 'fp_driver_token';
  targetRole: 'DRIVER' | 'CUSTOMER';
  targetId: string;
  targetName: string;
  title?: string;
}

export const VRCallButton: React.FC<VRCallButtonProps> = ({
  tokenKey,
  targetRole,
  targetId,
  targetName,
  title = 'VR Call (Number Hidden)',
}) => {
  const [open, setOpen] = useState(false);
  const [bridgeId, setBridgeId] = useState('');
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!open) return;
    setSeconds(0);
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [open]);

  const startCall = async () => {
    const tok = localStorage.getItem(tokenKey) || '';
    try {
      const res = await axios.post(
        '/api/dispatch/vr-call',
        { targetRole, targetId, targetName },
        { headers: { Authorization: `Bearer ${tok}` } }
      );
      setBridgeId(res.data?.data?.bridgeId || 'VR-BRIDGE');
      setMuted(false);
      setOpen(true);
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to start VR Call', 'error');
    }
  };

  const fmtTimer = (sec: number) => {
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  return (
    <>
      <button
        type="button"
        onClick={startCall}
        title={title}
        aria-label={title}
        style={{
          width: 30,
          height: 30,
          borderRadius: 999,
          border: '1px solid rgba(16,185,129,0.4)',
          background: 'rgba(16,185,129,0.14)',
          color: '#10b981',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        <Phone size={14} />
      </button>

      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            zIndex: 4000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 340,
              background: '#0f172a',
              color: '#f8fafc',
              borderRadius: 18,
              padding: 24,
              textAlign: 'center',
              border: '1px solid #334155',
              boxShadow: '0 20px 50px rgba(0,0,0,0.4)',
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: 'rgba(16,185,129,0.15)', color: '#34d399', fontSize: 11, fontWeight: 700, marginBottom: 14 }}>
              <ShieldCheck size={13} /> VR Masked Call • {bridgeId}
            </div>
            <div style={{ width: 64, height: 64, borderRadius: 999, background: '#10b981', color: '#052e16', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
              <Phone size={28} />
            </div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{targetName}</div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>
              {targetRole} • Mobile Number Hidden
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: '#34d399', marginTop: 14, fontVariantNumeric: 'tabular-nums' }}>
              {fmtTimer(seconds)}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 20 }}>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                style={{
                  padding: '10px 16px',
                  borderRadius: 999,
                  border: '1px solid #475569',
                  background: muted ? '#f59e0b' : '#1e293b',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {muted ? <MicOff size={15} /> : <Mic size={15} />}
                {muted ? 'Unmute' : 'Mute'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  toast('VR Call ended', 'info');
                }}
                style={{
                  padding: '10px 18px',
                  borderRadius: 999,
                  border: 'none',
                  background: '#dc2626',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <PhoneOff size={15} /> End Call
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
