// Lista do schowania w danych portfela (np. transakcje sprzed importu) skompresowana do tekstu:
// kilka tysięcy transakcji to ponad 1 MB, a po kompresji kilka razy mniej. Starsza przeglądarka — bez zmian.
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function pack(list) {
  if (typeof CompressionStream === 'undefined') return list;
  const bytes = await through(new TextEncoder().encode(JSON.stringify(list)), new CompressionStream('gzip'));
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { gz: btoa(text) };
}

export async function unpack(packed) {
  if (!packed?.gz) return packed ?? [];
  const bytes = Uint8Array.from(atob(packed.gz), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip'))));
}
