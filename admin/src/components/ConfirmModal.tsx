import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  isLoading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  isLoading = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isLoading, onCancel]);

  const accent =
    variant === 'danger' ? '#EF4444' : variant === 'warning' ? '#F59E0B' : '#10B981';
  const accentBg =
    variant === 'danger'
      ? 'rgba(239,68,68,0.14)'
      : variant === 'warning'
      ? 'rgba(245,158,11,0.14)'
      : 'rgba(16,185,129,0.14)';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="fp-confirm-title"
          aria-describedby="fp-confirm-desc"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => !isLoading && onCancel()}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(9, 13, 22, 0.65)',
            backdropFilter: 'blur(6px)',
            zIndex: 5000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="fp-floating-card"
            style={{
              width: '100%',
              maxWidth: 410,
              padding: 22,
              background: 'var(--fp-surface, #fff)',
              color: 'var(--fp-text, #0f172a)',
              border: '1px solid var(--fp-border, #e2e8f0)',
              borderRadius: 20,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: accentBg,
                    color: accent,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <AlertTriangle size={20} />
                </div>
                <h3 id="fp-confirm-title" style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
                  {title}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close confirmation"
                disabled={isLoading}
                onClick={onCancel}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--fp-muted, #64748b)',
                  cursor: 'pointer',
                  padding: 4,
                  borderRadius: 8,
                }}
              >
                <X size={18} />
              </button>
            </div>
            <p
              id="fp-confirm-desc"
              style={{ margin: '12px 0 20px', fontSize: 13.5, lineHeight: 1.5, color: 'var(--fp-text-2, #475569)' }}
            >
              {description}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                disabled={isLoading}
                onClick={onCancel}
                style={{
                  minHeight: 42,
                  padding: '0 16px',
                  borderRadius: 12,
                  border: '1px solid var(--fp-border, #cbd5e1)',
                  background: 'var(--fp-surface-2, #f1f5f9)',
                  color: 'var(--fp-text, #0f172a)',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={onConfirm}
                style={{
                  minHeight: 42,
                  padding: '0 18px',
                  borderRadius: 12,
                  border: 'none',
                  background: accent,
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: isLoading ? 'wait' : 'pointer',
                  opacity: isLoading ? 0.7 : 1,
                }}
              >
                {isLoading ? 'Processing...' : confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
