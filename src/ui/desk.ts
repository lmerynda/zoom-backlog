// The desktop layout's media query, apart from the modules that act on it at load (ui/inspector.ts), so Details and the
// brief band can ask it from tests too.

/** A desktop: the dock beside the map, the brief at the head of the portfolio. Matches style.css. */
export const DESK = '(min-width: 700px) and (min-height: 600px)'
