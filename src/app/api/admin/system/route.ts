import { NextResponse } from 'next/server';
import os from 'os';
import { auth } from '@/auth';
import { getDailyTraffic } from '@/lib/trafficStats';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await auth();
  if (!session?.user || (session.user as any).role !== 'ADMIN') {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  try {
    // 1. System Resources
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memUsagePercent = (usedMem / totalMem) * 100;
    
    const cpus = os.cpus();
    const loadAvg = os.loadavg()[0]; // 1 minute load average
    const cpuUsagePercent = Math.min((loadAvg / cpus.length) * 100, 100);

    // 2. Traffic History (last 14 days), grouped and cached in SQL.
    const chartData = await getDailyTraffic(14);

    return NextResponse.json({
      cpu: cpuUsagePercent,
      ram: memUsagePercent,
      history: chartData
    });
  } catch (error: any) {
    console.error('System API Error:', error);
    return new NextResponse('Internal Error', { status: 500 });
  }
}
