/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';

export type BroadcastTone = 'announcement' | 'urgent' | 'prayer';

export interface BroadcastMessage {
  id: string;
  title: string;
  message: string;
  tone: BroadcastTone;
  targetGroup: string;
  active: boolean;
  sentBy?: string;
  updatedAt: string;
}

const BROADCAST_DOC_PATH = ['settings', 'broadcast'] as const;

export function useActiveBroadcast(): BroadcastMessage | null {
  const [broadcast, setBroadcast] = useState<BroadcastMessage | null>(null);

  useEffect(() => {
    const docRef = doc(db, ...BROADCAST_DOC_PATH);
    const unsub = onSnapshot(
      docRef,
      (snap) => {
        if (!snap.exists()) {
          setBroadcast(null);
          return;
        }
        const data = snap.data() as Partial<BroadcastMessage>;
        if (!data.active || !data.message?.trim()) {
          setBroadcast(null);
          return;
        }
        setBroadcast({
          id: data.id || data.updatedAt || 'broadcast',
          title: (data.title || '').trim(),
          message: (data.message || '').trim(),
          tone: data.tone === 'urgent' || data.tone === 'prayer' ? data.tone : 'announcement',
          targetGroup: (data.targetGroup || 'all').trim(),
          active: true,
          sentBy: data.sentBy,
          updatedAt: data.updatedAt || new Date().toISOString(),
        });
      },
      (err) => {
        console.warn('Error subscribing to broadcast message:', err);
      }
    );

    return () => unsub();
  }, []);

  return broadcast;
}

export async function publishBroadcastMessage(params: {
  title: string;
  message: string;
  tone: BroadcastTone;
  targetGroup: string;
  sentBy?: string;
}): Promise<BroadcastMessage> {
  const nowIso = new Date().toISOString();
  const payload: BroadcastMessage = {
    id: `bc_${Date.now()}`,
    title: params.title.trim().slice(0, 120),
    message: params.message.trim().slice(0, 1000),
    tone: params.tone,
    targetGroup: params.targetGroup || 'all',
    active: true,
    sentBy: (params.sentBy || 'Admin').slice(0, 120),
    updatedAt: nowIso,
  };

  await setDoc(doc(db, ...BROADCAST_DOC_PATH), payload, { merge: true });
  return payload;
}

export async function clearBroadcastMessage(sentBy?: string): Promise<void> {
  await setDoc(
    doc(db, ...BROADCAST_DOC_PATH),
    {
      active: false,
      updatedAt: new Date().toISOString(),
      sentBy: (sentBy || 'Admin').slice(0, 120),
    },
    { merge: true }
  );
}
