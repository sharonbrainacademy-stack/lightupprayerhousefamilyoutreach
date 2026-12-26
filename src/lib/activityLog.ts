/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export type ActivityCategory = 'member_signup' | 'staff_action';

export interface ActivityLogEntry {
  id?: string;
  category: ActivityCategory;
  action: string;
  actorName: string;
  actorEmail?: string;
  actorRole?: string;
  targetName?: string;
  details?: string;
  community?: string;
  createdAtIso: string;
  createdAt?: any;
}

const clamp = (value: unknown, maxLen: number): string => {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
};

/**
 * Persists a compact activity log entry to Firestore `activity_logs`.
 * Fails silently with console.error so logging never blocks primary user workflows.
 */
export async function logActivity(
  entry: Omit<ActivityLogEntry, 'id' | 'createdAt' | 'createdAtIso'>
): Promise<void> {
  try {
    const payload: Record<string, any> = {
      category: entry.category === 'member_signup' ? 'member_signup' : 'staff_action',
      action: clamp(entry.action, 100) || 'Activity Recorded',
      actorName: clamp(entry.actorName, 120) || 'Unknown',
      createdAtIso: new Date().toISOString(),
      createdAt: serverTimestamp(),
    };

    const actorEmail = clamp(entry.actorEmail, 160);
    const actorRole = clamp(entry.actorRole, 40);
    const targetName = clamp(entry.targetName, 160);
    const details = clamp(entry.details, 400);
    const community = clamp(entry.community, 120);

    if (actorEmail) payload.actorEmail = actorEmail;
    if (actorRole) payload.actorRole = actorRole;
    if (targetName) payload.targetName = targetName;
    if (details) payload.details = details;
    if (community) payload.community = community;

    await addDoc(collection(db, 'activity_logs'), payload);
  } catch (err) {
    console.error('Failed to record activity log:', err);
  }
}

export function parseActivityDate(raw: any): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
  if (typeof raw?.toDate === 'function') {
    const d = raw.toDate();
    return d instanceof Date && !isNaN(d.getTime()) ? d : null;
  }
  if (typeof raw?.seconds === 'number') {
    const d = new Date(raw.seconds * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === 'number' || typeof raw === 'string') {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function toLagosDateStr(d: Date): string {
  try {
    return d.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
