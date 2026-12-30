import type { CSSProperties } from 'react';

/**
 * Preserve component layout while allowing existing
 * KagoHC Bootstrap classes to control appearance.
 */
export function attendanceLayoutStyle(
  style: CSSProperties | null | undefined
): CSSProperties | undefined {
  if (!style) return undefined;

  const result = { ...style };

  delete result.background;
  delete result.backgroundColor;
  delete result.backgroundImage;
  delete result.color;
  delete result.border;
  delete result.borderColor;
  delete result.borderWidth;
  delete result.borderStyle;
  delete result.borderRadius;
  delete result.boxShadow;
  delete result.fontFamily;
  delete result.fontWeight;
  delete result.fontSize;
  delete result.letterSpacing;

  return result;
}
