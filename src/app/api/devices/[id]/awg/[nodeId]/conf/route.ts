import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import db from '@/lib/db';
import { deviceBelongsTo } from '@/lib/deviceService';
import { getDeviceAwgConf } from '@/lib/awgService';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string; nodeId: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  const user = await db.user.findUnique({ where: { authentikId: session.user.id } });
  if (!user) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });

  const { id, nodeId } = await context.params;
  if (!(await deviceBelongsTo(id, user.id))) {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  }

  const conf = await getDeviceAwgConf(id, nodeId);
  if (!conf) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });

  return new NextResponse(conf.content, {
    status: 200,
    headers: {
      // Use octet-stream so Android browsers preserve the .conf extension
      // instead of appending .txt.
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${conf.filename}"`,
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
