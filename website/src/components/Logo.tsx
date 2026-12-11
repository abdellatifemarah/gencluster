/** Two interlocking rings: clean vector geometry redrawn from the approved design. */
export function Logo() {
  return (
    <svg viewBox="0 0 62 36" fill="none" aria-hidden="true" focusable="false">
      <circle cx="19" cy="18" r="17" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="43" cy="18" r="17" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

export function StarGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true" focusable="false">
      <path
        d="M12 2.5l1.6 6.2a2.4 2.4 0 0 0 1.7 1.7l6.2 1.6-6.2 1.6a2.4 2.4 0 0 0-1.7 1.7L12 21.5l-1.6-6.2a2.4 2.4 0 0 0-1.7-1.7L2.5 12l6.2-1.6a2.4 2.4 0 0 0 1.7-1.7L12 2.5z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path
        d="M5.5 5.5l2.4 2.4M18.5 5.5l-2.4 2.4M5.5 18.5l2.4-2.4M18.5 18.5l-2.4-2.4"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeLinecap="round"
      />
    </svg>
  );
}
