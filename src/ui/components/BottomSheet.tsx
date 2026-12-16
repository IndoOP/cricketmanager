import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  fullScreenMobile?: boolean;
}

export function BottomSheet({ open, onClose, title, children, fullScreenMobile = true }: BottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;
  const content = (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/75 backdrop-blur-sm" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-700 bg-[#0D1424] pb-safe shadow-2xl animate-slide-up ${fullScreenMobile ? 'max-h-[88dvh]' : 'max-h-[85dvh]'}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800/80 bg-[#0D1424] px-4 py-2.5">
          <div className="min-w-0">
            <div className="mb-1.5 h-1 w-10 rounded-full bg-slate-600 sm:hidden" />
            <h2 className="truncate font-display text-base sm:text-lg font-bold text-white">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-3.5 sm:p-4">{children}</div>
      </section>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
