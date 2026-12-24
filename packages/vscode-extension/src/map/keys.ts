const DIRECTIONS: Record<string, readonly [number, number]> = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

/** Moves the focus to the nearest control in the direction of an arrow key. Answers whether there was one. */
export function moveFocus(body: HTMLElement, key: string): boolean {
  const direction = DIRECTIONS[key];
  const active = document.activeElement;
  if (direction === undefined || (active !== null && active !== document.body && !body.contains(active))) return false;
  const start = active === null || active === document.body || active === body ? undefined : active.getBoundingClientRect();
  const from = start === undefined ? { x: 0, y: body.getBoundingClientRect().top } : { x: start.left + start.width / 2, y: active?.matches('.card') ? start.top : start.top + start.height / 2 };
  let best: HTMLElement | undefined;
  let distance = Infinity;
  for (const control of body.querySelectorAll<HTMLElement>('button:not([hidden]), summary, a[href]')) {
    if (control === active || control.offsetParent === null) continue;
    const box = control.getBoundingClientRect();
    const x = box.left + box.width / 2 - from.x;
    const y = box.top + box.height / 2 - from.y;
    const ahead = x * direction[0] + y * direction[1];
    const aside = Math.abs(x * direction[1]) + Math.abs(y * direction[0]);
    // Beside, not above: the control at the end of a row is nearer than the row under it.
    if (direction[0] !== 0 && aside > ahead) continue;
    if (ahead > 4 && ahead + aside * 2 < distance) {
      distance = ahead + aside * 2;
      best = control;
    }
  }
  if (best === undefined) return false;
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: 'nearest' });
  return true;
}
