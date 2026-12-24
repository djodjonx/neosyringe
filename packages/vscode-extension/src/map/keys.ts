const DIRECTIONS: Record<string, readonly [number, number]> = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

/** Moves the focus to the nearest control of `area` in the direction of an arrow key. Answers whether there was one. */
export function moveFocus(area: HTMLElement, key: string): boolean {
  const direction = DIRECTIONS[key];
  const active = document.activeElement;
  if (direction === undefined) return false;
  const start = active === null || active === area || !area.contains(active) ? undefined : active.getBoundingClientRect();
  const from = start === undefined ? { x: 0, y: area.getBoundingClientRect().top } : { x: start.left + start.width / 2, y: start.top + start.height / 2 };
  let best: HTMLElement | undefined;
  let distance = Infinity;
  for (const control of area.querySelectorAll<HTMLElement>('button, summary, a[href]')) {
    if (control === active || control.offsetParent === null) continue;
    const box = control.getBoundingClientRect();
    const x = box.left + box.width / 2 - from.x;
    const y = box.top + box.height / 2 - from.y;
    const ahead = x * direction[0] + y * direction[1];
    const aside = Math.abs(x * direction[1]) + Math.abs(y * direction[0]);
    // Beside, not above: the control at the end of a row is nearer than the row under it.
    if (direction[0] !== 0 && aside > ahead) continue;
    if (ahead > 4 && ahead + aside * 0.6 < distance) {
      distance = ahead + aside * 0.6;
      best = control;
    }
  }
  if (best === undefined) return false;
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}
