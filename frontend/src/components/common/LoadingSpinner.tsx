import React from 'react';
import { Loader2 } from 'lucide-react';

export const LoadingSpinner: React.FC<{
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ label = 'Loading...', size = 'md', className = '' }) => {
  const sizeMap = {
    sm: 'w-4 h-4',
    md: 'w-6 h-6',
    lg: 'w-10 h-10',
  };

  return (
    <div className={`flex flex-col items-center justify-center py-10 gap-3 text-slate-500 ${className}`}>
      <Loader2 className={`${sizeMap[size]} animate-spin text-[#184E9C]` } />
      {label && <p className="text-xs font-medium text-slate-500">{label}</p>}
    </div>
  );
};

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => {
  return (
    <div className="w-full animate-pulse space-y-3 p-4">
      <div className="h-8 bg-slate-200 rounded w-full mb-4" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex gap-4">
          <div className="h-6 bg-slate-100 rounded w-1/4" />
          <div className="h-6 bg-slate-100 rounded w-1/3" />
          <div className="h-6 bg-slate-100 rounded w-1/6" />
          <div className="h-6 bg-slate-100 rounded w-1/4" />
        </div>
      ))}
    </div>
  );
};

