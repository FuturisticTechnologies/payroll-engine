/** Focuses the first field in `root` marked invalid; returns true if one was found. */
export function focusFirstInvalid(root: HTMLElement): boolean {
  const target = root.querySelector<HTMLElement>('[aria-invalid="true"]');
  target?.focus();
  return target !== null;
}
