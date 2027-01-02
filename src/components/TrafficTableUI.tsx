'use client';

import React from 'react';
import { useTranslation } from '@/i18n/LanguageProvider';
import { Network, ArrowDown, ArrowUp, Activity } from 'lucide-react';

export const formatBytes = (bytes: string | number) => {
  const b = Number(bytes);
  if (b === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(b) / Math.log(k));
  return parseFloat((b / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

export const formatSpeed = (bytesPerSec: string | number) => {
  return formatBytes(bytesPerSec) + '/s';
};

export interface TrafficStats {
  speedUp: number;
  speedDown: number;
  last5sUp: number;
  last5sDown: number;
  last1mUp: number;
  last1mDown: number;
  last1hUp: number;
  last1hDown: number;
  last1moUp: number;
  last1moDown: number;
  totalUp: number;
  totalDown: number;
}

export default function TrafficTableUI({
  title,
  traffic,
}: {
  title: string;
  traffic: TrafficStats;
}) {
  const dict = useTranslation();

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Network className="w-4 h-4 text-primary" />
          {title}
        </h2>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse whitespace-nowrap">
          <thead>
            <tr className="border-b border-border bg-background text-muted-foreground text-xs uppercase tracking-wider">
              <th className="py-2.5 px-4 font-medium">{dict.admin.dash.direction}</th>
              <th className="py-2.5 px-4 font-medium text-right">{dict.admin.users.table.speed}</th>
              <th className="py-2.5 px-4 font-medium text-right">{dict.admin.users.table.last_5s}</th>
              <th className="py-2.5 px-4 font-medium text-right">{dict.admin.users.table.last_1m}</th>
              <th className="py-2.5 px-4 font-medium text-right">{dict.admin.users.table.last_1h}</th>
              <th className="py-2.5 px-4 font-medium text-right">{dict.admin.users.table.last_1mo}</th>
              <th className="py-2.5 px-4 font-medium text-right">{dict.admin.users.table.all_time}</th>
            </tr>
          </thead>
          <tbody className="text-sm text-foreground font-mono tabular-nums divide-y divide-border">
            <tr className="hover:bg-muted/60 transition-colors">
              <td className="py-3 px-4 font-sans font-medium text-success flex items-center gap-1.5">
                <ArrowDown className="w-3.5 h-3.5" />
                {dict.common?.downloaded || dict.admin.users.table.downloaded || 'Download'}
              </td>
              <td className="py-3 px-4 text-right">{formatSpeed(traffic.speedDown)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.last5sDown)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.last1mDown)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.last1hDown)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.last1moDown)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.totalDown)}</td>
            </tr>
            <tr className="hover:bg-muted/60 transition-colors">
              <td className="py-3 px-4 font-sans font-medium text-primary flex items-center gap-1.5">
                <ArrowUp className="w-3.5 h-3.5" />
                {dict.common?.uploaded || dict.admin.users.table.uploaded || 'Upload'}
              </td>
              <td className="py-3 px-4 text-right">{formatSpeed(traffic.speedUp)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.last5sUp)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.last1mUp)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.last1hUp)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.last1moUp)}</td>
              <td className="py-3 px-4 text-right">{formatBytes(traffic.totalUp)}</td>
            </tr>
            <tr className="hover:bg-muted/60 transition-colors font-semibold bg-background/50">
              <td className="py-3 px-4 font-sans text-muted-foreground flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" />
                {dict.admin.users.table.total || 'Total'}
              </td>
              <td className="py-3 px-4 text-right">{formatSpeed(Number(traffic.speedDown) + Number(traffic.speedUp))}</td>
              <td className="py-3 px-4 text-right">{formatBytes(Number(traffic.last5sDown) + Number(traffic.last5sUp))}</td>
              <td className="py-3 px-4 text-right">{formatBytes(Number(traffic.last1mDown) + Number(traffic.last1mUp))}</td>
              <td className="py-3 px-4 text-right">{formatBytes(Number(traffic.last1hDown) + Number(traffic.last1hUp))}</td>
              <td className="py-3 px-4 text-right">{formatBytes(Number(traffic.last1moDown) + Number(traffic.last1moUp))}</td>
              <td className="py-3 px-4 text-right">{formatBytes(Number(traffic.totalDown) + Number(traffic.totalUp))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
