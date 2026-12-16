import React from 'react';

interface ChipOption { label: string; value: string }
interface ChipBarProps {
  options: ChipOption[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  toggle?: boolean;
}

export const ChipBar: React.FC<ChipBarProps> = ({ options, value, onChange, label, toggle = false }) => (
  <div aria-label={label} className="flex w-full max-w-full min-w-0 gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    {options.map((option) => {
      const active = toggle ? value.split('|').includes(option.value) : value === option.value;
      return <button key={option.value} type="button" aria-pressed={active} onClick={() => {
        if (!toggle) return onChange(option.value);
        const selected = value ? value.split('|') : [];
        onChange((active ? selected.filter((item) => item !== option.value) : [...selected, option.value]).join('|'));
      }} className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-rose-300 ${active ? 'border-rose-500/50 bg-rose-500/20 text-rose-200' : 'border-slate-700 bg-slate-900 text-slate-300'}`}>{option.label}</button>;
    })}
  </div>
);
