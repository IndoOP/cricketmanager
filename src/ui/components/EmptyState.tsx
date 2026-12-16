import React from 'react';

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ icon, title, description, action, className = '' }) => (
  <div className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-[#0D1424]/70 p-6 text-center ${className}`}>
    {icon && <div className="mb-3 text-slate-500">{icon}</div>}
    <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">{title}</h3>
    <p className="mt-1 max-w-md text-xs text-slate-400">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export default EmptyState;
