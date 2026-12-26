/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Send,
  Megaphone,
  MessageCircle,
  Copy,
  Check,
  Search,
  Users,
  X,
  CheckCircle2,
  Power,
  ExternalLink,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { UserProfile } from '../../types';
import {
  BroadcastTone,
  useActiveBroadcast,
  publishBroadcastMessage,
  clearBroadcastMessage,
} from '../../lib/broadcast';
import {
  getMemberWhatsAppCommunity,
  getWhatsAppConfig,
  WhatsAppConfig,
} from '../../lib/whatsapp';
import { formatPhoneForWhatsApp } from '../../lib/followup';
import { SUPER_ADMIN_EMAILS } from '../../lib/auth';
import { cn } from '../../lib/utils';

type AudienceMode = 'all' | 'groups' | 'selected';

interface AdminBroadcastTabProps {
  members: UserProfile[];
  communityOptions: string[];
  senderName: string;
  onLogAction: (action: string, targetName?: string, details?: string, community?: string) => void;
}

const findGroupUrl = (groupName: string, cfg: WhatsAppConfig | null): string => {
  if (!cfg?.regionalGroups) return '';
  const n = groupName.toLowerCase();
  if (n.includes('esther')) return cfg.regionalGroups.esther_benin || '';
  if (n.includes('david')) return cfg.regionalGroups.king_david_lagos || '';
  if (n.includes('joyful')) return cfg.regionalGroups.joyful_abuja || '';
  if (n.includes('peace')) return cfg.regionalGroups.peace_abuja_2 || '';
  if (n.includes('praise')) return cfg.regionalGroups.praise_abuja_3 || '';
  if (n.includes('mercy')) return cfg.regionalGroups.mercy_abuja_4 || '';
  if (n.includes('grace')) return cfg.regionalGroups.grace_asaba || '';
  if (n.includes('global') || n.includes('international')) return cfg.regionalGroups.global || '';
  return '';
};

export default function AdminBroadcastTab({
  members,
  communityOptions,
  senderName,
  onLogAction,
}: AdminBroadcastTabProps) {
  const activeBroadcast = useActiveBroadcast();

  const [waConfig, setWaConfig] = useState<WhatsAppConfig | null>(null);
  const [audienceMode, setAudienceMode] = useState<AudienceMode>('all');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [selectedMemberGroupFilter, setSelectedMemberGroupFilter] = useState<string>('all');
  const [selectedMemberUids, setSelectedMemberUids] = useState<Record<string, boolean>>({});
  const [recipientSearch, setRecipientSearch] = useState('');

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sentUids, setSentUids] = useState<Record<string, boolean>>({});
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [copiedPhones, setCopiedPhones] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Optional in-app banner section (collapsed by default so WhatsApp messaging stays front and center)
  const [showBannerOptions, setShowBannerOptions] = useState(false);
  const [tone, setTone] = useState<BroadcastTone>('announcement');
  const [isPublishing, setIsPublishing] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    getWhatsAppConfig()
      .then((cfg) => setWaConfig(cfg))
      .catch(() => {});
  }, []);

  // Exclude admin/staff accounts so messages target real members
  const realMembers = useMemo(() => {
    return members.filter((m) => {
      const emailLower = (m.email || '').toLowerCase().trim();
      if (m.role === 'super_admin' || m.role === 'admin_assistant') return false;
      if (emailLower && SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === emailLower)) return false;
      if (typeof m.uid === 'string' && m.uid.startsWith('admin-master-')) return false;
      if ((m as any).isPreAssignedAdmin) return false;
      return true;
    });
  }, [members]);

  // All real members normalized with WhatsApp phone digits
  const normalizedMembers = useMemo(() => {
    return realMembers
      .map((m) => {
        const rawPhone = (m.phone || '').trim();
        const waDigits = formatPhoneForWhatsApp(rawPhone);
        const name = (m.displayName || m.zoomName || m.whatsappName || 'Beloved').trim();
        const community = getMemberWhatsAppCommunity(m);
        return { member: m, rawPhone, waDigits, name, community };
      })
      .filter((r) => r.waDigits.length >= 7);
  }, [realMembers]);

  // Toggle a prayer group in "Selected Group(s)" mode
  const handleToggleGroup = (groupName: string) => {
    setSelectedGroups((prev) =>
      prev.includes(groupName) ? prev.filter((g) => g !== groupName) : [...prev, groupName]
    );
    setSentUids({});
  };

  // List visible in the recipient picker/sender table
  const visibleRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    return normalizedMembers.filter((r) => {
      if (audienceMode === 'groups') {
        if (selectedGroups.length === 0) return false;
        const commLower = r.community.toLowerCase();
        if (!selectedGroups.some((g) => commLower.includes(g.toLowerCase()))) return false;
      } else if (audienceMode === 'selected' && selectedMemberGroupFilter !== 'all') {
        if (!r.community.toLowerCase().includes(selectedMemberGroupFilter.toLowerCase())) {
          return false;
        }
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.rawPhone.toLowerCase().includes(q) ||
        r.community.toLowerCase().includes(q)
      );
    });
  }, [normalizedMembers, audienceMode, selectedGroups, selectedMemberGroupFilter, recipientSearch]);

  // Actual final target recipients who will receive the message
  const targetRecipients = useMemo(() => {
    if (audienceMode === 'all') return normalizedMembers;
    if (audienceMode === 'groups') {
      if (selectedGroups.length === 0) return [];
      return normalizedMembers.filter((r) => {
        const commLower = r.community.toLowerCase();
        return selectedGroups.some((g) => commLower.includes(g.toLowerCase()));
      });
    }
    return normalizedMembers.filter((r) => Boolean(selectedMemberUids[r.member.uid]));
  }, [normalizedMembers, audienceMode, selectedGroups, selectedMemberUids]);

  const sentCount = useMemo(
    () => targetRecipients.filter((r) => sentUids[r.member.uid]).length,
    [targetRecipients, sentUids]
  );

  const nextUnsent = useMemo(
    () => targetRecipients.find((r) => !sentUids[r.member.uid]) || null,
    [targetRecipients, sentUids]
  );

  const progressPercent =
    targetRecipients.length > 0 ? Math.round((sentCount / targetRecipients.length) * 100) : 0;

  const buildPersonalizedMessage = (name: string) => {
    const header = title.trim() ? `*${title.trim()}*\n\n` : '';
    const body = message.trim()
      ? message.trim().replace(/\{name\}/gi, name)
      : `Praise God ${name}, greetings from Light Up Prayer House!`;
    return `${header}${body}`;
  };

  const getAudienceLabel = () => {
    if (audienceMode === 'all') return 'All Members (General Platform)';
    if (audienceMode === 'groups') {
      return selectedGroups.length > 0 ? selectedGroups.join(', ') : 'No groups selected';
    }
    return `${targetRecipients.length} Selected Member${targetRecipients.length === 1 ? '' : 's'}`;
  };

  const handleToggleMember = (uid: string) => {
    setSelectedMemberUids((prev) => ({ ...prev, [uid]: !prev[uid] }));
  };

  const handleSelectAllVisible = () => {
    const next = { ...selectedMemberUids };
    visibleRecipients.forEach((r) => {
      next[r.member.uid] = true;
    });
    setSelectedMemberUids(next);
  };

  const handleClearSelectedMembers = () => {
    setSelectedMemberUids({});
    setSentUids({});
  };

  const handleCopyMessage = async () => {
    const text = buildPersonalizedMessage('Beloved');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessage(true);
      onLogAction(
        'Copied WhatsApp Message',
        getAudienceLabel(),
        message.trim().slice(0, 140) || 'WhatsApp broadcast draft'
      );
      setTimeout(() => setCopiedMessage(false), 2500);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Could not copy message automatically. Please select and copy it manually.',
      });
    }
  };

  const handleCopyPhones = async () => {
    const list = targetRecipients.map((r) => `+${r.waDigits}`).join(', ');
    if (!list) return;
    try {
      await navigator.clipboard.writeText(list);
      setCopiedPhones(true);
      setTimeout(() => setCopiedPhones(false), 2500);
    } catch {
      setFeedback({ type: 'error', text: 'Could not copy phone numbers.' });
    }
  };

  const handleMarkSent = (recipient: { member: UserProfile; name: string; community: string }) => {
    setSentUids((prev) => ({ ...prev, [recipient.member.uid]: true }));
    if (sentCount === 0) {
      onLogAction(
        'Started WhatsApp Message',
        getAudienceLabel(),
        message.trim().slice(0, 140) || `Sent to ${recipient.name}`,
        recipient.community !== 'Unassigned' ? recipient.community : undefined
      );
    }
  };

  const handlePublishBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) {
      setFeedback({ type: 'error', text: 'Please enter a custom message first.' });
      return;
    }

    setIsPublishing(true);
    setFeedback(null);
    try {
      await publishBroadcastMessage({
        title,
        message: message.replace(/\{name\}/gi, 'Beloved'),
        tone,
        targetGroup: audienceMode === 'groups' && selectedGroups.length === 1 ? selectedGroups[0] : 'all',
        sentBy: senderName,
      });
      onLogAction(
        'Published Broadcast Banner',
        getAudienceLabel(),
        title.trim() ? `${title.trim()}: ${message.trim().slice(0, 120)}` : message.trim().slice(0, 160)
      );
      setFeedback({
        type: 'success',
        text: 'Announcement banner is now live inside the app.',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to publish banner.' });
    } finally {
      setIsPublishing(false);
    }
  };

  const handleClearBanner = async () => {
    setIsClearing(true);
    setFeedback(null);
    try {
      await clearBroadcastMessage(senderName);
      onLogAction('Cleared Broadcast Banner', 'Site Banner', 'Turned off live announcement banner');
      setFeedback({ type: 'success', text: 'Live announcement banner turned off.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to turn off banner.' });
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-2xl font-black text-[#1A1F3C] flex items-center gap-2.5">
            <MessageCircle size={26} className="text-[#25D366]" />
            <span>WhatsApp Message Center</span>
          </h3>
          <p className="text-gray-500 text-sm font-medium mt-1">
            Send a custom WhatsApp message to all members, selected prayer groups, or chosen individual members.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-xl text-xs font-black text-emerald-900 self-start md:self-center">
          <Users size={15} className="text-emerald-600" />
          <span>{targetRecipients.length} Selected Recipient{targetRecipients.length === 1 ? '' : 's'}</span>
        </div>
      </div>

      {feedback && (
        <div
          className={cn(
            'p-4 rounded-2xl border text-xs font-bold flex items-center justify-between',
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          )}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="p-1 rounded-lg hover:bg-black/5 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Step 1: Choose Who to Message */}
      <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
        <h4 className="text-xs font-black uppercase tracking-widest text-gray-400">
          1. Choose Who Receives This WhatsApp Message
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => {
              setAudienceMode('all');
              setSentUids({});
            }}
            className={cn(
              'p-4 rounded-2xl border text-left transition-all cursor-pointer',
              audienceMode === 'all'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                : 'bg-gray-50 hover:bg-gray-100 text-[#1A1F3C] border-gray-200'
            )}
          >
            <p className="font-black text-sm">All Members</p>
            <p className={cn('text-xs font-medium mt-0.5', audienceMode === 'all' ? 'text-emerald-100' : 'text-gray-500')}>
              General platform ({normalizedMembers.length} with WhatsApp)
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setAudienceMode('groups');
              setSentUids({});
            }}
            className={cn(
              'p-4 rounded-2xl border text-left transition-all cursor-pointer',
              audienceMode === 'groups'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                : 'bg-gray-50 hover:bg-gray-100 text-[#1A1F3C] border-gray-200'
            )}
          >
            <p className="font-black text-sm">Selected Group(s)</p>
            <p className={cn('text-xs font-medium mt-0.5', audienceMode === 'groups' ? 'text-emerald-100' : 'text-gray-500')}>
              Pick one or more prayer groups
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setAudienceMode('selected');
              setSentUids({});
            }}
            className={cn(
              'p-4 rounded-2xl border text-left transition-all cursor-pointer',
              audienceMode === 'selected'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20'
                : 'bg-gray-50 hover:bg-gray-100 text-[#1A1F3C] border-gray-200'
            )}
          >
            <p className="font-black text-sm">Selected Member(s)</p>
            <p className={cn('text-xs font-medium mt-0.5', audienceMode === 'selected' ? 'text-emerald-100' : 'text-gray-500')}>
              Choose specific people in a group or all
            </p>
          </button>
        </div>

        {/* Group Multi-Select Chips */}
        {audienceMode === 'groups' && (
          <div className="pt-2 space-y-2">
            <p className="text-xs font-bold text-gray-600">Select one or more prayer groups:</p>
            <div className="flex flex-wrap gap-2">
              {communityOptions.map((opt) => {
                const count = normalizedMembers.filter((r) =>
                  r.community.toLowerCase().includes(opt.toLowerCase())
                ).length;
                const active = selectedGroups.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handleToggleGroup(opt)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer',
                      active
                        ? 'bg-[#1A1F3C] text-white border-[#1A1F3C]'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                    )}
                  >
                    {active ? <CheckSquare size={14} className="text-emerald-400" /> : <Square size={14} className="text-gray-400" />}
                    <span>{opt}</span>
                    <span className={cn('px-1.5 py-0.5 rounded-md text-[10px] font-black', active ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500')}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Group Scope Filter for Individual Member Selection */}
        {audienceMode === 'selected' && (
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <label htmlFor="member-picker-group" className="text-xs font-bold text-gray-600">
              Show members from:
            </label>
            <select
              id="member-picker-group"
              value={selectedMemberGroupFilter}
              onChange={(e) => setSelectedMemberGroupFilter(e.target.value)}
              className="px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-[#1A1F3C] outline-none cursor-pointer"
            >
              <option value="all">General Platform (All Groups)</option>
              {communityOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSelectAllVisible}
              className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold cursor-pointer"
            >
              Select All Shown ({visibleRecipients.length})
            </button>
            {targetRecipients.length > 0 && (
              <button
                type="button"
                onClick={handleClearSelectedMembers}
                className="px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Clear Selection
              </button>
            )}
          </div>
        )}
      </div>

      {/* Step 2: Compose Custom WhatsApp Message */}
      <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
        <h4 className="text-xs font-black uppercase tracking-widest text-gray-400">
          2. Write Your Custom WhatsApp Message
        </h4>

        <div className="space-y-1.5">
          <label htmlFor="broadcast-title" className="block text-xs font-bold text-gray-700">
            Heading (Optional — shown bold in WhatsApp)
          </label>
          <input
            id="broadcast-title"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Special Prayer Alert, Meeting Reminder..."
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-[#1A1F3C] outline-none focus:bg-white focus:ring-2 focus:ring-[#25D366]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="broadcast-message" className="block text-xs font-bold text-gray-700">
              Message Body
            </label>
            <span className="text-[11px] font-medium text-gray-400">
              Use <code className="font-mono font-bold text-emerald-600">{'{name}'}</code> to insert each member&apos;s name automatically
            </span>
          </div>
          <textarea
            id="broadcast-message"
            rows={4}
            maxLength={1000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Grace and peace {name}! Please remember our prayer session tonight..."
            className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-[#1A1F3C] outline-none focus:bg-white focus:ring-2 focus:ring-[#25D366] resize-y"
          />
          <p className="text-[11px] text-gray-400 text-right">{message.length}/1000 characters</p>
        </div>

        {/* Group & Broadcast List Quick Actions */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleCopyMessage}
            disabled={!message.trim()}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1A1F3C] hover:bg-[#282E5C] text-white rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-40"
          >
            {copiedMessage ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            <span>{copiedMessage ? 'Message Copied!' : 'Copy Message'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyPhones}
            disabled={targetRecipients.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-[#1A1F3C] rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-40"
            title="Copy selected phone numbers for a WhatsApp Broadcast List"
          >
            {copiedPhones ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
            <span>{copiedPhones ? 'Phones Copied!' : `Copy ${targetRecipients.length} Phones`}</span>
          </button>

          {audienceMode === 'all' && waConfig?.mainGroupUrl && (
            <a
              href={waConfig.mainGroupUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-black uppercase tracking-wider"
            >
              <ExternalLink size={13} />
              <span>Open General Platform Group</span>
            </a>
          )}

          {audienceMode === 'groups' &&
            selectedGroups.map((g) => {
              const url = findGroupUrl(g, waConfig);
              if (!url) return null;
              return (
                <a
                  key={g}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold"
                >
                  <ExternalLink size={12} />
                  <span>Open {g}</span>
                </a>
              );
            })}
        </div>
      </div>

      {/* Step 3: Send to Each Member on WhatsApp */}
      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="font-black text-[#1A1F3C] text-base flex items-center gap-2">
                <Send size={17} className="text-[#25D366]" />
                <span>3. Send on WhatsApp ({targetRecipients.length} selected)</span>
              </h4>
              <p className="text-xs font-medium text-gray-500 mt-0.5">
                WhatsApp requires one tap per chat—use <strong>Send Next</strong> or tap <strong>Send</strong> on each member. Sent: <strong>{sentCount}/{targetRecipients.length}</strong>
              </p>
            </div>

            {nextUnsent && (
              <a
                href={`https://wa.me/${nextUnsent.waDigits}?text=${encodeURIComponent(buildPersonalizedMessage(nextUnsent.name))}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleMarkSent(nextUnsent)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#25D366] hover:bg-[#1fb857] text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-emerald-600/20 shrink-0"
              >
                <MessageCircle size={15} />
                <span>Send Next ({nextUnsent.name.split(' ')[0]})</span>
              </a>
            )}
          </div>

          {targetRecipients.length > 0 && (
            <div className="space-y-1">
              <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#25D366] transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <p className="text-[11px] font-bold text-gray-500 text-right">
                {progressPercent}% sent ({sentCount} of {targetRecipients.length})
              </p>
            </div>
          )}

          <div className="relative w-full sm:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={recipientSearch}
              onChange={(e) => setRecipientSearch(e.target.value)}
              placeholder="Search member, phone, or group..."
              className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium outline-none focus:bg-white focus:ring-2 focus:ring-[#25D366]"
            />
          </div>
        </div>

        {visibleRecipients.length === 0 ? (
          <div className="p-12 text-center text-gray-400 space-y-2">
            <MessageCircle size={36} className="mx-auto text-gray-300" />
            <p className="text-sm font-bold text-gray-500">
              {audienceMode === 'groups' && selectedGroups.length === 0
                ? 'Select at least one prayer group above to see members.'
                : 'No members with valid WhatsApp numbers match your selection.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 max-h-[440px] overflow-y-auto">
            {visibleRecipients.map((recipient) => {
              const { member, rawPhone, waDigits, name, community } = recipient;
              const isSelected = audienceMode !== 'selected' || Boolean(selectedMemberUids[member.uid]);
              const isSent = Boolean(sentUids[member.uid]);
              const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(buildPersonalizedMessage(name))}`;

              return (
                <div
                  key={member.uid}
                  className={cn(
                    'p-4 flex items-center justify-between gap-3 transition-colors',
                    isSent ? 'bg-emerald-50/40' : isSelected && audienceMode === 'selected' ? 'bg-blue-50/30' : 'hover:bg-gray-50/70'
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {audienceMode === 'selected' && (
                      <button
                        type="button"
                        onClick={() => handleToggleMember(member.uid)}
                        className="shrink-0 text-gray-500 hover:text-emerald-600 cursor-pointer"
                        aria-label={`Select ${name}`}
                      >
                        {isSelected ? (
                          <CheckSquare size={19} className="text-emerald-600" />
                        ) : (
                          <Square size={19} className="text-gray-300" />
                        )}
                      </button>
                    )}

                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1A1F3C] truncate flex items-center gap-1.5">
                        <span>{name}</span>
                        {isSent && <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />}
                      </p>
                      <p className="text-xs font-medium text-gray-500 truncate">
                        {rawPhone} • {community}
                      </p>
                    </div>
                  </div>

                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handleMarkSent(recipient)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider shrink-0 transition-all',
                      isSent
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-[#25D366] hover:bg-[#1fb857] text-white shadow-sm'
                    )}
                    title={`Open WhatsApp chat with ${name} (+${waDigits})`}
                  >
                    <MessageCircle size={13} />
                    <span>{isSent ? 'Resend' : 'Send'}</span>
                  </a>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Optional In-App Site Banner (Collapsed by Default) */}
      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setShowBannerOptions((v) => !v)}
          className="w-full p-5 flex items-center justify-between text-left hover:bg-gray-50 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <Megaphone size={18} className="text-[#F26522]" />
            <div>
              <p className="text-sm font-black text-[#1A1F3C]">
                Optional: Also Show as Live Website Banner
              </p>
              <p className="text-xs font-medium text-gray-500">
                {activeBroadcast ? 'A live banner is currently ON' : 'Display this message at the top of the app for visitors'}
              </p>
            </div>
          </div>
          {showBannerOptions ? <ChevronUp size={18} className="text-gray-400" /> : <ChevronDown size={18} className="text-gray-400" />}
        </button>

        {showBannerOptions && (
          <form onSubmit={handlePublishBanner} className="p-5 pt-0 border-t border-gray-100 space-y-4 mt-2">
            {activeBroadcast && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 mt-3">
                <p className="text-xs font-bold text-[#1A1F3C]">
                  Live: {activeBroadcast.title ? `${activeBroadcast.title}: ` : ''}
                  {activeBroadcast.message}
                </p>
                <button
                  type="button"
                  onClick={handleClearBanner}
                  disabled={isClearing}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white text-rose-700 border border-rose-200 rounded-lg text-[11px] font-black uppercase cursor-pointer"
                >
                  <Power size={12} />
                  <span>{isClearing ? 'Turning Off...' : 'Turn Off'}</span>
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as BroadcastTone)}
                className="px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-[#1A1F3C] outline-none cursor-pointer"
              >
                <option value="announcement">Announcement (Navy)</option>
                <option value="prayer">Prayer Call (Orange)</option>
                <option value="urgent">Urgent Notice (Red)</option>
              </select>

              <button
                type="submit"
                disabled={isPublishing || !message.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#F26522] hover:bg-[#d9561a] text-white rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-40"
              >
                <Send size={13} />
                <span>{isPublishing ? 'Publishing...' : 'Publish Banner'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
