'use server';

import { auth } from '@/auth';
import db from '@/lib/db';
import { createDevice, deviceBelongsTo, resumeDevice, revokeDevice } from '@/lib/deviceService';
import { ensureDeviceAwgPeers, rotateDeviceAwgPeers } from '@/lib/awgService';
import { revalidatePath } from 'next/cache';

/**
 * Portal actions for a user's own devices.
 *
 * Every action re-derives the user from the session and checks ownership on the
 * row: the subscription id arrives from the browser and is therefore untrusted,
 * and allowing one account to revoke another's device would be a cross-tenant
 * hole with no audit trail.
 */

async function currentUser() {
  const session = await auth();
  if (!session?.user?.id) return null;
  return db.user.findUnique({ where: { authentikId: session.user.id } });
}

export async function createDeviceAction(formData: FormData) {
  const user = await currentUser();
  if (!user) return { success: false, error: 'UNAUTHORIZED' };

  const label = String(formData.get('label') ?? '').slice(0, 64);

  const result = await createDevice({ userId: user.id, label, via: 'WEB', role: user.role === 'ADMIN' ? 'ADMIN' : 'USER' });

  if (result.ok) revalidatePath('/dash');
  return {
    success: result.ok,
    error: result.error,
    token: result.token,
  };
}

export async function revokeDeviceAction(subscriptionId: string) {
  const user = await currentUser();
  if (!user) return { success: false, error: 'UNAUTHORIZED' };
  if (!(await deviceBelongsTo(subscriptionId, user.id))) {
    return { success: false, error: 'NOT_FOUND' };
  }

  const result = await revokeDevice(subscriptionId);
  if (result.ok) revalidatePath('/dash');
  return { success: result.ok, error: result.error };
}

export async function resumeDeviceAction(subscriptionId: string) {
  const user = await currentUser();
  if (!user) return { success: false, error: 'UNAUTHORIZED' };
  if (!(await deviceBelongsTo(subscriptionId, user.id))) {
    return { success: false, error: 'NOT_FOUND' };
  }

  const result = await resumeDevice(subscriptionId);
  if (result.ok) revalidatePath('/dash');
  return { success: result.ok, error: result.error };
}

export async function ensureDeviceAwgAction(subscriptionId: string) {
  const user = await currentUser();
  if (!user) return { success: false, error: 'UNAUTHORIZED' };
  if (!(await deviceBelongsTo(subscriptionId, user.id))) {
    return { success: false, error: 'NOT_FOUND' };
  }

  try {
    await ensureDeviceAwgPeers(subscriptionId);
    revalidatePath('/dash');
    return { success: true };
  } catch (err) {
    console.error('[dash] ensureDeviceAwgAction failed:', err);
    return { success: false, error: 'AWG_ERROR' };
  }
}

export async function rotateDeviceAwgAction(subscriptionId: string) {
  const user = await currentUser();
  if (!user) return { success: false, error: 'UNAUTHORIZED' };
  if (!(await deviceBelongsTo(subscriptionId, user.id))) {
    return { success: false, error: 'NOT_FOUND' };
  }

  try {
    await rotateDeviceAwgPeers(subscriptionId);
    revalidatePath('/dash');
    return { success: true };
  } catch (err) {
    console.error('[dash] rotateDeviceAwgAction failed:', err);
    return { success: false, error: 'AWG_ERROR' };
  }
}
