import { Pipe, PipeTransform } from '@angular/core';

import { EMPTY_VALUE } from './uk-currency.pipe';

const MASK = '•• •• •• ••';

/** `AB123456C` -> `AB 12 34 56 C` (groups as HMRC prints them). Unexpected input is returned trimmed. */
export function formatNiNumber(value: string): string {
  const compact = value.replace(/\s+/g, '').toUpperCase();
  const match = /^([A-Z]{2})(\d{2})(\d{2})(\d{2})([A-Z])$/.exec(compact);
  return match ? `${match[1]} ${match[2]} ${match[3]} ${match[4]} ${match[5]}` : value.trim();
}

/**
 * Hides everything except the final suffix letter: `AB123456C` -> `•• •• •• •• C`.
 * The prefix and digits never reach the DOM, so they cannot be copied or read off the page.
 */
export function maskNiNumber(value: string | null | undefined): string {
  if (!value) {
    return EMPTY_VALUE;
  }
  const suffix = value.replace(/\s+/g, '').slice(-1).toUpperCase();
  return `${MASK} ${suffix}`;
}

@Pipe({ name: 'niMask', standalone: true })
export class NiMaskPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return maskNiNumber(value);
  }
}
