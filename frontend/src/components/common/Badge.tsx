import React from 'react';

export type BadgeVariant =
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'neutral'
  | 'brand'
  | 'accent';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  size?: 'sm' | 'md';
  dot?: boolean;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'neutral',
  size = 'md',
  dot = false,
  className = '',
}) => {
  const sizeStyles = {
    sm: 'px-2 py-0.5 text-xs',
    md: 'px-2.5 py-1 text-xs font-semibold',
  };

  const variantStyles: Record<BadgeVariant, { bg: string; dotColor: string }> = {
    success: {
      bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      dotColor: 'bg-emerald-500',
    },
    warning: {
      bg: 'bg-amber-50 text-amber-800 border-amber-200',
      dotColor: 'bg-amber-500',
    },
    error: {
      bg: 'bg-rose-50 text-rose-800 border-rose-200',
      dotColor: 'bg-rose-500',
    },
    info: {
      bg: 'bg-blue-50 text-blue-900 border-blue-200',
      dotColor: 'bg-[#184E9C]',
    },
    neutral: {
      bg: 'bg-slate-100 text-slate-700 border-slate-200',
      dotColor: 'bg-slate-400',
    },
    brand: {
      bg: 'bg-blue-50 text-[#184E9C] border-blue-200',
      dotColor: 'bg-[#184E9C]',
    },
    accent: {
      bg: 'bg-orange-50 text-[#DE5D10] border-orange-200',
      dotColor: 'bg-[#F37021]',
    },
  };

  const style = variantStyles[variant];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border ${style.bg} ${sizeStyles[size]} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${style.dotColor}`} />}
      {children}
    </span>
  );
};

export const StatusBadge: React.FC<{ status: string; className?: string }> = ({
  status,
  className = '',
}) => {
  const map: Record<string, { label: string; variant: BadgeVariant }> = {
    APPROVED: { label: 'Approved', variant: 'success' },
    PENDING: { label: 'Pending Review', variant: 'warning' },
    REJECTED: { label: 'Rejected', variant: 'error' },
    VERIFIED: { label: 'Payment Verified', variant: 'success' },
    IN_PROGRESS: { label: 'In Progress', variant: 'brand' },
    PLANNED: { label: 'Planned', variant: 'info' },
    ON_HOLD: { label: 'On Hold', variant: 'warning' },
    COMPLETED: { label: 'Completed', variant: 'success' },
    CANCELLED: { label: 'Cancelled', variant: 'error' },
    RECEIVED: { label: 'Received & Verified', variant: 'success' },
    PARTIAL: { label: 'Partial Delivery', variant: 'warning' },
    DAMAGED_RETURNED: { label: 'Damaged / Returned', variant: 'error' },
    DAILY: { label: 'Daily Log', variant: 'neutral' },
    WEEKLY: { label: 'Weekly Log', variant: 'brand' },
    ADMIN: { label: 'Admin', variant: 'brand' },
    SITE_ENGINEER: { label: 'Site Engineer', variant: 'accent' },
  };

  const item = map[status] || { label: status, variant: 'neutral' };

  return (
    <Badge variant={item.variant} dot className={className}>
      {item.label}
    </Badge>
  );
};

