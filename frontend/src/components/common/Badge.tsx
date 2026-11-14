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
      bg: 'bg-status-success-bg text-status-success border-status-success/30',
      dotColor: 'bg-status-success',
    },
    warning: {
      bg: 'bg-status-warning-bg text-status-warning border-status-warning/30',
      dotColor: 'bg-status-warning',
    },
    error: {
      bg: 'bg-status-error-bg text-status-error border-status-error/30',
      dotColor: 'bg-status-error',
    },
    info: {
      bg: 'bg-lavender-light text-purple-primary border-purple-primary/20',
      dotColor: 'bg-purple-primary',
    },
    neutral: {
      bg: 'bg-surface-bg text-content-secondary border-border-default',
      dotColor: 'bg-content-secondary',
    },
    brand: {
      bg: 'bg-lavender-light text-purple-primary border-purple-primary/20',
      dotColor: 'bg-purple-primary',
    },
    accent: {
      bg: 'bg-status-warning-bg text-status-warning border-status-warning/30',
      dotColor: 'bg-status-warning',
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

