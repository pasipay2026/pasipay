type LoadingSpinnerProps = {
  label: string;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const sizeClasses = {
  sm: "h-4 w-4 border-2",
  md: "h-7 w-7 border-[3px]",
  lg: "h-10 w-10 border-4",
};

export function LoadingSpinner({
  label,
  size = "md",
  className = "",
}: LoadingSpinnerProps) {
  return (
    <div role="status" aria-live="polite" className={`inline-flex items-center gap-3 text-sm font-semibold text-[#5A5A5A] ${className}`}>
      <span className={`pasipay-spinner shrink-0 ${sizeClasses[size]}`} aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
