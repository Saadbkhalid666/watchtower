'use client';
import { Button, ErrorState } from '@/components/ui';
export default function GlobalError({ error, reset }) {
  return <div className="mx-auto max-w-lg p-6 pt-24"><ErrorState message={error?.message || 'Unexpected error'} onRetry={reset} /></div>;
}
