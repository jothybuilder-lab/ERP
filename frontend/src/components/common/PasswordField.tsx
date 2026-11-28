import React, { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export const MIN_PASSWORD_LENGTH = 12;

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barClass: string;
  textClass: string;
}

/** Advisory strength estimate for the UI only. The backend enforces the real password policy. */
export function evaluatePasswordStrength(pw: string): PasswordStrength {
  if (!pw) return { score: 0, label: '', barClass: 'bg-slate-200', textClass: 'text-slate-400' };
  let score = 0;
  if (pw.length >= MIN_PASSWORD_LENGTH) score++;
  if (pw.length >= 16) score++;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes >= 3) score++;
  if (new Set(pw).size >= 8 && classes >= 2 && pw.length >= MIN_PASSWORD_LENGTH) score++;
  if (pw.length < MIN_PASSWORD_LENGTH) score = Math.min(score, 1);
  const s = Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4;
  const map = {
    1: { label: 'Weak', barClass: 'bg-rose-500', textClass: 'text-rose-600' },
    2: { label: 'Fair', barClass: 'bg-amber-500', textClass: 'text-amber-600' },
    3: { label: 'Good', barClass: 'bg-emerald-500', textClass: 'text-emerald-600' },
    4: { label: 'Strong', barClass: 'bg-emerald-600', textClass: 'text-emerald-700' },
  } as const;
  return { score: s, ...map[s] };
}

export const PasswordStrengthMeter: React.FC<{ password: string }> = ({ password }) => {
  const st = evaluatePasswordStrength(password);
  if (!password) return null;
  return (
    <div className="mt-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className={`h-1.5 flex-1 rounded-full ${i <= st.score ? st.barClass : 'bg-slate-200'}`} />
        ))}
      </div>
      <p className={`text-[11px] font-semibold mt-1 ${st.textClass}`}>
        Password strength: {st.label}
        {password.length < MIN_PASSWORD_LENGTH && ` — ${MIN_PASSWORD_LENGTH - password.length} more character(s) needed`}
      </p>
    </div>
  );
};

interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  showStrength?: boolean;
  error?: string | null;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
}

export const PasswordField: React.FC<PasswordFieldProps> = ({
  label, value, onChange, autoComplete, showStrength, error, disabled, placeholder, autoFocus,
}) => {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="block text-slate-700 font-bold mb-1">{label}</label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          disabled={disabled}
          placeholder={placeholder}
          autoFocus={autoFocus}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          className={`w-full rounded-md border px-3 py-2 pr-10 text-sm outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-50 ${
            error ? 'border-rose-400' : 'border-slate-300'
          }`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-700 focus:outline-none focus:text-indigo-700"
          tabIndex={0}
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {showStrength && <PasswordStrengthMeter password={value} />}
      {error && <p id={`${id}-err`} role="alert" className="text-[11px] font-semibold text-rose-600 mt-1">{error}</p>}
    </div>
  );
};
