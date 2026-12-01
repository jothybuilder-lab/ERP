import React, { InputHTMLAttributes, forwardRef } from 'react';
import {
  amountToEnglishWords,
  formatInrCurrency,
  numberToEnglishWords,
} from '../../utils/numberToWords';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  showWords?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, helperText, error, leftIcon, rightIcon, className = '', id, showWords, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

    const isNumeric = props.type === 'number';
    const identifier = `${label || ''} ${props.placeholder || ''} ${props.name || ''} ${inputId || ''} ${props['aria-label'] || ''}`;

    // Disqualify identifiers that should never show words (e.g. phone numbers, postal codes, years)
    const isExcluded = /(phone|mobile|contact|pin|postal|year|date|pan|gstin)/i.test(identifier);

    // Differentiate between financial currency vs pure counts / dimensions
    const isCountOrDimension = /(count|quantity|qty|workers|headcount|days|hours|hrs|number|sqft|area|percentage|percent|margin|tax_rate)/i.test(
      identifier
    );

    // Determine if we should show words
    const shouldShow =
      !isExcluded &&
      (showWords !== undefined
        ? showWords
        : isNumeric);

    const rawVal = props.value !== undefined && props.value !== null ? props.value : props.defaultValue;
    const numValue =
      rawVal !== undefined && rawVal !== '' ? Number(String(rawVal).replace(/,/g, '').trim()) : undefined;

    const isValidPositiveNumber =
      shouldShow && numValue !== undefined && !isNaN(numValue) && numValue > 0;

    // Currency representation vs pure number words
    const isCurrency = showWords || !isCountOrDimension;
    const words = isValidPositiveNumber
      ? isCurrency
        ? amountToEnglishWords(numValue)
        : numberToEnglishWords(numValue)
      : null;

    const formattedInr = isCurrency && isValidPositiveNumber && numValue !== undefined
      ? formatInrCurrency(numValue)
      : null;

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label htmlFor={inputId} className="block text-xs font-semibold text-slate-700">
            {label}
            {props.required && <span className="text-rose-500 ml-0.5">*</span>}
          </label>
        )}
        <div className="relative rounded-md shadow-subtle">
          {leftIcon && (
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              {leftIcon}
            </div>
          )}
          <input
            id={inputId}
            ref={ref}
            className={`
              block w-full rounded-md border text-sm transition-colors
              ${leftIcon ? 'pl-9' : 'pl-3'}
              ${rightIcon ? 'pr-9' : 'pr-3'}
              py-2
              ${
                error
                  ? 'border-rose-400 text-rose-900 placeholder-rose-300 focus:border-rose-500 focus:ring-rose-500'
                  : 'border-slate-300 text-slate-900 placeholder-slate-400 focus:border-[#184E9C] focus:ring-[#184E9C]'
              }
              disabled:bg-slate-50 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed
              focus:outline-none focus:ring-1
              ${className}
            `}
            {...props}
          />
          {rightIcon && (
            <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-400">
              {rightIcon}
            </div>
          )}
        </div>

        {/* Live Number-to-Words Box */}
        {words && (
          <div
            className={`p-2 rounded-lg text-xs animate-in fade-in transition-all ${
              isCurrency
                ? 'bg-emerald-50/95 border border-emerald-200 shadow-2xs'
                : 'bg-blue-50/95 border border-blue-200 shadow-2xs'
            }`}
          >
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider mb-0.5">
              <span className={isCurrency ? 'text-emerald-800' : 'text-[#184E9C]'}>
                {isCurrency ? 'Amount in Words:' : 'In Words:'}
              </span>
              {formattedInr && (
                <span className="font-mono text-slate-900 font-extrabold bg-white/80 px-1.5 py-0.5 rounded border border-emerald-200/60">
                  {formattedInr}
                </span>
              )}
            </div>
            <p
              className={`font-bold text-[11px] leading-snug mt-0.5 ${
                isCurrency ? 'text-emerald-950' : 'text-slate-900'
              }`}
            >
              {words}
            </p>
          </div>
        )}

        {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
        {!error && helperText && <p className="text-xs text-slate-500">{helperText}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';


