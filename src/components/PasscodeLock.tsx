import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, Lock, ShieldCheck, X } from 'lucide-react';
import { hashPasscode } from '../utils/backup';

const LOCK_HASH_KEY = 'clipnote_lock_hash_v1';
const LOCK_TIMEOUT_MS = 30_000;

export function useAppLock() {
  const [pinHash, setPinHash] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LOCK_HASH_KEY);
    } catch {
      return null;
    }
  });
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(LOCK_HASH_KEY));
    } catch {
      return false;
    }
  });
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    const onVisibility = () => {
      if (!pinHash) return;
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        if (hiddenAtRef.current && Date.now() - hiddenAtRef.current >= LOCK_TIMEOUT_MS) {
          setIsLocked(true);
        }
        hiddenAtRef.current = null;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pinHash]);

  const unlock = useCallback(
    async (pin: string): Promise<boolean> => {
      if (!pinHash) {
        setIsLocked(false);
        return true;
      }
      const hashed = await hashPasscode(pin);
      if (hashed === pinHash) {
        setIsLocked(false);
        return true;
      }
      return false;
    },
    [pinHash],
  );

  const setPin = useCallback(async (pin: string) => {
    const hashed = await hashPasscode(pin);
    try {
      localStorage.setItem(LOCK_HASH_KEY, hashed);
    } catch {
      // ignore storage errors
    }
    setPinHash(hashed);
    setIsLocked(false);
  }, []);

  const disablePin = useCallback(() => {
    try {
      localStorage.removeItem(LOCK_HASH_KEY);
    } catch {
      // ignore
    }
    setPinHash(null);
    setIsLocked(false);
  }, []);

  const lockNow = useCallback(() => {
    if (pinHash) setIsLocked(true);
  }, [pinHash]);

  return {
    hasLock: Boolean(pinHash),
    isLocked: Boolean(pinHash) && isLocked,
    unlock,
    setPin,
    disablePin,
    lockNow,
  };
}

interface KeypadProps {
  onDigit: (digit: string) => void;
  onDelete: () => void;
  disabled?: boolean;
}

const PinKeypad: React.FC<KeypadProps> = ({ onDigit, onDelete, disabled }) => {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return (
    <div className="grid grid-cols-3 gap-3 max-w-[264px] mx-auto w-full">
      {keys.map((key, idx) => {
        if (key === '') return <div key={`empty-${idx}`} />;
        if (key === 'del') {
          return (
            <button
              key="del"
              type="button"
              disabled={disabled}
              onClick={onDelete}
              aria-label="Delete digit"
              className="min-h-[60px] rounded-2xl flex items-center justify-center text-[#374151] dark:text-[#D1D5DB] hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-transform disabled:opacity-40 cursor-pointer"
            >
              <Delete className="w-5 h-5" />
            </button>
          );
        }
        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => onDigit(key)}
            className="min-h-[60px] rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] font-display text-2xl font-semibold text-[#111827] dark:text-[#F5F5F7] hover:bg-black/[0.03] dark:hover:bg-white/[0.06] active:scale-95 transition-transform tabular-nums disabled:opacity-40 cursor-pointer"
          >
            {key}
          </button>
        );
      })}
    </div>
  );
};

interface PasscodeLockScreenProps {
  onUnlock: (pin: string) => Promise<boolean>;
}

export const PasscodeLockScreen: React.FC<PasscodeLockScreenProps> = ({ onUnlock }) => {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);

  const submitPin = useCallback(
    async (value: string) => {
      setChecking(true);
      const ok = await onUnlock(value);
      setChecking(false);
      if (!ok) {
        setError(true);
        if (typeof navigator.vibrate === 'function') navigator.vibrate([30, 40, 30]);
        window.setTimeout(() => {
          setDigits('');
          setError(false);
        }, 420);
      }
    },
    [onUnlock],
  );

  const handleDigit = useCallback(
    (d: string) => {
      if (checking || digits.length >= 4) return;
      const next = digits + d;
      setDigits(next);
      setError(false);
      if (next.length === 4) {
        void submitPin(next);
      }
    },
    [checking, digits, submitPin],
  );

  const handleDelete = useCallback(() => {
    if (checking) return;
    setDigits((prev) => prev.slice(0, -1));
    setError(false);
  }, [checking]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) handleDigit(e.key);
      else if (e.key === 'Backspace') handleDelete();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleDigit, handleDelete]);

  return (
    <div className="fixed inset-0 z-[100] bg-[#F2F2F7] dark:bg-[#000000] flex flex-col items-center justify-center p-6 pt-safe pb-safe">
      <div className="w-full max-w-xs text-center space-y-8">
        <div className="space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#0A66FF]/10 text-[#0A66FF] dark:text-[#60A5FA] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#111827] dark:text-[#F5F5F7]">
            Clipnote Locked
          </h1>
          <p className="text-sm text-[#6B7280] dark:text-[#9CA3AF]">
            {error ? 'Incorrect passcode. Try again.' : 'Enter your 4-digit passcode'}
          </p>
        </div>

        <div
          className={`flex items-center justify-center gap-4 transition-transform ${
            error ? 'animate-[shake_0.3s_ease-in-out]' : ''
          }`}
          aria-label={`${digits.length} of 4 digits entered`}
        >
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < digits.length;
            return (
              <span
                key={idx}
                className={`w-3.5 h-3.5 rounded-full border transition-colors ${
                  error
                    ? 'bg-red-500 border-red-500'
                    : filled
                      ? 'bg-[#0A66FF] border-[#0A66FF]'
                      : 'border-black/25 dark:border-white/30'
                }`}
              />
            );
          })}
        </div>

        <PinKeypad onDigit={handleDigit} onDelete={handleDelete} disabled={checking} />
      </div>
    </div>
  );
};

interface SetPasscodeModalProps {
  open: boolean;
  onClose: () => void;
  onSavePin: (pin: string) => Promise<void>;
}

export const SetPasscodeModal: React.FC<SetPasscodeModalProps> = ({
  open,
  onClose,
  onSavePin,
}) => {
  const [step, setStep] = useState<'create' | 'confirm'>('create');
  const [firstPin, setFirstPin] = useState('');
  const [digits, setDigits] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      setStep('create');
      setFirstPin('');
      setDigits('');
      setError('');
      setSaving(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleDigit = useCallback(
    async (d: string) => {
      if (saving || digits.length >= 4) return;
      const next = digits + d;
      setDigits(next);
      setError('');
      if (next.length < 4) return;

      if (step === 'create') {
        setFirstPin(next);
        window.setTimeout(() => {
          setDigits('');
          setStep('confirm');
        }, 120);
      } else {
        if (next !== firstPin) {
          setError('Passcodes did not match. Start over.');
          window.setTimeout(() => {
            setFirstPin('');
            setDigits('');
            setStep('create');
          }, 500);
          return;
        }
        setSaving(true);
        await onSavePin(next);
        setSaving(false);
        onClose();
      }
    },
    [digits, firstPin, onClose, onSavePin, saving, step],
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Set App Lock Passcode"
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#F2F2F7] dark:bg-[#141416] border border-black/10 dark:border-white/10 p-6 pb-safe space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0A66FF] dark:text-[#60A5FA]" />
            <h2 className="font-display text-base font-semibold text-[#111827] dark:text-[#F5F5F7]">
              {step === 'create' ? 'Create 4-Digit PIN' : 'Confirm 4-Digit PIN'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-full text-[#6B7280] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-center text-[#6B7280] dark:text-[#9CA3AF]">
          {error
            ? error
            : step === 'create'
              ? 'Stored locally on this device to lock Clipnote when inactive.'
              : 'Re-enter your passcode to confirm.'}
        </p>

        <div className="flex items-center justify-center gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <span
              key={idx}
              className={`w-3.5 h-3.5 rounded-full border transition-colors ${
                error
                  ? 'bg-red-500 border-red-500'
                  : idx < digits.length
                    ? 'bg-[#0A66FF] border-[#0A66FF]'
                    : 'border-black/25 dark:border-white/30'
              }`}
            />
          ))}
        </div>

        <PinKeypad
          onDigit={(d) => void handleDigit(d)}
          onDelete={() => setDigits((prev) => prev.slice(0, -1))}
          disabled={saving}
        />
      </div>
    </div>
  );
};
