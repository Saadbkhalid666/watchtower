export function makeFmt(s) {
  const tz = s.timeZone, h12 = s.timeFormat === '12h';
  const parts = (d, o) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o }).formatToParts(new Date(d)).map((p) => [p.type, p.value]));
  const date = (d) => {
    if (!d) return '—';
    const p = parts(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
    return s.dateFormat === 'YYYY-MM-DD' ? `${p.year}-${p.month}-${p.day}` : s.dateFormat === 'MM/DD/YYYY' ? `${p.month}/${p.day}/${p.year}` : `${p.day}/${p.month}/${p.year}`;
  };
  const time = (d, sec = false) => d ? new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}), hourCycle: h12 ? 'h12' : 'h23' }).format(new Date(d)) : '—';
  const dateTime = (d) => d ? `${date(d)} ${time(d)}` : 'Never';
  const hour = (d) => Number(parts(d, { hour: '2-digit', hourCycle: 'h23' }).hour);
  const greeting = (d) => { const h = hour(d); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
  const rel = (d) => {
    if (!d) return 'Never';
    const sec = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
    if (sec < 60) return 'just now';
    if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
    if (sec < 86400) return `${Math.floor(sec / 3600)} h ago`;
    return dateTime(d);
  };
  return { date, time, dateTime, greeting, rel };
}
