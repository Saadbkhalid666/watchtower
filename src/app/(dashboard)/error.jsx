'use client';
import { ErrorState } from '@/components/ui';
export default function DashError({ error, reset }) { return <ErrorState message={error?.message || 'Unexpected error'} onRetry={reset} />; }
