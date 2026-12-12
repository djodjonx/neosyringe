/** The nine circuit traces of the hero (viewBox 0 0 560 480): a path each, and the circle at its end. */
export const TRACES: { d: string; end: [number, number] }[] = [
  { d: 'M0 92H118L168 142H196', end: [196, 142] },
  { d: 'M0 300H92L140 252H168', end: [168, 252] },
  { d: 'M10 430H150L188 392', end: [188, 392] },
  { d: 'M560 70H432L384 118H362', end: [362, 118] },
  { d: 'M560 262H462L430 294H398', end: [398, 294] },
  { d: 'M550 430H420L382 392', end: [382, 392] },
  { d: 'M238 0V58L268 88', end: [268, 88] },
  { d: 'M352 480V420L322 390', end: [322, 390] },
  { d: 'M140 0V40L180 80', end: [180, 80] },
]

/** The pulse runs along the first six. */
export const PULSED = 6
