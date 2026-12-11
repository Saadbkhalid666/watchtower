'use client';
import { LogIn, LogOut, ShieldAlert, Video, Pencil, Trash2, Settings, Wifi, WifiOff, PlayCircle, AlertTriangle, FlaskConical } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import { cx, TONE } from '@/components/ui';

export const EVENTS = {
  login: ['User login', LogIn, 'accent'], logout: ['User logout', LogOut, 'neutral'], login_failed: ['Failed login', ShieldAlert, 'err'],
  camera_created: ['Camera added', Video, 'accent'], camera_updated: ['Camera updated', Pencil, 'neutral'], camera_deleted: ['Camera deleted', Trash2, 'warn'],
  settings_updated: ['Settings updated', Settings, 'neutral'], agent_connected: ['Agent connected', Wifi, 'ok'], agent_disconnected: ['Agent disconnected', WifiOff, 'err'],
  camera_online: ['Camera online', Wifi, 'ok'], camera_offline: ['Camera offline', WifiOff, 'err'], stream_available: ['Stream available', PlayCircle, 'ok'],
  stream_error: ['Stream error', AlertTriangle, 'err'], agent_auth_failed: ['Agent auth failed', ShieldAlert, 'err'], test_connection: ['Connection test', FlaskConical, 'neutral'],
};

export default function ActivityList({ items }) {
  const { fmt } = useApp();
  return (
    <ul className="divide-y divide-line">
      {items.map((a) => {
        const [label, Icon, tone] = EVENTS[a.event_type] || [a.event_type, Settings, 'neutral'];
        return (
          <li key={a.id} className="flex items-start gap-3 px-4 py-3">
            <span className={cx('mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border', TONE[tone])}><Icon className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1"><p className="text-sm">{a.description}</p><p className="mt-0.5 text-xs text-mute">{label}{a.camera_name ? ` · ${a.camera_name}` : ''}</p></div>
            <time dateTime={a.created_at} title={fmt.dateTime(a.created_at)} className="shrink-0 text-xs text-ink2">{fmt.rel(a.created_at)}</time>
          </li>
        );
      })}
    </ul>
  );
}
