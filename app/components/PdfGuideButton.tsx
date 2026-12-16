"use client";

import type { IntegrationGuide } from "@/lib/integration-guides";

type PdfGuideTone = "indigo" | "cyan" | "slate";
type PdfGuideSize = "xs" | "sm";

const SIZE_CLASSES: Record<PdfGuideSize, string> = {
  xs: "rounded-lg px-2 py-1 text-[11px] gap-1.5",
  sm: "rounded-xl px-3 py-1.5 text-xs gap-2",
};

interface PdfGuideButtonProps {
  guide: IntegrationGuide;
  label?: string;
  tone?: PdfGuideTone;
  size?: PdfGuideSize;
  className?: string;
}

export function PdfGuideButton({
  guide,
  label,
  size = "xs",
  className = "",
}: PdfGuideButtonProps) {
  const displayLabel = (label || guide.label).replace(/\s*\(PDF\)\s*$/i, "");

  return (
    <a
      href={guide.href}
      target="_blank"
      rel="noopener noreferrer"
      title={guide.title}
      className={`inline-flex shrink-0 items-center border border-slate-300 bg-white font-bold text-slate-800 shadow-xs transition hover:border-red-300 hover:bg-red-50/40 hover:text-slate-950 ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black leading-none tracking-wide text-white">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
          className="h-2.5 w-2.5 shrink-0"
        >
          <path
            fillRule="evenodd"
            d="M4.5 2A1.5 1.5 0 0 0 3 3.5v13A1.5 1.5 0 0 0 4.5 18h11a1.5 1.5 0 0 0 1.5-1.5V7.621a1.5 1.5 0 0 0-.44-1.06l-4.12-4.122A1.5 1.5 0 0 0 11.378 2H4.5Zm2.25 8.5a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5Zm0 3a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5Z"
            clipRule="evenodd"
          />
        </svg>
        PDF
      </span>
      <span>{displayLabel}</span>
      <span aria-hidden="true" className="text-[10px] text-slate-400">
        ↗
      </span>
    </a>
  );
}
