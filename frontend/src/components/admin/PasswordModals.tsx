import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { PasswordField, MIN_PASSWORD_LENGTH } from '../common/PasswordField';
import { apiFetch } from '../../utils/apiClient';

function validateNewPassword(pw: string, confirm: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (pw !== confirm) return 'New password and confirmation do not match.';
  return null;
}

/* ------------------------------------------------------------------------------------------------ */
/* Admin resets a Site Engineer's password                                                          */
/* ------------------------------------------------------------------------------------------------ */
interface ResetEngineerPasswordModalProps {
  engineer: { id: string; fullName: string; email: string } | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const ResetEngineerPasswordModal: React.FC<ResetEngineerPasswordModalProps> = ({ engineer, onClose, onSuccess }) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    // Never keep passwords in state once the modal is closed or switched to another engineer.
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setConfirming(false);
    setSaving(false);
    savingRef.current = false;
  }, [engineer?.id]);

  if (!engineer) return null;

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validateNewPassword(newPassword, confirmPassword);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setConfirming(true);
  };

  const handleSave = async () => {
    if (savingRef.current) return; // prevent duplicate submissions
    savingRef.current = true;
    setSaving(true);
    setError(null);
    const res = await apiFetch(`/api/engineers/${engineer.id}/password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword, confirmPassword }),
    });
    savingRef.current = false;
    setSaving(false);
    if (res.success) {
      setNewPassword('');
      setConfirmPassword('');
      onSuccess(`Password updated for ${engineer.fullName}. They will need to sign in again.`);
      onClose();
    } else {
      setConfirming(false);
      setError(res.message || 'Failed to update password.');
    }
  };

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Change Engineer Password"
      description={`${engineer.fullName} · ${engineer.email}`}
    >
      {confirming ? (
        <div className="space-y-4 text-xs">
          <div className="flex gap-3 p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900">
            <ShieldAlert className="w-5 h-5 flex-shrink-0 text-amber-600" />
            <p>
              You are about to replace the password for <strong>{engineer.fullName}</strong>. Their current password stops
              working immediately and any device they are signed in on will be signed out.
            </p>
          </div>
          {error && <p role="alert" className="text-rose-600 font-semibold">{error}</p>}
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" disabled={saving} onClick={() => setConfirming(false)}>
              Back
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="button"
              isLoading={saving}
              disabled={saving}
              onClick={handleSave}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              Confirm Reset
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleReview} className="space-y-4 text-xs" noValidate>
          <PasswordField
            label="New Password"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            showStrength
            autoFocus
            placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          />
          <PasswordField
            label="Confirm New Password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            error={confirmPassword && newPassword !== confirmPassword ? 'Passwords do not match.' : null}
          />
          {error && <p role="alert" className="text-rose-600 font-semibold">{error}</p>}
          <p className="text-[11px] text-slate-500">
            The existing password is never shown. Share the new password with the engineer through a secure channel.
          </p>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" className="bg-indigo-900 hover:bg-indigo-800">
              <KeyRound className="w-3.5 h-3.5 mr-1.5" /> Save Password
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};

/* ------------------------------------------------------------------------------------------------ */
/* Admin changes their OWN password                                                                  */
/* ------------------------------------------------------------------------------------------------ */
interface ChangeAdminPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called after a successful change so the app can sign the admin out (their old token is revoked). */
  onChanged: () => void;
}

export const ChangeAdminPasswordModal: React.FC<ChangeAdminPasswordModalProps> = ({ isOpen, onClose, onChanged }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const savingRef = useRef(false);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  useEffect(() => {
    if (!isOpen) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSaving(false);
      setDone(false);
      savingRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => onChangedRef.current(), 2200);
    return () => clearTimeout(t);
  }, [done]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    const problem = validateNewPassword(newPassword, confirmPassword);
    if (problem) {
      setError(problem);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    const res = await apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
    savingRef.current = false;
    setSaving(false);
    if (res.success) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setDone(true);
    } else {
      setError(res.message || 'Failed to change password.');
    }
  };

  return (
    <Modal
      isOpen
      onClose={saving || done ? () => undefined : onClose}
      title="Change Admin Password"
      description="This changes the password of the account you are signed in with."
    >
      {done ? (
        <div className="flex flex-col items-center text-center gap-2 py-4 text-xs" role="status">
          <CheckCircle2 className="w-10 h-10 text-emerald-500" />
          <p className="text-sm font-bold text-slate-900">Password changed successfully</p>
          <p className="text-slate-500">For security you will now be signed out. Sign in again with your new password.</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <PasswordField
            label="Current Password"
            value={currentPassword}
            onChange={setCurrentPassword}
            autoComplete="current-password"
            disabled={saving}
            autoFocus
          />
          <PasswordField
            label="New Password"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            disabled={saving}
            showStrength
            placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          />
          <PasswordField
            label="Confirm New Password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            disabled={saving}
            error={confirmPassword && newPassword !== confirmPassword ? 'Passwords do not match.' : null}
          />
          {error && <p role="alert" className="text-rose-600 font-semibold">{error}</p>}
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              isLoading={saving}
              disabled={saving}
              className="bg-indigo-900 hover:bg-indigo-800"
            >
              Save Password
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};
