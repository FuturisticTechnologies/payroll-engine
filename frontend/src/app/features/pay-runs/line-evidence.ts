import { PayRunLine, PayrollLineItem } from '../../core/services/api.service';

const FIGURE_LABELS: Record<string, string> = {
  base_salary: 'Base salary',
  additional_earnings: 'Additional earnings',
  gross_pay: 'Gross pay',
  total_deductions: 'Total deductions',
  net_pay: 'Net pay',
};

const ORIGIN_LABELS: Record<string, string> = {
  contract: 'Contract',
  manual_adjustment: 'Manual adjustment',
  engine: 'Calculated by the engine',
};

export function figureLabel(figure: string): string {
  return FIGURE_LABELS[figure] ?? figure.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/** Plain-English origin of a line item; anything unrecognised is called out as unknown. */
export function originLabel(origin: string | null | undefined): string {
  return (origin && ORIGIN_LABELS[origin]) || 'Unknown source';
}

/** `'1234.50'` -> `123450`. Whole pence, so sums are exact. */
export function toPence(value: string | number): number {
  return Math.round(Number(value) * 100);
}

export interface FigureView {
  figure: string;
  label: string;
  amount: string;
  /** The line items this figure is made up of, in the order the API traced them. */
  items: PayrollLineItem[];
  /** Codes of traced items that are not on the line (should not happen). */
  missingCodes: string[];
  /** The API found no items to back this figure. */
  untraced: boolean;
  /** The traced items do not add up to the figure. */
  mismatch: boolean;
}

function signedSum(figure: string, items: readonly PayrollLineItem[]): number {
  return items.reduce((sum, item) => {
    const pence = toPence(item.amount);
    return sum + (figure === 'net_pay' && item.item_type === 'deduction' ? -pence : pence);
  }, 0);
}

/** One entry per traced figure, with its items resolved from the line. */
export function figureViews(line: PayRunLine): FigureView[] {
  const byId = new Map(line.items.map((item) => [item.id, item]));
  return (line.evidence ?? []).map((trace) => {
    const items = trace.item_ids.map((id) => byId.get(id)).filter((i): i is PayrollLineItem => !!i);
    const missingCodes = trace.item_ids
      .map((id, index) => (byId.has(id) ? null : (trace.item_codes[index] ?? id)))
      .filter((code): code is string => code !== null);
    const untraced = trace.item_ids.length === 0;
    const mismatch =
      !untraced && missingCodes.length === 0 && signedSum(trace.figure, items) !== toPence(trace.amount);
    return {
      figure: trace.figure,
      label: figureLabel(trace.figure),
      amount: trace.amount,
      items,
      missingCodes,
      untraced,
      mismatch,
    };
  });
}
