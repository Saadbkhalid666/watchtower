import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getSettings } from '@/lib/database/db';
import AppProvider from '@/components/layout/AppProvider';
import Shell from '@/components/layout/Shell';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }) {
  const s = await getSession();
  if (!s) redirect('/login'); // server-side route protection (in addition to middleware)
  const settings = await getSettings();
  return <AppProvider session={{ email: s.email }} initialSettings={settings}><Shell>{children}</Shell></AppProvider>;
}
