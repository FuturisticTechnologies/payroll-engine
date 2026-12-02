import { Pipe, PipeTransform } from '@angular/core';

import { CatalogItem } from '../../core/services/api.service';
import { EMPTY_VALUE } from './uk-currency.pipe';

/**
 * Shows a code's catalogue label, e.g. `monthly` -> `Monthly`. Pass the
 * catalogue list from the framework (`code | catalogLabel: items`). While the
 * catalogue is loading or when a code is not listed, the code is made readable
 * (`in_progress` -> `In progress`) instead of shown raw.
 */
@Pipe({ name: 'catalogLabel', standalone: true })
export class CatalogLabelPipe implements PipeTransform {
  transform(code: string | null | undefined, items?: readonly CatalogItem[] | null): string {
    if (!code) {
      return EMPTY_VALUE;
    }
    const match = items?.find((item) => item.code === code);
    if (match) {
      return match.label;
    }
    const words = code.replace(/[_-]+/g, ' ').trim().toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
}
