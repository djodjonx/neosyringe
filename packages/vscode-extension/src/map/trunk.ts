const TIP = (name: string): string => `<marker id="tip-${name}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path class="tip ${name}" d="M0 .5 7.5 4 0 7.5z"/></marker>`;

/** Where the shared line runs, on the left of the frames. */
const RAIL = 16;
/** The line meets a frame at its title. */
const TITLE = 14;

interface End {
  x: number;
  y: number;
  lost: boolean;
}

/** One line from every frame above to the service, and one from the service to every frame below. Read from the page: the frames have the height of what they hold. */
export function drawTrunk(view: HTMLElement): void {
  const svg = view.querySelector('svg');
  const box = view.querySelector('.centre .box')?.getBoundingClientRect();
  if (svg === null || box === undefined) return;
  const origin = view.getBoundingClientRect();
  const [left, top, middle] = [box.left - origin.left, box.top - origin.top, box.top - origin.top + box.height / 2];
  const ends = (side: string): End[] => [...view.querySelectorAll<HTMLElement>(`[data-side=${side}] .frame`)].map((frame) => {
    const rect = frame.getBoundingClientRect();
    return { x: rect.left - origin.left, y: rect.top - origin.top + TITLE, lost: frame.classList.contains('lost') };
  });
  const line = (state: string, path: string, tip: boolean): string => `<path class="ln ${state}" d="${path}"${tip ? ` marker-end="url(#tip-${state})"` : ''}/>`;
  const own = view.querySelector('.centre .lost') === null ? 'lit' : 'lost';
  const [first, ...others] = ends('users');
  const above = first === undefined ? [] : [
    line(own, `M${first.x} ${first.y}H${RAIL + 5}Q${RAIL} ${first.y} ${RAIL} ${first.y + 5}V${middle - 5}Q${RAIL} ${middle} ${RAIL + 5} ${middle}H${left - 1}`, true),
    ...others.map(({ x, y }) => line(own, `M${x} ${y}H${RAIL}`, false)),
  ];
  const [start, turn] = [left + 22, top + box.height + 9];
  const below = ends('needs').map(({ x, y, lost }) => line(lost ? 'lost' : 'lit', `M${start} ${top + box.height}V${turn - 4}Q${start} ${turn} ${start - 4} ${turn}H${RAIL + 5}Q${RAIL} ${turn} ${RAIL} ${turn + 5}V${y - 5}Q${RAIL} ${y} ${RAIL + 5} ${y}H${x - 1}`, true));
  svg.innerHTML = `<defs>${TIP('lit')}${TIP('lost')}</defs>${above.join('')}${below.join('')}`;
}
