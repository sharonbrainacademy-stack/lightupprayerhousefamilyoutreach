/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Megaphone, AlertCircle, Flame, X } from 'lucide-react';
import { useActiveBroadcast } from '../lib/broadcast';
import { cn } from '../lib/utils';

const DISMISSED_KEY = 'lightup_dismissed_broadcast_id';

export function BroadcastBanner() {
  const broadcast = useActiveBroadcast();
  const [dismissedId, setDismissedId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(DISMISSED_KEY);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (broadcast?.id && dismissedId && dismissedId !== broadcast.id) {
      // A newer broadcast arrived; show it automatically
      setDismissedId(null);
    }
  }, [broadcast?.id, dismissedId]);

  if (!broadcast || !broadcast.active || dismissedId === broadcast.id) {
    return null;
  }

  const handleDismiss = () => {
    setDismissedId(broadcast.id);
    try {
      localStorage.setItem(DISMISSED_KEY, broadcast.id);
    } catch {
      // Ignore storage errors
    }
  };

  const toneStyles =
    broadcast.tone === 'urgent'
      ? 'bg-rose-600 text-white border-rose-700'
      : broadcast.tone === 'prayer'
      ? 'bg-[#F26522] text-white border-[#d9561a]'
      : 'bg-[#282E5C] text-white border-[#1A1F3C]';

  const Icon =
    broadcast.tone === 'urgent'
      ? AlertCircle
      : broadcast.tone === 'prayer'
      ? Flame
      : Megaphone;

  return (
    <div
      role="status"
      className={cn('w-full border-b px-4 py-2.5 text-sm shadow-sm', toneStyles)}
    >
      <div className="max-w-7xl mx-auto flex items-start sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <Icon size={17} className="shrink-0 mt-0.5 sm:mt-0 text-amber-200" />
          <div className="min-w-0 leading-snug">
            {broadcast.title && (
              <span className="font-black uppercase tracking-wider text-xs mr-2 text-amber-200">
                {broadcast.title}:
              </span>
            )}
            <span className="font-medium break-words whitespace-pre-line">
              {broadcast.message}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="p-1 rounded-lg hover:bg-white/15 transition-colors shrink-0 cursor-pointer"
          aria-label="Dismiss announcement"
          title="Dismiss"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
