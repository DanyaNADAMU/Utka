'use client';

import React, { useState, useEffect } from 'react';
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
  systemStats
}: { 
  totalUsers: number;
  totalSubs: number;
  totalNodes: number;
  globalTraffic: GlobalTrafficStats;
  systemStats: SystemStats | null;
}) {
  const dict = useTranslation();

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const chartData = systemStats?.history?.map(d => ({
    name: formatDateTime(d.date).split(' ')[0],
    Up: Number(BigInt(d.up) / BigInt(1024 * 1024)), // MB
    Down: Number(BigInt(d.down) / BigInt(1024 * 1024)), // MB
    Sum: Number((BigInt(d.up) + BigInt(d.down)) / BigInt(1024 * 1024)) // MB
  })) || [];

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold text-foreground">{dict.admin.dash.title}</h1>
        <p className="text-muted-foreground mt-2">{dict.admin.dash.subtitle}</p>
      </div>

      {/* Top Metrics Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-3 gap-6">
        <StatCard 
          icon={<Users className="w-6 h-6 text-primary" />}
          title={dict.admin.dash.total_users}
          value={totalUsers}
        />
        <StatCard 
          icon={<Network className="w-6 h-6 text-muted-foreground" />}
          title={dict.admin.dash.total_subs}
          value={totalSubs}
        />
        <StatCard 
          icon={<Server className="w-6 h-6 text-primary" />}
          title={dict.admin.dash.total_nodes}
          value={totalNodes}
        />
      </div>

      {/* Middle Row: Server Status & History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Server Status */}
        <div className="p-6 bg-card border border-border rounded-2xl shadow-xl flex flex-col lg:col-span-1">
          <h2 className="text-lg font-semibold text-foreground mb-6 flex items-center">
            <Activity className="w-5 h-5 mr-2 text-primary" />
            {dict.admin.dash.server_status}
          </h2>
          <div className="space-y-6 flex-1 flex flex-col justify-center">
            <ProgressRing 
              icon={<Cpu className="w-5 h-5" />} 
              label={dict.admin.dash.cpu} 
              percent={systemStats?.cpu || 0} 
              color="text-primary" 
              stroke="stroke-primary" 
            />
            <ProgressRing 
              icon={<HardDrive className="w-5 h-5" />} 
              label={dict.admin.dash.ram} 
              percent={systemStats?.ram || 0} 
              color="text-primary" 
              stroke="stroke-primary" 
            />
          </div>
        </div>

        {/* Traffic History Chart */}
        <div className="p-6 bg-card border border-border rounded-2xl shadow-xl lg:col-span-2">
          <h2 className="text-lg font-semibold text-foreground mb-6 flex items-center">
            <Activity className="w-5 h-5 mr-2 text-muted-foreground" />
            {dict.admin.dash.history}
          </h2>
          <div className="h-64 w-full">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <XAxis dataKey="name" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val} MB`} />
                  <Tooltip 
                    cursor={{ fill: 'var(--muted)' }} 
                    contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', color: 'var(--card-foreground)' }}
                  />
                  <Legend iconType="circle" />
                  <Bar dataKey="Down" fill="var(--success)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Up" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Sum" fill="var(--muted-foreground)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                {dict.admin.dash.history_empty}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Global Traffic Table */}
      <TrafficTableUI 
        title={dict.admin.dash.global_traffic_table || 'Серверная статистика трафика'} 
        traffic={globalTraffic} 
      />
    </div>
  );
}

function StatCard({ title, value, icon }: { title: string, value: number, icon: React.ReactNode }) {
  return (
    <div className="p-6 bg-card border border-border rounded-2xl flex items-center shadow-xl relative overflow-hidden group">
      <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:opacity-10 transition-opacity transform group-hover:scale-110 duration-300">
        {React.cloneElement(icon as React.ReactElement<any>, { className: "w-32 h-32" })}
      </div>
      <div className="relative z-10 flex items-center w-full">
        <div className="w-12 h-12 rounded-xl bg-muted border border-border flex items-center justify-center mr-4">
          {icon}
        </div>
        <div>
          <h3 className="text-muted-foreground font-medium text-sm">{title}</h3>
          <p className="text-3xl font-bold text-foreground">{value}</p>
        </div>
      </div>
    </div>
  );
}

function ProgressRing({ icon, label, percent, color, stroke }: { icon: React.ReactNode, label: string, percent: number, color: string, stroke: string }) {
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percent / 100) * circumference;

  return (
    <div className="flex items-center space-x-4">
      <div className="relative w-16 h-16 flex items-center justify-center">
        <svg className="w-full h-full transform -rotate-90">
          <circle cx="32" cy="32" r={radius} className="stroke-border" strokeWidth="4" fill="transparent" />
          <circle 
            cx="32" 
            cy="32" 
            r={radius} 
            className={`${stroke} transition-all duration-1000 ease-out`} 
            strokeWidth="4" 
            fill="transparent" 
            strokeDasharray={circumference} 
            strokeDashoffset={strokeDashoffset} 
            strokeLinecap="round"
          />
        </svg>
        <div className={`absolute inset-0 flex items-center justify-center ${color}`}>
          {icon}
        </div>
      </div>
      <div>
        <p className="text-muted-foreground text-sm font-medium">{label}</p>
        <p className={`text-xl font-bold ${color}`}>{percent.toFixed(1)}%</p>
      </div>
    </div>
  );
}
