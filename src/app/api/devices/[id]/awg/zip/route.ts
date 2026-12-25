import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import db from '@/lib/db';
import { deviceBelongsTo } from '@/lib/deviceService';
import { getDeviceAwgZip } from '@/lib/awgService';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  const user = await db.user.findUnique({ where: { authentikId: session.user.id } });
  if (!user) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });

  const { id } = await context.params;
  if (!(await deviceBelongsTo(id, user.id))) {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  }

  const archive = await getDeviceAwgZip(id);
  if (!archive) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });

  return new NextResponse(new Uint8Array(archive.content), {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${archive.filename}"`,
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
