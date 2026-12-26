/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  UserPlus,
  ShieldCheck,
  Search,
  Calendar,
  X,
  RefreshCw,
  Trash2,
  AlertTriangle,
  Users,
} from 'lucide-react';
import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { UserProfile } from '../../types';
import {
  ActivityLogEntry,
  parseActivityDate,
  toLagosDateStr,
} from '../../lib/activityLog';
import { getMemberWhatsAppCommunity } from '../../lib/whatsapp';
import { SUPER_ADMIN_EMAILS } from '../../lib/auth';
import { cn } from '../../lib/utils';

interface ActivityLogTabProps {
  members: UserProfile[];
  isSuperAdmin: boolean;
}

interface DisplayActivityItem {
  key: string;
  category: 'member_signup' | 'staff_action';
  action: string;
  actorName: string;
  actorEmail?: string;
  actorRole?: string;
  targetName?: string;
  details?: string;
  community?: string;
  timestamp: Date | null;
  source: 'log' | 'roster';
}

export default function ActivityLogTab({ members, isSuperAdmin }: ActivityLogTabProps) {
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'member_signup' | 'staff_action'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [showClearModal, setShowClearModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const q = query(
      collection(db, 'activity_logs'),
      orderBy('createdAt', 'desc'),
      limit(250)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: ActivityLogEntry[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ActivityLogEntry, 'id'>),
        }));
        setLogs(items);
        setLoading(false);
      },
      (err) => {
        console.error('Error loading activity logs:', err);
        setError('Could not load live staff activity logs right now.');
        setLoading(false);
      }
    );

    return () => unsub();
  }, []);

  // Merge logged events with existing member registration timestamps so past sign-ups are always visible
  const combinedItems = useMemo<DisplayActivityItem[]>(() => {
    const items: DisplayActivityItem[] = logs.map((entry, idx) => ({
      key: entry.id || `log-${idx}`,
      category: entry.category === 'member_signup' ? 'member_signup' : 'staff_action',
      action: entry.action || 'Activity',
      actorName: entry.actorName || 'Unknown',
      actorEmail: entry.actorEmail,
      actorRole: entry.actorRole,
      targetName: entry.targetName,
      details: entry.details,
      community: entry.community,
      timestamp: parseActivityDate(entry.createdAt) || parseActivityDate(entry.createdAtIso),
      source: 'log',
    }));

    // Track logged sign-ups by normalized name + date so we avoid duplicates
    const loggedSignUpKeys = new Set<string>();
    items.forEach((it) => {
      if (it.category === 'member_signup') {
        const dStr = it.timestamp ? toLagosDateStr(it.timestamp) : '';
        loggedSignUpKeys.add(`${it.actorName.toLowerCase().trim()}|${dStr}`);
      }
    });

    members.forEach((m) => {
      // Exclude admin/staff accounts, pre-assigned admin stubs, and empty placeholder records
      const emailLower = (m.email || '').toLowerCase().trim();
      const isStaffRole = m.role === 'super_admin' || m.role === 'admin_assistant';
      const isSuperEmail = Boolean(emailLower && SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === emailLower));
      const isPreAssignedAdmin = Boolean((m as any).isPreAssignedAdmin);
      const isMasterUid = typeof m.uid === 'string' && m.uid.startsWith('admin-master-');
      if (isStaffRole || isSuperEmail || isPreAssignedAdmin || isMasterUid) return;

      const rawName = (m.zoomName || m.displayName || m.whatsappName || '').trim();
      const rawPhone = (m.phone || '').trim();
      if (!rawName && !rawPhone) return;

      const ts = parseActivityDate(m.registeredAt ?? m.joinedAt ?? m.createdAt);
      const name = rawName || 'Member';
      const dStr = ts ? toLagosDateStr(ts) : '';
      const dedupeKey = `${name.toLowerCase()}|${dStr}`;
      if (loggedSignUpKeys.has(dedupeKey)) return;

      const comm = getMemberWhatsAppCommunity(m);
      items.push({
        key: `member-${m.uid}`,
        category: 'member_signup',
        action: 'Member Registered',
        actorName: name,
        actorEmail: m.email || undefined,
        actorRole: m.role,
        community: comm !== 'Unassigned' ? comm : undefined,
        details: [
          m.whatsappName ? `WA: ${m.whatsappName}` : '',
          rawPhone ? `Phone: ${rawPhone}` : '',
        ]
          .filter(Boolean)
          .join(' • ') || '—',
        timestamp: ts,
        source: 'roster',
      });
    });

    return items.sort((a, b) => {
      const tA = a.timestamp ? a.timestamp.getTime() : 0;
      const tB = b.timestamp ? b.timestamp.getTime() : 0;
      return tB - tA;
    });
  }, [logs, members]);

  const todayStr = useMemo(() => toLagosDateStr(new Date()), []);

  const stats = useMemo(() => {
    let signupsToday = 0;
    let staffToday = 0;
    let totalSignups = 0;
    let totalStaff = 0;

    combinedItems.forEach((it) => {
      const isToday = it.timestamp ? toLagosDateStr(it.timestamp) === todayStr : false;
      if (it.category === 'member_signup') {
        totalSignups++;
        if (isToday) signupsToday++;
      } else {
        totalStaff++;
        if (isToday) staffToday++;
      }
    });

    return { signupsToday, staffToday, totalSignups, totalStaff };
  }, [combinedItems, todayStr]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedItems.filter((it) => {
      if (categoryFilter !== 'all' && it.category !== categoryFilter) return false;
      if (fromDate) {
        if (!it.timestamp) return false;
        if (toLagosDateStr(it.timestamp) < fromDate) return false;
      }
      if (!q) return true;
      return (
        it.action.toLowerCase().includes(q) ||
        it.actorName.toLowerCase().includes(q) ||
        (it.actorEmail || '').toLowerCase().includes(q) ||
        (it.targetName || '').toLowerCase().includes(q) ||
        (it.community || '').toLowerCase().includes(q) ||
        (it.details || '').toLowerCase().includes(q)
      );
    });
  }, [combinedItems, categoryFilter, fromDate, searchQuery]);

  const handleClearLogs = async () => {
    if (!isSuperAdmin) return;
    setIsClearing(true);
    setFeedback(null);
    try {
      const snap = await getDocs(collection(db, 'activity_logs'));
      const docs = snap.docs;
      const CHUNK_SIZE = 400;
      for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
        const chunk = docs.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      setShowClearModal(false);
      setFeedback(`Cleared ${docs.length} saved activity log entr${docs.length === 1 ? 'y' : 'ies'}. Existing member registration dates remain intact.`);
      setTimeout(() => setFeedback(null), 6000);
    } catch (err: any) {
      console.error('Error clearing activity logs:', err);
      setFeedback(`Failed to clear logs: ${err?.message || 'Database error'}`);
      setTimeout(() => setFeedback(null), 6000);
    } finally {
      setIsClearing(false);
    }
  };

  const formatTimestamp = (d: Date | null) => {
    if (!d) return { date: '—', time: '' };
    try {
      return {
        date: d.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'Africa/Lagos',
        }),
        time: d.toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: 'Africa/Lagos',
        }),
      };
    } catch {
      return {
        date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        time: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      };
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-2xl font-black text-[#1A1F3C] flex items-center gap-2.5">
            <Activity size={24} className="text-[#F26522]" />
            <span>New Members & Staff Activity Log</span>
          </h3>
          <p className="text-gray-500 text-sm font-medium mt-1">
            Track when new members register and review actions performed by admins and staff.
          </p>
        </div>

        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setShowClearModal(true)}
            disabled={logs.length === 0 || isClearing}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed self-start md:self-center"
          >
            <Trash2 size={14} />
            <span>Clear Saved Logs</span>
          </button>
        )}
      </div>

      {feedback && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="p-1 hover:bg-emerald-100 rounded-lg cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => {
            setCategoryFilter('member_signup');
            setSearchQuery('');
            setFromDate('');
          }}
          className={cn(
            'text-left bg-white p-5 rounded-2xl border shadow-sm transition-all cursor-pointer hover:border-emerald-400 hover:shadow-md',
            categoryFilter === 'member_signup'
              ? 'border-emerald-500 ring-2 ring-emerald-500/20'
              : 'border-gray-100'
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-black uppercase tracking-widest text-gray-400">New Sign-Ups Today</span>
            <UserPlus size={18} className="text-emerald-600" />
          </div>
          <p className="text-3xl font-black text-emerald-600">{stats.signupsToday}</p>
          <p className="text-xs font-medium text-emerald-700 mt-1">
            {stats.totalSignups} total • Tap to see who joined & dates
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setCategoryFilter('staff_action');
            setSearchQuery('');
            setFromDate('');
          }}
          className={cn(
            'text-left bg-white p-5 rounded-2xl border shadow-sm transition-all cursor-pointer hover:border-indigo-400 hover:shadow-md',
            categoryFilter === 'staff_action'
              ? 'border-indigo-500 ring-2 ring-indigo-500/20'
              : 'border-gray-100'
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-black uppercase tracking-widest text-gray-400">Staff Actions Today</span>
            <ShieldCheck size={18} className="text-indigo-600" />
          </div>
          <p className="text-3xl font-black text-indigo-700">{stats.staffToday}</p>
          <p className="text-xs font-medium text-indigo-700 mt-1">
            {stats.totalStaff} recorded • Tap to view staff actions
          </p>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={cn(
            'text-left bg-white p-5 rounded-2xl border shadow-sm transition-all cursor-pointer hover:border-[#F26522]/50 hover:shadow-md',
            categoryFilter === 'all'
              ? 'border-[#1A1F3C] ring-2 ring-[#1A1F3C]/10'
              : 'border-gray-100'
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-black uppercase tracking-widest text-gray-400">Showing Entries</span>
            <Users size={18} className="text-[#F26522]" />
          </div>
          <p className="text-3xl font-black text-[#1A1F3C]">{filteredItems.length}</p>
          <p className="text-xs font-medium text-gray-500 mt-1">Sorted newest first</p>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={cn(
              'px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer',
              categoryFilter === 'all'
                ? 'bg-[#1A1F3C] text-white shadow-sm'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            )}
          >
            All Activity ({combinedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('member_signup')}
            className={cn(
              'px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5',
              categoryFilter === 'member_signup'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
            )}
          >
            <UserPlus size={13} />
            <span>New Member Sign-Ups ({stats.totalSignups})</span>
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('staff_action')}
            className={cn(
              'px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5',
              categoryFilter === 'staff_action'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200'
            )}
          >
            <ShieldCheck size={13} />
            <span>Staff Actions ({stats.totalStaff})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, action, group..."
              className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium outline-none focus:bg-white focus:ring-2 focus:ring-[#F26522]"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5">
            <Calendar size={13} className="text-gray-500 shrink-0" />
            <label htmlFor="activity-from-date" className="text-[11px] font-bold text-gray-600 whitespace-nowrap">
              From:
            </label>
            <input
              id="activity-from-date"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="bg-transparent text-xs font-bold text-[#1A1F3C] outline-none cursor-pointer"
            />
            {fromDate && (
              <button
                type="button"
                onClick={() => setFromDate('')}
                className="p-0.5 text-gray-500 hover:text-gray-900 hover:bg-gray-200 rounded cursor-pointer"
                aria-label="Clear date filter"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
          {error}
        </div>
      )}

      {/* Activity Feed Table */}
      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-gray-400 space-y-3">
            <RefreshCw size={28} className="animate-spin mx-auto text-[#F26522]" />
            <p className="font-bold text-sm">Loading activity log...</p>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-16 text-center space-y-2">
            <Activity size={40} className="mx-auto text-gray-300" />
            <h4 className="font-black text-[#1A1F3C] text-lg">No Matching Activity</h4>
            <p className="text-xs font-medium text-gray-500">
              Try clearing your search or date filter to see more records.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100 text-[10px] font-black uppercase tracking-widest text-gray-400">
                  <th className="p-4 whitespace-nowrap">Date & Time</th>
                  <th className="p-4 whitespace-nowrap">Type</th>
                  <th className="p-4 whitespace-nowrap">Action</th>
                  <th className="p-4">Person</th>
                  <th className="p-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {filteredItems.map((item) => {
                  const formatted = formatTimestamp(item.timestamp);
                  const isSignup = item.category === 'member_signup';
                  return (
                    <tr key={item.key} className="hover:bg-gray-50/70 transition-colors">
                      <td className="p-4 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-[#1A1F3C]">{formatted.date}</span>
                          {formatted.time && (
                            <span className="text-[10px] font-medium text-gray-400">{formatted.time}</span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 whitespace-nowrap">
                        {isSignup ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black uppercase tracking-wider">
                            <UserPlus size={11} />
                            <span>New Member</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-black uppercase tracking-wider">
                            <ShieldCheck size={11} />
                            <span>Staff</span>
                          </span>
                        )}
                      </td>
                      <td className="p-4 whitespace-nowrap">
                        <span className="text-xs font-black text-[#1A1F3C]">{item.action}</span>
                      </td>
                      <td className="p-4">
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-[#1A1F3C]">{item.actorName}</span>
                          {(item.actorEmail || item.community) && (
                            <span className="text-[10px] font-medium text-gray-500">
                              {[item.actorEmail, item.community].filter(Boolean).join(' • ')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="text-xs font-medium text-gray-600 max-w-md">
                          {item.targetName && (
                            <span className="font-bold text-[#1A1F3C] mr-1.5">{item.targetName}</span>
                          )}
                          <span>{item.details || '—'}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Clear Logs Confirmation Modal */}
      {showClearModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h4 className="font-black text-[#1A1F3C] text-lg">Clear Saved Activity Logs?</h4>
                <p className="text-xs font-medium text-gray-600 mt-1">
                  This will delete <strong>{logs.length}</strong> saved log entries. Your registered members and their registration dates will <strong>not</strong> be affected.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                disabled={isClearing}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearLogs}
                disabled={isClearing}
                className="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50"
              >
                {isClearing ? 'Clearing...' : 'Clear Logs'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
