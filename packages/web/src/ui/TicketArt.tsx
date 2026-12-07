/**
 * The ticket stub's artwork, drawn behind the room code. This is the only
 * place the ticket's look lives: to use new art, replace this SVG (or
 * return an <img> of an asset) and keep the same 280 x 80 proportions. The
 * code sits over the left part and the copy icon over the stub on the
 * right, at TICKET_STUB_FRACTION of the width.
 */

export const TICKET_ASPECT = 280 / 80
/** How much of the width, from the right, is the tear-off stub. */
export const TICKET_STUB_FRACTION = 58 / 280

const OUTLINE =
  "M16 3H212A10 10 0 0 0 232 3H264Q277 3 277 16V64Q277 77 264 77H232A10 10 0 0 0 212 77H16Q3 77 3 64V16Q3 3 16 3Z"

export function TicketArt() {
  return (
    <svg className="dt-ticket-art" viewBox="0 0 280 80" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="dt-ticket-clip">
          <path d={OUTLINE} />
        </clipPath>
      </defs>
      <g clipPath="url(#dt-ticket-clip)">
        <rect width="222" height="80" fill="#FFD166" />
        <rect x="222" width="58" height="80" fill="#D90429" />
      </g>
      <path d="M222 15V65" stroke="#14101F" strokeWidth="3" strokeDasharray="5 5" strokeLinecap="round" />
      <path d={OUTLINE} fill="none" stroke="#14101F" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  )
}
