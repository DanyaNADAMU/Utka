'use client';

import React, { useState, useEffect } from 'react';
import { useTranslation } from '@/i18n/LanguageProvider';
import { formatDateTime } from '@/lib/formatDate';
import CopyButton from "./CopyButton";
import Link from 'next/link';

interface UuidHistoryItem {
  id: string;
  inboundTag: string;
  xrayUuid: string;
  createdAt: Date;
  status?: 'ACTIVE' | 'EXPIRING' | 'EXPIRED';
  expiresAt?: Date | null;
}

const formatBytes = (bytes: string | number) => {
  const b = Number(bytes);
  if (b === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(b) / Math.log(k));
  return parseFloat((b / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const formatSpeed = (bytesPerSec: string | number) => {
  return formatBytes(bytesPerSec) + '/s';
};

export default function UuidHistoryViewer({ history }: { history: UuidHistoryItem[] }) {
  const dict = useTranslation();
  const [traffic, setTraffic] = useState<Record<string, any>>({});

  useEffect(() => {
    let timeoutId: NodeJS.Timeout;
    let isFetching = false;
    
    const fetchTraffic = async () => {
      if (isFetching) return;
      isFetching = true;
      try {
        const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');
        const res = await fetch(`${basePath}/api/admin/traffic?t=` + Date.now(), { cache: 'no-store' });
        const data = await res.json();
        setTraffic(data.uuids || {});
      } catch (err) {
        console.error('Failed to fetch traffic', err);
      } finally {
        isFetching = false;
      }
    };

    const scheduleNextFetch = () => {
      const now = Date.now();
      const delay = 5000 - (now % 5000) + 200;
      
      timeoutId = setTimeout(() => {
        fetchTraffic();
        scheduleNextFetch();
      }, delay);
    };

    fetchTraffic();
    scheduleNextFetch();

    return () => clearTimeout(timeoutId);
  }, []);

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-foreground">{dict.admin.users.profile.uuid_history_title}</h2>
      
      {history.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-6 text-center shadow-xl">
          <p className="text-muted-foreground">{dict.admin.users.profile.uuid_history_empty || 'No UUID history found.'}</p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-background text-muted-foreground uppercase text-xs tracking-wider border-b border-border">
                <tr>
                  <th className="px-6 py-4">{dict.admin.users.profile.created}</th>
                  <th className="px-6 py-4">{dict.admin.users.profile.inbound_tag}</th>
                  <th className="px-6 py-4">{dict.admin.users.profile.uuid}</th>
                  <th className="px-6 py-4">{dict.admin.users.profile.status || 'Status'}</th>
                  <th className="px-6 py-4">{dict.admin.users.table?.speed || 'Speed'}</th>
                  <th className="px-6 py-4">{dict.admin.users.table?.last_1h || '1 Hour Traffic'}</th>
                  <th className="px-6 py-4">{dict.admin.users.table?.all_time || 'Total Traffic'}</th>
                  <th className="px-6 py-4">{dict.admin.users.profile.expires_at || 'Expires At'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono text-foreground">
                {history.map((item) => {
                  const t = traffic[item.xrayUuid] || {};
                  const speed = Number(t.speedUp || 0) + Number(t.speedDown || 0);
                  const h1 = Number(t.last1hUp || 0) + Number(t.last1hDown || 0);
                  const total = Number(t.totalUp || 0) + Number(t.totalDown || 0);
                  
                  return (
                    <tr key={item.id} className="hover:bg-muted transition-colors">
                      <td className="px-6 py-4 text-muted-foreground font-sans">{formatDateTime(item.createdAt)}</td>
                      <td className="px-6 py-4">
                        <span className="bg-muted text-primary px-2 py-1 rounded text-xs">
                          {item.inboundTag}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <Link href={`/admin/users/uuid/${item.xrayUuid}`} className="text-primary hover:text-primary hover:underline">
                            <code className="bg-background px-2 py-1 rounded border border-border">
                              {item.xrayUuid}
                            </code>
                          </Link>
                          <CopyButton text={item.xrayUuid} iconOnly={true} label={dict.common.copied} />
                        </div>
                      </td>
                      <td className="px-6 py-4 font-sans">
                        {item.status === 'ACTIVE' && (
                          <span className="bg-success/12 text-success border border-success/30 px-2 py-0.5 rounded-full text-xs font-medium">
                            {dict.admin.users.profile.active || 'Active'}
                          </span>
                        )}
                        {item.status === 'EXPIRING' && (
                          <span className="bg-warning/15 text-warning border border-warning/40 px-2 py-1 rounded text-xs">
                            {dict.admin.users.profile.expiring || 'Expiring'}
                          </span>
                        )}
                        {item.status === 'EXPIRED' && (
                          <span className="bg-muted text-muted-foreground border border-border px-2 py-1 rounded text-xs">
                            {dict.admin.users.profile.expired || 'Expired'}
                          </span>
                        )}
                        {!item.status && <span className="text-muted-foreground">-</span>}
                      </td>
                      <td className="px-6 py-4">{formatSpeed(speed)}</td>
                      <td className="px-6 py-4">{formatBytes(h1)}</td>
                      <td className="px-6 py-4">{formatBytes(total)}</td>
                      <td className="px-6 py-4 text-muted-foreground font-sans">
                        {item.status === 'ACTIVE' ? (
                          <span className="text-muted-foreground">-</span>
                        ) : item.expiresAt ? (
                          formatDateTime(item.expiresAt)
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
