import Link from 'next/link';
export default function NotFound() {
  return <div className="grid min-h-screen place-items-center p-6 text-center"><div><p className="text-5xl font-semibold text-accent">404</p><p className="mt-2 text-ink2">That page does not exist.</p><Link href="/overview" className="mt-5 inline-block rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-bg">Back to overview</Link></div></div>;
}
