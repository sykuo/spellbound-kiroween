/**
 * Small, pure keyboard rules for the product route (no React), kept here so they can be tested.
 */

/** A keyboard Retry that would discard something made must be pressed twice within this long (milliseconds). */
export const RETRY_CONFIRM_MS = 2500;
/** A Caps Lock keyup this soon after its keydown is the same press, not a second one (milliseconds). */
export const CAPS_SAME_PRESS_MS = 1000;

/**
 * Should this Retry press only arm the retry (asking for a second press) rather than retry now?
 * `losing`: something made would be discarded. `armedAt`: when the first press was (0 = none). `now`: this press.
 */
export function needsSecondPress(losing: boolean, armedAt: number, now: number): boolean {
  if (!losing) return false;
  return !armedAt || now - armedAt > RETRY_CONFIRM_MS;
}

/**
 * Is this Caps Lock keyup part of the press whose keydown was already handled? Windows sends keydown then keyup for
 * each press; macOS sends only a keydown when Caps Lock turns on and only a keyup when it turns off.
 * `downAt`: when the last keydown was handled (0 = none pending).
 */
export function capsKeyupIsSamePress(downAt: number, now: number): boolean {
  return downAt > 0 && now - downAt < CAPS_SAME_PRESS_MS;
}
