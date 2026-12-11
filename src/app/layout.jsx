import { GeistSans } from 'geist/font/sans';
import '@/styles/globals.css';

export const metadata = { title: { default: 'WATCHTOWER', template: '%s · WATCHTOWER' }, description: 'Private CCTV monitoring', robots: { index: false, follow: false } };
export const viewport = { themeColor: '#090D12' };

export default function RootLayout({ children }) {
  return <html lang="en" data-theme="dark" className={GeistSans.className}><body className="min-h-screen">{children}</body></html>;
}
