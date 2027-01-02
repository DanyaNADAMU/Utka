'use client';

import React from 'react';
import { useTranslation } from '@/i18n/LanguageProvider';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Activity, Server, Users, Network, HardDrive, Cpu } from 'lucide-react';
import TrafficTableUI from '@/components/TrafficTableUI';
import { formatDateTime } from '@/lib/formatDate';

export interface SystemStats {
  cpu: number;
  ram: number;
  history: { date: string; up: string; down: string }[];
}

export interface GlobalTrafficStats {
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

export default function AdminDashboardClient({
  totalUsers,
  totalSubs,
  totalNodes,
  globalTraffic,
  systemStats,
}: {
  totalUsers: number;
  totalSubs: number;
  totalNodes: number;
  globalTraffic: GlobalTrafficStats;
  systemStats: SystemStats | null;
}) {
  const dict = useTranslation();

  const chartData =
    systemStats?.history?.map((d) => ({
      name: formatDateTime(d.date).split(' ')[0],
      Up: Number(BigInt(d.up) / BigInt(1024 * 1024)),
      Down: Number(BigInt(d.down) / BigInt(1024 * 1024)),
      Sum: Number((BigInt(d.up) + BigInt(d.down)) / BigInt(1024 * 1024)),
    })) || [];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {dict.admin.dash.title}
        </h1>
        <p className="text-sm text-muted-foreground">{dict.admin.dash.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          icon={<Users className="w-4 h-4 text-primary" />}
          title={dict.admin.dash.total_users}
          value={totalUsers}
        />
        <StatCard
          icon={<Network className="w-4 h-4 text-primary" />}
          title={dict.admin.dash.total_subs}
          value={totalSubs}
        />
        <StatCard
          icon={<Server className="w-4 h-4 text-primary" />}
          title={dict.admin.dash.total_nodes}
          value={totalNodes}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="p-5 bg-card border border-border rounded-xl flex flex-col lg:col-span-1">
          <h2 className="text-sm font-semibold text-foreground mb-5 flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" />
            {dict.admin.dash.server_status}
          </h2>
          <div className="space-y-5 flex-1 flex flex-col justify-center">
            <ProgressRing
              icon={<Cpu className="w-4 h-4" />}
              label={dict.admin.dash.cpu}
              percent={systemStats?.cpu || 0}
              stroke="stroke-primary"
            />
            <ProgressRing
              icon={<HardDrive className="w-4 h-4" />}
              label={dict.admin.dash.ram}
              percent={systemStats?.ram || 0}
              stroke="stroke-success"
            />
          </div>
        </div>

        <div className="p-5 bg-card border border-border rounded-xl lg:col-span-2">
          <h2 className="text-sm font-semibold text-foreground mb-5 flex items-center gap-2">
            <Activity className="w-4 h-4 text-muted-foreground" />
            {dict.admin.dash.history}
          </h2>
          <div className="h-60 w-full">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <XAxis
                    dataKey="name"
                    stroke="var(--muted-foreground)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="var(--muted-foreground)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) => `${val} MB`}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--muted)' }}
                    contentStyle={{
                      backgroundColor: 'var(--card)',
                      borderColor: 'var(--border)',
                      borderRadius: '8px',
                      color: 'var(--card-foreground)',
                      fontSize: '12px',
                    }}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Down" fill="var(--success)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Up" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Sum" fill="var(--muted-foreground)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-sm text-muted-foreground">
                {dict.admin.dash.history_empty}
              </div>
            )}
          </div>
        </div>
      </div>

      <TrafficTableUI
        title={dict.admin.dash.global_traffic_table || 'Серверная статистика трафика'}
        traffic={globalTraffic}
      />
    </div>
  );
}

function StatCard({ title, value, icon }: { title: string; value: number; icon: React.ReactNode }) {
  return (
    <div className="p-5 bg-card border border-border rounded-xl flex items-center gap-4">
      <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div className="min-w-0">
        <h3 className="text-muted-foreground font-medium text-xs uppercase tracking-wide truncate">
          {title}
        </h3>
        <p className="text-2xl font-semibold font-mono tabular-nums text-foreground mt-0.5">
          {value}
        </p>
      </div>
    </div>
  );
}

function ProgressRing({
  icon,
  label,
  percent,
  stroke,
}: {
  icon: React.ReactNode;
  label: string;
  percent: number;
  stroke: string;
}) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (Math.min(Math.max(percent, 0), 100) / 100) * circumference;

  return (
    <div className="flex items-center gap-4">
      <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
        <svg className="w-14 h-14 -rotate-90" viewBox="0 0 60 60">
          <circle cx="30" cy="30" r={radius} className="stroke-border" strokeWidth="4" fill="transparent" />
          <circle
            cx="30"
            cy="30"
            r={radius}
            className={`${stroke} transition-all duration-500 ease-out`}
            strokeWidth="4"
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
          {icon}
        </div>
      </div>
      <div>
        <p className="text-muted-foreground text-xs font-medium">{label}</p>
        <p className="text-xl font-semibold font-mono tabular-nums text-foreground">
          {percent.toFixed(1)}%
        </p>
      </div>
    </div>
  );
}
