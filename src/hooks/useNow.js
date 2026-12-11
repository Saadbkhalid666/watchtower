'use client';
import { useEffect, useState } from 'react';
/** Current time, null until mounted (avoids hydration mismatches). Pauses while the tab is hidden. */
export default function useNow(ms = 30000) {
  const [now, setNow] = useState(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => { if (!document.hidden) setNow(new Date()); }, ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
