// Dzień sesji ze znacznika czasu Yahoo, w czasie giełdy. W UTC sesja w Sydney
// (start o 10:00, czyli 23:00 UTC) wypadała dzień wcześniej. meta: chart.result[0].meta.
export const sessionDate = (ts, meta) => new Date((ts + (meta?.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10);
