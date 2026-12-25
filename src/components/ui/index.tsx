import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  QrCode,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { isSafeImageUrl } from '../../lib/domainRules';

/* -------------------------------------------------------------------------- */
/* Brand Logo                                                                 */
/* -------------------------------------------------------------------------- */

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export function BrandLogo({ variant = 'light', compact = false }: BrandLogoProps) {
  const isDark = variant === 'dark';
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <span
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-150 ${
          isDark
            ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35'
            : 'bg-teal-700 text-white shadow-[0_2px_6px_rgba(20,92,69,0.22)]'
        }`}
        aria-hidden="true"
      >
        <QrCode className="w-[18px] h-[18px]" />
      </span>
      {!compact && (
        <span
          className={`font-display text-lg font-bold tracking-tight ${
            isDark ? 'text-white' : 'text-navy-900'
          }`}
        >
          Quick Serve QR
        </span>
      )}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Button                                                                     */
/* -------------------------------------------------------------------------- */

export type ButtonVariant = 'primary' | 'navy' | 'secondary' | 'ghost' | 'danger' | 'subtle';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-[0_1px_2px_rgba(15,23,42,0.12)] border border-transparent',
  navy:
    'bg-navy-900 hover:bg-navy-800 active:bg-navy-950 text-white shadow-[0_1px_2px_rgba(15,23,42,0.16)] border border-transparent',
  secondary:
    'bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 border border-slate-300/90 shadow-[0_1px_1px_rgba(15,23,42,0.03)]',
  ghost:
    'bg-transparent hover:bg-slate-100 text-slate-600 hover:text-navy-900 border border-transparent',
  danger:
    'bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white border border-transparent shadow-xs',
  subtle:
    'bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200/70',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-xs font-semibold rounded-lg gap-1.5',
  md: 'h-10 px-4 text-sm font-semibold rounded-lg gap-2',
  lg: 'h-12 px-6 text-sm font-semibold rounded-xl gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  leftIcon,
  rightIcon,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center whitespace-nowrap shrink-0 touch-manipulation transition-all duration-150 ease-crisp cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : leftIcon}
      <span>{children}</span>
      {!loading && rightIcon}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Inputs, Selects & Form Fields                                              */
/* -------------------------------------------------------------------------- */

const BASE_INPUT_CLASSES =
  'w-full px-3.5 py-2.5 text-base sm:text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 transition-colors duration-150 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 disabled:bg-slate-100 disabled:text-slate-500';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = '', ...props }, ref) {
    return <input ref={ref} className={`${BASE_INPUT_CLASSES} ${className}`} {...props} />;
  }
);

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className = '', children, ...props }, ref) {
    return (
      <select ref={ref} className={`${BASE_INPUT_CLASSES} ${className}`} {...props}>
        {children}
      </select>
    );
  }
);

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className = '', ...props }, ref) {
    return <textarea ref={ref} className={`${BASE_INPUT_CLASSES} min-h-[84px] ${className}`} {...props} />;
  }
);

interface FormFieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function FormField({ id, label, hint, error, required, children, className = '' }: FormFieldProps) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-semibold text-slate-700">
          {label}
          {required && <span className="text-rose-600 ml-0.5">*</span>}
        </label>
        {hint && <span className="text-[11px] text-slate-500">{hint}</span>}
      </div>
      {children}
      {error && (
        <p role="alert" className="text-xs font-medium text-rose-600">
          {error}
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Cards & Page Header                                                        */
/* -------------------------------------------------------------------------- */

interface CardProps {
  children: React.ReactNode;
  className?: string;
}

export function Card({ children, className = '' }: CardProps) {
  return (
    <section
      className={`bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(20,29,25,0.04)] ${className}`}
    >
      {children}
    </section>
  );
}

interface CardHeaderProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

export function CardHeader({ title, subtitle, action, icon, className = '' }: CardHeaderProps) {
  return (
    <div
      className={`px-4 sm:px-5 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && <span className="text-teal-700 shrink-0">{icon}</span>}
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-navy-900 truncate">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5 line-clamp-2 sm:truncate">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="max-w-full shrink-0">{action}</div>}
    </div>
  );
}

interface PageHeaderProps {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-2xl sm:text-[1.75rem] font-bold tracking-tight text-navy-900 leading-tight">
          {title}
        </h1>
        {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 max-w-full">{actions}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Segmented Filter Tabs                                                      */
/* -------------------------------------------------------------------------- */

interface SegmentedTabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface SegmentedTabsProps<T extends string> {
  options: Array<SegmentedTabOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = 'Filter options',
  className = '',
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200/70 rounded-xl overflow-x-auto max-w-full scroll-smooth touch-pan-x no-scrollbar ${className}`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              active
                ? 'bg-white text-teal-800 shadow-[0_1px_2px_rgba(20,29,25,0.08)]'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  active ? 'text-teal-700' : 'text-slate-400'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Semantic Status Indicator (Accessible Color + Label, No Pill Spam)         */
/* -------------------------------------------------------------------------- */

export type StatusTone = 'teal' | 'emerald' | 'amber' | 'rose' | 'sky' | 'slate' | 'navy';

const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
  teal: 'text-teal-800 bg-teal-50/90 border-teal-200/80',
  emerald: 'text-emerald-800 bg-emerald-50/90 border-emerald-200/80',
  amber: 'text-amber-800 bg-amber-50/90 border-amber-200/80',
  rose: 'text-rose-800 bg-rose-50/90 border-rose-200/80',
  sky: 'text-sky-800 bg-sky-50/90 border-sky-200/80',
  slate: 'text-slate-700 bg-slate-100 border-slate-200',
  navy: 'text-navy-900 bg-slate-100 border-slate-300',
};

interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  icon?: React.ReactNode;
  className?: string;
}

export function StatusBadge({ tone, label, icon, className = '' }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold rounded-md border whitespace-nowrap ${STATUS_TONE_CLASSES[tone]} ${className}`}
    >
      {icon}
      <span>{label}</span>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Alerts, Empty States & Skeletons                                           */
/* -------------------------------------------------------------------------- */

interface AlertBannerProps {
  tone: 'error' | 'success' | 'warning' | 'info';
  title?: string;
  message: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?: () => void;
}

const ALERT_STYLES = {
  error: {
    wrap: 'bg-rose-50 border-rose-200 text-rose-900',
    icon: <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />,
    role: 'alert' as const,
  },
  success: {
    wrap: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />,
    role: 'status' as const,
  },
  warning: {
    wrap: 'bg-amber-50 border-amber-200 text-amber-950',
    icon: <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />,
    role: 'status' as const,
  },
  info: {
    wrap: 'bg-teal-50/70 border-teal-200 text-navy-900',
    icon: <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />,
    role: 'status' as const,
  },
};

export function AlertBanner({ tone, title, message, action, onDismiss }: AlertBannerProps) {
  const cfg = ALERT_STYLES[tone];
  return (
    <div
      role={cfg.role}
      className={`border rounded-xl px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 text-sm ${cfg.wrap}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        {cfg.icon}
        <div className="min-w-0 flex-1 space-y-0.5">
          {title && <div className="font-semibold text-sm">{title}</div>}
          <div className="text-sm leading-relaxed">{message}</div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="p-1 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="bg-white border border-slate-200/90 rounded-xl px-6 py-12 text-center flex flex-col items-center justify-center gap-3">
      <div className="w-12 h-12 rounded-xl bg-slate-100 text-teal-700 flex items-center justify-center">
        {icon}
      </div>
      <div className="space-y-1 max-w-sm">
        <p className="font-display text-base font-bold text-navy-900">{title}</p>
        <p className="text-sm text-slate-500 leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export function LoadingSkeleton({ rows = 3, heightClass = 'h-24' }: { rows?: number; heightClass?: string }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className={`${heightClass} bg-white border border-slate-200/80 rounded-xl animate-pulse`}
        />
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Reusable Modal Dialog                                                      */
/* -------------------------------------------------------------------------- */

interface ModalDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export function ModalDialog({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = 'max-w-2xl',
  children,
}: ModalDialogProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qs-modal-title"
    >
      <div
        className="fixed inset-0 bg-navy-950/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 w-full ${maxWidthClass} bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col`}
      >
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id="qs-modal-title" className="font-display text-lg font-bold text-navy-900">
              {title}
            </h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-navy-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Zero-Broken-Image SafeImage Component                                      */
/* -------------------------------------------------------------------------- */

interface SafeImageProps {
  src?: string;
  alt: string;
  fallbackTitle?: string;
  fallbackSubtitle?: string;
  className?: string;
  priority?: boolean;
}

export function SafeImage({
  src,
  alt,
  fallbackTitle,
  fallbackSubtitle,
  className = 'w-full h-full object-cover',
  priority = false,
}: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || !isSafeImageUrl(src) || failed) {
    return (
      <div className="w-full h-full bg-gradient-to-br from-slate-100 via-white to-teal-50/80 p-5 flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] font-medium text-teal-800">
            {fallbackSubtitle || 'Quick Serve QR'}
          </span>
          <UtensilsCrossed className="w-4 h-4 text-teal-700/50" aria-hidden="true" />
        </div>
        <div className="font-display text-base font-bold text-navy-900 leading-snug line-clamp-2">
          {fallbackTitle || alt}
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
