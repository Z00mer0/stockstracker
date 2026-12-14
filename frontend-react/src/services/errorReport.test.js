import { describe, it, expect, vi, beforeEach } from 'vitest';

// Bez DOM — atrapy fetch/location/navigator; moduł ładowany od nowa w każdym teście.
describe('reportError', () => {
  let fetchMock;
  beforeEach(() => {
    vi.resetModules();
    fetchMock = vi.fn(() => Promise.resolve());
    globalThis.fetch = fetchMock;
    globalThis.location = { pathname: '/portfolio' };
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'test' }, configurable: true });
  });

  it('wysyła błąd z kontekstem', async () => {
    const { reportError } = await import('./errorReport.js');
    reportError(new Error('Boom'), { where: 'boundary:page' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/client-error');
    expect(JSON.parse(opts.body)).toMatchObject({ message: 'Boom', where: 'boundary:page', url: '/portfolio' });
  });
  it('ten sam błąd raz, najwyżej 5 zgłoszeń na wizytę', async () => {
    const { reportError } = await import('./errorReport.js');
    reportError(new Error('A')); reportError(new Error('A'));
    for (let i = 0; i < 10; i++) reportError(new Error(`B${i}`));
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
