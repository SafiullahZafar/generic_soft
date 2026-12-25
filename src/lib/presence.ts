/** How often an open page reports that it is still there. */
export const HEARTBEAT_MS = 20_000;
/** Browsers slow down hidden tabs to about one report a minute, so allow for that. */
export const LIVE_WINDOW_MS = 90_000;
/** A longer silence than this starts a new visit in the log. */
export const VISIT_GAP_MS = 10 * 60_000;
