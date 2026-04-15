interface SkeletonProps {
  className?: string;
}

export default function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      className={`rounded-sm bg-bg-hover animate-skeleton-pulse ${className}`}
      aria-hidden="true"
    />
  );
}
