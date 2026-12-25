/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  X, Share2, Copy, Check, MessageCircle, Link as LinkIcon,
  ExternalLink, RotateCcw, Users, Smartphone, CheckCircle2
} from 'lucide-react';
import {
  getRegistrationFormUrl,
  getRegistrationShareMessage,
  generateWhatsAppShareUrl,
  WHATSAPP_COMMUNITY_OPTIONS
} from '../../lib/whatsapp';

interface ShareRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  communityOptions?: string[];
}

export const ShareRegistrationModal: React.FC<ShareRegistrationModalProps> = ({
  isOpen,
  onClose,
  communityOptions = WHATSAPP_COMMUNITY_OPTIONS
}) => {
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [customMessage, setCustomMessage] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const registrationUrl = getRegistrationFormUrl(selectedGroup === 'all' ? undefined : selectedGroup);

  useEffect(() => {
    if (isOpen) {
      setCustomMessage(getRegistrationShareMessage(selectedGroup === 'all' ? undefined : selectedGroup));
      setCopiedLink(false);
      setCopiedMessage(false);
      setShareFeedback(null);
    }
  }, [isOpen, selectedGroup]);

  if (!isOpen) return null;

  const copyTextToClipboard = (text: string, onDone: () => void) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(onDone).catch(() => {
          const el = document.createElement('textarea');
          el.value = text;
          document.body.appendChild(el);
          el.select();
          document.execCommand('copy');
          document.body.removeChild(el);
          onDone();
        });
      } else {
        const el = document.createElement('textarea');
        el.value = text;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        onDone();
      }
    } catch (err) {
      console.error('Clipboard copy failed:', err);
    }
  };

  const handleCopyLink = () => {
    copyTextToClipboard(registrationUrl, () => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    });
  };

  const handleCopyMessage = () => {
    copyTextToClipboard(customMessage, () => {
      setCopiedMessage(true);
      setTimeout(() => setCopiedMessage(false), 2500);
    });
  };

  const handleResetMessage = () => {
    setCustomMessage(getRegistrationShareMessage(selectedGroup === 'all' ? undefined : selectedGroup));
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Light Up Prayer House — Member Registration',
          text: customMessage,
          url: registrationUrl,
        });
        setShareFeedback('Registration form shared successfully!');
        setTimeout(() => setShareFeedback(null), 3000);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.warn('Share error:', err);
        }
      }
    } else {
      handleCopyMessage();
      setShareFeedback('Message copied! Paste it into WhatsApp, SMS, or any chat.');
      setTimeout(() => setShareFeedback(null), 3500);
    }
  };

  const mergedGroups = Array.from(new Set([...WHATSAPP_COMMUNITY_OPTIONS, ...communityOptions])).filter(
    g => g && g !== 'Unassigned'
  );

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-gray-100 overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-[#1A1F3C] text-white p-6 flex items-start justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 bg-[#F26522]/20 border border-[#F26522]/40 rounded-full text-[10px] font-black uppercase tracking-widest text-amber-300">
              <Share2 size={11} />
              <span>Member Self-Registration</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black tracking-tight">Share Registration Form</h3>
            <p className="text-xs text-gray-300 font-medium">
              Send this link to members so they can register comfortably with just their Zoom Name, WhatsApp Name, Phone & Prayer Group.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 bg-white/10 hover:bg-white/20 rounded-xl text-gray-300 hover:text-white transition-all cursor-pointer"
            aria-label="Close modal"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {shareFeedback && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center space-x-2">
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              <span>{shareFeedback}</span>
            </div>
          )}

          {/* Optional Group Pre-selection */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-black uppercase tracking-wider text-gray-500 flex items-center space-x-1.5">
              <Users size={13} className="text-[#F26522]" />
              <span>Pre-Select Prayer Group (Optional)</span>
            </label>
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-[#1A1F3C] outline-none focus:ring-2 focus:ring-[#F26522] cursor-pointer"
            >
              <option value="all">General Link (Member selects their own group)</option>
              {mergedGroups.map(group => (
                <option key={group} value={group}>Pre-select: {group}</option>
              ))}
            </select>
          </div>

          {/* Direct Registration Link */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-black uppercase tracking-wider text-gray-500 flex items-center space-x-1.5">
              <LinkIcon size={13} className="text-blue-600" />
              <span>Direct Registration Form Link</span>
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                readOnly
                value={registrationUrl}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="flex-1 px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono font-bold text-[#1A1F3C] outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="flex-1 sm:flex-none px-4 py-3 bg-[#1A1F3C] hover:bg-[#282E5C] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
                >
                  {copiedLink ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  <span>{copiedLink ? 'Copied!' : 'Copy Link'}</span>
                </button>
                <a
                  href={registrationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-3 bg-gray-100 hover:bg-gray-200 text-[#1A1F3C] rounded-xl text-xs font-bold flex items-center justify-center transition-all"
                  title="Preview Registration Form"
                >
                  <ExternalLink size={15} />
                </a>
              </div>
            </div>
          </div>

          {/* Editable Invitation Message */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-black uppercase tracking-wider text-gray-500 flex items-center space-x-1.5">
                <MessageCircle size={13} className="text-[#25D366]" />
                <span>Invitation Message (Editable)</span>
              </label>
              <button
                type="button"
                onClick={handleResetMessage}
                className="text-[10px] font-bold text-gray-400 hover:text-[#F26522] flex items-center space-x-1 cursor-pointer"
              >
                <RotateCcw size={11} />
                <span>Reset Default</span>
              </button>
            </div>
            <textarea
              rows={7}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-[#1A1F3C] outline-none focus:ring-2 focus:ring-[#25D366] leading-relaxed"
            />
          </div>

          {/* Share Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
            <a
              href={generateWhatsAppShareUrl(customMessage)}
              target="_blank"
              rel="noopener noreferrer"
              className="py-3.5 px-4 bg-[#25D366] hover:bg-[#1fb857] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 shadow-md shadow-[#25D366]/20 transition-all"
            >
              <MessageCircle size={16} />
              <span>Share on WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={handleCopyMessage}
              className="py-3.5 px-4 bg-[#F26522] hover:bg-[#d9561a] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 shadow-md shadow-[#F26522]/20 transition-all cursor-pointer"
            >
              {copiedMessage ? <Check size={16} /> : <Copy size={16} />}
              <span>{copiedMessage ? 'Message Copied!' : 'Copy Message'}</span>
            </button>

            <button
              type="button"
              onClick={handleNativeShare}
              className="py-3.5 px-4 bg-gray-100 hover:bg-gray-200 text-[#1A1F3C] rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 transition-all cursor-pointer"
            >
              <Smartphone size={16} />
              <span>More Share</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ShareRegistrationModal;
