import type { CSSProperties, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Bao vùng dữ liệu: khi đang lọc/tải lại thì làm mờ số liệu cũ + hiện spinner,
 * tránh tưởng dữ liệu đã cập nhật.
 */
export function DataLoadingMask({
  loading,
  children,
  label = "Đang tải…",
  className,
  minHeight,
  style,
}: {
  loading: boolean;
  children: ReactNode;
  label?: string;
  className?: string;
  /** Chiều cao tối thiểu khi chưa có nội dung (lần tải đầu). */
  minHeight?: number | string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={cn("relative", className)}
      aria-busy={loading || undefined}
      style={{ ...(minHeight != null ? { minHeight } : null), ...style }}
    >
      <div
        className={cn(loading && "pointer-events-none select-none opacity-55 transition-opacity")}
      >
        {children}
      </div>
      {loading ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[color-mix(in_srgb,var(--lowest,#fff)_55%,transparent)] backdrop-blur-[1px]">
          <div className="flex items-center gap-2 rounded-full border bg-[var(--lowest,#fff)] px-3 py-2 text-sm shadow-sm">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
            <span>{label}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Chip spinner nhỏ cạnh bộ lọc. */
export function FilterLoadingChip({
  loading,
  label = "Đang tải…",
}: {
  loading: boolean;
  label?: string;
}) {
  if (!loading) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
      {label}
    </span>
  );
}
