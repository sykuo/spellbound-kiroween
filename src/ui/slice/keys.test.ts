import { describe, expect, it } from 'vitest';
import { CAPS_SAME_PRESS_MS, RETRY_CONFIRM_MS, capsKeyupIsSamePress, needsSecondPress } from './keys';

describe('keyboard Retry safeguard', () => {
  it('retries at once when nothing made would be lost', () => {
    expect(needsSecondPress(false, 0, 5000)).toBe(false);
  });
  it('asks for a second press before discarding a melody or rhythm', () => {
    expect(needsSecondPress(true, 0, 5000)).toBe(true);
  });
  it('a second press soon after the first retries', () => {
    expect(needsSecondPress(true, 5000, 5000 + RETRY_CONFIRM_MS - 1)).toBe(false);
  });
  it('a press long after the first asks again', () => {
    expect(needsSecondPress(true, 5000, 5000 + RETRY_CONFIRM_MS + 1)).toBe(true);
  });
});

describe('Caps Lock on Windows and macOS', () => {
  it('a keyup right after its keydown is the same press (Windows)', () => {
    expect(capsKeyupIsSamePress(1000, 1080)).toBe(true);
  });
  it('a keyup with no keydown pending is a press of its own (macOS turning Caps Lock off)', () => {
    expect(capsKeyupIsSamePress(0, 9000)).toBe(false);
  });
  it('a keyup long after a keydown is a separate press', () => {
    expect(capsKeyupIsSamePress(1000, 1000 + CAPS_SAME_PRESS_MS + 1)).toBe(false);
  });
});
