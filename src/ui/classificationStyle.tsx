import type { Classification } from '../analysis/classify';

export const CLASSIFICATION_INFO: Record<Classification, { name: string; glyph: string }> = {
  brilliant: { name: 'Brilliant', glyph: '!!' },
  critical: { name: 'Great', glyph: '!' },
  best: { name: 'Best', glyph: '★' },
  excellent: { name: 'Excellent', glyph: '✓' },
  okay: { name: 'Good', glyph: '○' },
  theory: { name: 'Book', glyph: '📖' }, // drawn as an SVG book in MoveIcon
  forced: { name: 'Forced', glyph: '→' },
  inaccuracy: { name: 'Inaccuracy', glyph: '?!' },
  mistake: { name: 'Mistake', glyph: '?' },
  miss: { name: 'Miss', glyph: '✕' },
  blunder: { name: 'Blunder', glyph: '??' },
};

interface IconProps {
  label: Classification;
  size?: 'sm' | 'md';
  className?: string;
}

/** Round colored badge with the classification's glyph; the name is in the tooltip and for screen readers. */
export function MoveIcon({ label, size = 'sm', className = '' }: IconProps) {
  const info = CLASSIFICATION_INFO[label];
  return (
    <span className={`move-icon cls-${label} ${size} ${className}`} title={info.name} role="img" aria-label={info.name}>
      {label === 'theory' ? <BookGlyph /> : info.glyph}
    </span>
  );
}

/** An open book, drawn in the icon's text color so it matches the other glyphs. */
function BookGlyph() {
  return (
    <svg className="book-glyph" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M8 3.6C6.6 2.7 4.6 2.4 2.3 2.7v9.4c2.3-.3 4.3 0 5.7.9 1.4-.9 3.4-1.2 5.7-.9V2.7c-2.3-.3-4.3 0-5.7.9zM8 3.6v9.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
