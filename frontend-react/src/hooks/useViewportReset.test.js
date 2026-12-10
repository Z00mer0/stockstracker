import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetViewport } from './useViewportReset.js';

// Testy bez DOM (środowisko node) — atrapy window/document.
describe('resetViewport', () => {
  let scrollTo;
  const setup = ({ scrollY = 0, offsetTop = 0, typing = false } = {}) => {
    scrollTo = vi.fn();
    globalThis.window = { scrollY, scrollX: 0, visualViewport: { offsetTop }, scrollTo };
    globalThis.document = { activeElement: { matches: () => typing } };
  };
  beforeEach(() => setup());
  afterEach(() => { delete globalThis.window; delete globalThis.document; });

  it('przesunięty dokument wraca na górę', () => {
    setup({ scrollY: 80 });
    resetViewport();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });
  it('przesunięty visualViewport (iOS po klawiaturze) też', () => {
    setup({ offsetTop: 47 });
    resetViewport();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });
  it('podczas pisania nie rusza (iOS przesuwa widok nad klawiaturę)', () => {
    setup({ scrollY: 120, typing: true });
    resetViewport();
    expect(scrollTo).not.toHaveBeenCalled();
  });
  it('bez przesunięcia nic nie robi', () => {
    resetViewport();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
