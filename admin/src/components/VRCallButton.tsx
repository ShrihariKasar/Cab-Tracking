import React, { useState } from 'react';
import axios from 'axios';
import { Phone } from 'lucide-react';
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
  const [busy, setBusy] = useState(false);

  const startCall = async () => {
    if (busy) return;
    setBusy(true);
    const tok = localStorage.getItem(tokenKey) || '';
    try {
      const res = await axios.post(
        '/api/dispatch/vr-call',
        { targetRole, targetId, targetName },
        { headers: { Authorization: `Bearer ${tok}` } }
      );
      const dialNumber = String(res.data?.data?.dialNumber || '').trim();
      if (!dialNumber) {
        toast('No phone number available for this contact', 'error');
        return;
      }
      const a = document.createElement('a');
      a.href = `tel:${dialNumber}`;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast(`Connecting call to ${res.data?.data?.targetName || targetName}...`);
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to connect call', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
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
        cursor: busy ? 'wait' : 'pointer',
        opacity: busy ? 0.6 : 1,
        flexShrink: 0,
      }}
    >
      <Phone size={14} />
    </button>
  );
};
