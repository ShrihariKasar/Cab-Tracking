import React from 'react';
import { Phone } from 'lucide-react';
import { triggerVRCall } from './VRVoiceCallManager';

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
  title = 'Free VR Voice Call (Number Hidden)',
}) => {
  const startCall = () => {
    triggerVRCall({ tokenKey, targetRole, targetId, targetName });
  };

  return (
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
  );
};
