import { useId } from "react";

export function BrandMark({ className = "" }: { readonly className?: string }) {
  const maskId = `kilby-die-${useId().replace(/:/g, "")}`;
  return (
    <svg className={className} viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <mask id={maskId}>
        <rect width="96" height="96" fill="white" />
        <rect x="56" y="56" width="16" height="16" rx="3.5" fill="black" />
      </mask>
      <path
        d="M34 12 H66 A18 18 0 0 1 84 30 V66 A18 18 0 0 1 66 84 H30 A18 18 0 0 1 12 66 V34 Z"
        fill="currentColor"
        mask={`url(#${maskId})`}
      />
    </svg>
  );
}
