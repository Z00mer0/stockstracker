import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetViewport, viewportGap } from './useViewportReset.js';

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

describe('viewportGap', () => {
  // iPhone 17 Pro Max: ekran 440 × 956 pt
  const setup = ({ standalone = true, w = 440, h = 956, typing = false } = {}) => {
    globalThis.window = { innerWidth: w, innerHeight: h, screen: { width: 440, height: 956 }, navigator: { standalone }, matchMedia: () => ({ matches: false }) };
    globalThis.document = { activeElement: { matches: () => typing } };
  };
  afterEach(() => { delete globalThis.window; delete globalThis.document; });

  it('okno niższe o pasek stanu → brakująca wysokość', () => {
    setup({ h: 956 - 62 });
    expect(viewportGap()).toBe(62);
  });
  it('innerHeight pełne, ale przypięte elementy kończą się wyżej → też brak', () => {
    setup();
    expect(viewportGap(894)).toBe(62);
  });
  it('okno na cały ekran → 0', () => {
    setup();
    expect(viewportGap()).toBe(0);
  });
  it('w przeglądarce (nie PWA) nic nie poprawia — pasek Safari to nie błąd', () => {
    setup({ standalone: false, h: 800 });
    expect(viewportGap()).toBe(0);
  });
  it('poziomo: porównuje z szerokością ekranu jako wysokością', () => {
    setup({ w: 956, h: 440 - 20 });
    expect(viewportGap()).toBe(20);
  });
  it('duża różnica albo inna szerokość (iPad w podzielonym widoku) → 0', () => {
    setup({ h: 600 });
    expect(viewportGap()).toBe(0);
    setup({ w: 320, h: 900 });
    expect(viewportGap()).toBe(0);
  });
  it('podczas pisania bez zmian (null)', () => {
    setup({ h: 900, typing: true });
    expect(viewportGap()).toBeNull();
  });
});
