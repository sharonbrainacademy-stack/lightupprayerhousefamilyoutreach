/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  UserPlus, MessageSquare, CheckCircle2, MessageCircle, Video,
  Share2, Copy, Check, Lock, ShieldCheck, User, Phone, Users, Edit3
} from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '../lib/auth';
import { db } from '../lib/firebase';
import { cn } from '../lib/utils';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import {
  getWhatsAppConfig,
  isWhatsAppReferral,
  generateWhatsAppShareUrl,
  getRegistrationFormUrl,
  WHATSAPP_COMMUNITY_OPTIONS
} from '../lib/whatsapp';
import { useZoomSession } from '../lib/ZoomContext';

export default function Join() {
  const [searchParams] = useSearchParams();
  const { user, profile } = useAuth();
  const {
    launchZoom,
    localMemberProfile,
    saveMemberRegistration
  } = useZoomSession();

  const [activeTab, setActiveTab] = useState<'register' | 'testimony'>('register');

  // Determine preselected group from URL ?group=...
  const groupParam = searchParams.get('group') || '';

  // Registration details state (Zoom Name, WhatsApp Name, WhatsApp Phone, Prayer Group, Timezone)
  const [zoomName, setZoomName] = useState('');
  const [whatsappName, setWhatsappName] = useState('');
  const [phone, setPhone] = useState('');
  const [timezone, setTimezone] = useState('WAT (Nigeria)');
  const [preferredGroup, setPreferredGroup] = useState('');
  const [isWhatsappConfirmed, setIsWhatsappConfirmed] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [registrationSuccess, setRegistrationSuccess] = useState(false);
  const [showFormOverride, setShowFormOverride] = useState(false);
  const [savedSummary, setSavedSummary] = useState<{
    zoomName: string;
    whatsappName: string;
    phone: string;
    group: string;
  } | null>(null);

  // WhatsApp prayer cells list
  const [whatsappGroups, setWhatsappGroups] = useState(
    WHATSAPP_COMMUNITY_OPTIONS.map(name => ({ name, link: '' }))
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const isFromWhatsapp = isWhatsAppReferral();

  useEffect(() => {
    getWhatsAppConfig().then(cfg => {
      if (cfg.regionalGroups) {
        setWhatsappGroups([
          { name: "Esther’s Group (Benin)", link: cfg.regionalGroups.esther_benin || cfg.regionalGroups.west_africa || '' },
          { name: "King David’s Group (Lagos)", link: cfg.regionalGroups.king_david_lagos || '' },
          { name: "Joyful Group (Abuja 1)", link: cfg.regionalGroups.joyful_abuja || '' },
          { name: "Peace Group (Abuja 2)", link: cfg.regionalGroups.peace_abuja_2 || '' },
          { name: "Praise Group (Abuja 3)", link: cfg.regionalGroups.praise_abuja_3 || '' },
          { name: "Mercy Group (Abuja 4)", link: cfg.regionalGroups.mercy_abuja_4 || '' },
          { name: "Grace Group (Asaba)", link: cfg.regionalGroups.grace_asaba || cfg.regionalGroups.europe_uk || '' },
          { name: "Global / International", link: cfg.regionalGroups.global || '' },
        ]);
      }
    });
  }, []);

  // Pre-fill from existing local registration, profile (if member), or URL ?group=
  useEffect(() => {
    const sourceProfile = localMemberProfile || (profile?.role === 'member' ? profile : null);

    if (sourceProfile) {
      if (!zoomName && (sourceProfile.zoomName || sourceProfile.displayName)) {
        setZoomName(sourceProfile.zoomName || sourceProfile.displayName || '');
      }
      if (!whatsappName && sourceProfile.whatsappName) {
        setWhatsappName(sourceProfile.whatsappName);
      }
      if (!phone && sourceProfile.phone) {
        setPhone(sourceProfile.phone);
      }
      if (sourceProfile.timezone) {
        setTimezone(sourceProfile.timezone);
      }
    }

    if (groupParam) {
      const normalizedParam = groupParam.trim().toLowerCase() === 'joyful group (abuja)'
        ? 'Joyful Group (Abuja 1)'
        : groupParam.trim();
      const matchedOption = WHATSAPP_COMMUNITY_OPTIONS.find(
        opt => opt.toLowerCase() === normalizedParam.toLowerCase()
      );
      setPreferredGroup(matchedOption || normalizedParam);
    } else if (sourceProfile) {
      const savedGroup = sourceProfile.whatsappGroupName || sourceProfile.whatsappCommunity;
      if (savedGroup && savedGroup !== 'Unassigned') {
        setPreferredGroup(
          savedGroup.trim().toLowerCase() === 'joyful group (abuja)'
            ? 'Joyful Group (Abuja 1)'
            : savedGroup
        );
      }
    }
  }, [localMemberProfile, profile, groupParam]);

  const handleCopyReferralLink = () => {
    const url = getRegistrationFormUrl(groupParam || undefined);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url);
      } else {
        const el = document.createElement('textarea');
        el.value = url;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 3000);
    } catch (err) {
      console.error('Copy link failed:', err);
    }
  };

  // Testimony state
  const [testimonyName, setTestimonyName] = useState('');
  const [category, setCategory] = useState<'Healing' | 'Deliverance' | 'Provision' | 'Restoration' | 'Other'>('Healing');
  const [story, setStory] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submittingTestimony, setSubmittingTestimony] = useState(false);
  const [testimonySuccess, setTestimonySuccess] = useState('');
  const [testimonyError, setTestimonyError] = useState('');

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanZoom = zoomName.trim();
    const cleanWhatsApp = whatsappName.trim();
    const cleanPhone = phone.trim();
    const phoneDigitsOnly = cleanPhone.replace(/\D/g, '');
    const cleanGroup = preferredGroup.trim();
    const cleanTimezone = timezone.trim();

    if (!cleanZoom) {
      setFormError('Please enter your Zoom name (exactly as it appears during Zoom prayers).');
      return;
    }
    if (!cleanWhatsApp) {
      setFormError('Please enter your WhatsApp name.');
      return;
    }
    if (!cleanPhone || phoneDigitsOnly.length < 10 || phoneDigitsOnly.length > 15) {
      setFormError('Please enter a valid WhatsApp phone number (10–15 digits).');
      return;
    }
    if (!isWhatsappConfirmed) {
      setFormError('Please confirm that this phone number is active on WhatsApp.');
      return;
    }
    if (!cleanGroup || cleanGroup === 'Unassigned') {
      setFormError('Please select your Prayer Group / Community.');
      return;
    }
    if (!cleanTimezone) {
      setFormError('Please select your timezone.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await saveMemberRegistration({
        zoomName: cleanZoom,
        whatsappName: cleanWhatsApp,
        displayName: cleanZoom,
        phone: cleanPhone,
        timezone: cleanTimezone,
        whatsappCommunity: cleanGroup,
        whatsappGroupName: cleanGroup,
        whatsappConfirmed: isWhatsappConfirmed,
      });

      if (result.success) {
        setSavedSummary({
          zoomName: cleanZoom,
          whatsappName: cleanWhatsApp,
          phone: cleanPhone,
          group: preferredGroup,
        });
        setRegistrationSuccess(true);
        setShowFormOverride(false);
        setIsWhatsappConfirmed(false);
      } else {
        setFormError(result.error || 'Could not complete registration. Please try again.');
      }
    } catch (err: any) {
      console.error('Registration submit error:', err);
      setFormError(err?.message || 'Could not save your registration. Please check your connection and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitTestimony = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestimonyError('');
    if (!story.trim()) {
      setTestimonyError('Please write your testimony story.');
      return;
    }
    setSubmittingTestimony(true);
    setTestimonySuccess('');
    try {
      const authorName = isAnonymous
        ? 'Anonymous'
        : (testimonyName.trim() || localMemberProfile?.zoomName || localMemberProfile?.displayName || profile?.displayName || 'Member');

      await addDoc(collection(db, 'testimonies'), {
        userId: user?.uid || localMemberProfile?.uid || 'member',
        name: authorName,
        country: 'Global',
        category,
        text: story.trim(),
        status: 'pending',
        isAnonymous,
        createdAt: serverTimestamp(),
      });
      setTestimonySuccess('Your testimony has been submitted for review! Praise God!');
      setStory('');
      setTestimonyName('');
      setTimeout(() => setTestimonySuccess(''), 5000);
    } catch (err) {
      console.error('Error submitting testimony:', err);
      setTestimonyError('Could not submit your testimony right now. Please try again.');
      handleFirestoreError(err, OperationType.CREATE, 'testimonies');
    } finally {
      setSubmittingTestimony(false);
    }
  };

  const activeRegDisplay = savedSummary || (localMemberProfile?.isRegistered ? {
    zoomName: localMemberProfile.zoomName || localMemberProfile.displayName || '',
    whatsappName: localMemberProfile.whatsappName || '',
    phone: localMemberProfile.phone || '',
    group: localMemberProfile.whatsappGroupName || localMemberProfile.whatsappCommunity || preferredGroup,
  } : null);

  const showConfirmationCard = Boolean((registrationSuccess || activeRegDisplay) && !showFormOverride);

  // Merge URL groupParam into dropdown if it's a custom group name
  const groupOptions = Array.from(
    new Set([
      ...WHATSAPP_COMMUNITY_OPTIONS,
      ...(groupParam.trim() ? [groupParam.trim()] : []),
    ])
  );

  return (
    <div className="pb-24">
      {/* Header */}
      <section className="bg-[#1A1F3C] py-20 relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
          <h1 className="text-4xl sm:text-5xl font-black text-white uppercase tracking-tight">
            Member <span className="text-[#F26522]">Registration</span>
          </h1>
          {groupParam && (
            <div className="inline-flex items-center space-x-2 px-4 py-1.5 bg-[#F26522]/20 border border-[#F26522]/40 rounded-full text-amber-200 text-xs font-black uppercase tracking-wider">
              <Users size={14} />
              <span>Group: {groupParam}</span>
            </div>
          )}
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
        <div className="flex flex-col lg:flex-row gap-12 lg:gap-16">
          {/* First: Registration & Testimony Forms */}
          <div className="lg:w-2/3 bg-white rounded-3xl shadow-2xl overflow-hidden border border-gray-100">
            <div className="flex border-b border-gray-100">
              <button
                type="button"
                onClick={() => setActiveTab('register')}
                className={`flex-1 py-5 sm:py-6 font-black uppercase tracking-[0.15em] text-xs transition-all flex items-center justify-center space-x-2 cursor-pointer ${activeTab === 'register' ? 'bg-[#1A1F3C] text-white' : 'text-gray-400 hover:text-[#1A1F3C]'}`}
              >
                <UserPlus size={16} />
                <span>Membership Registration</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('testimony')}
                className={`flex-1 py-5 sm:py-6 font-black uppercase tracking-[0.15em] text-xs transition-all flex items-center justify-center space-x-2 cursor-pointer ${activeTab === 'testimony' ? 'bg-[#1A1F3C] text-white' : 'text-gray-400 hover:text-[#1A1F3C]'}`}
              >
                <MessageSquare size={16} />
                <span>Share Testimony</span>
              </button>
            </div>

            <div className="p-6 sm:p-10 lg:p-12">
              {activeTab === 'register' ? (
                <div className="space-y-8">
                  {showConfirmationCard && activeRegDisplay ? (
                    <div className="bg-emerald-50 border border-emerald-100 p-6 sm:p-8 rounded-3xl text-center space-y-5">
                      <div className="w-16 h-16 bg-emerald-500 text-white rounded-full flex items-center justify-center mx-auto shadow-lg">
                        <CheckCircle2 size={32} />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-2xl font-black text-emerald-900">Registration Complete!</h3>
                        <p className="text-emerald-700 font-medium text-sm">
                          Welcome, <strong>{activeRegDisplay.zoomName}</strong>.
                        </p>
                      </div>

                      <div className="p-5 bg-white rounded-2xl border border-emerald-200/80 text-left grid grid-cols-1 sm:grid-cols-2 gap-4 shadow-sm">
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 block">Zoom Name</span>
                          <span className="text-sm font-black text-[#1A1F3C]">{activeRegDisplay.zoomName}</span>
                        </div>
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 block">WhatsApp Name</span>
                          <span className="text-sm font-black text-[#1A1F3C]">{activeRegDisplay.whatsappName || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 block">WhatsApp Phone</span>
                          <span className="text-sm font-mono font-bold text-[#1A1F3C]">{activeRegDisplay.phone || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 block">Prayer Group</span>
                          <span className="text-sm font-black text-emerald-700">{activeRegDisplay.group}</span>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-3 pt-2">
                        <button
                          type="button"
                          onClick={(e) => launchZoom(e, false, activeRegDisplay.zoomName, activeRegDisplay.phone)}
                          className="flex-1 py-3.5 bg-[#F26522] text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-2 hover:bg-[#d9561a] transition-all shadow-md cursor-pointer"
                        >
                          <Video size={16} />
                          <span>Join Daily Zoom Prayer</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRegistrationSuccess(false);
                            setShowFormOverride(true);
                          }}
                          className="px-5 py-3.5 bg-white hover:bg-gray-50 text-[#1A1F3C] border border-gray-200 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-2 transition-all cursor-pointer"
                        >
                          <Edit3 size={15} />
                          <span>Update / Add Another</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleRegisterSubmit} className="space-y-6">
                      {formError && (
                        <div className="p-4 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">
                          {formError}
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                          <label className="text-xs font-black uppercase tracking-widest text-gray-500">
                            Zoom Name <span className="text-red-500">*</span>
                          </label>
                          <div className="relative">
                            <Video className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                            <input
                              type="text"
                              required
                              placeholder="Name shown on Zoom"
                              value={zoomName}
                              onChange={(e) => setZoomName(e.target.value)}
                              className="w-full pl-12 pr-4 py-4 rounded-xl border-2 border-gray-100 outline-none focus:border-[#F26522] font-bold text-[#1A1F3C] bg-gray-50/50 focus:bg-white transition-all"
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-xs font-black uppercase tracking-widest text-gray-500">
                            WhatsApp Name <span className="text-red-500">*</span>
                          </label>
                          <div className="relative">
                            <MessageCircle className="absolute left-4 top-1/2 -translate-y-1/2 text-[#25D366]" size={18} />
                            <input
                              type="text"
                              required
                              placeholder="Name shown on WhatsApp"
                              value={whatsappName}
                              onChange={(e) => setWhatsappName(e.target.value)}
                              className="w-full pl-12 pr-4 py-4 rounded-xl border-2 border-gray-100 outline-none focus:border-[#F26522] font-bold text-[#1A1F3C] bg-gray-50/50 focus:bg-white transition-all"
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-xs font-black uppercase tracking-widest text-gray-500">
                            WhatsApp Phone Number <span className="text-red-500">*</span>
                          </label>
                          <div className="relative">
                            <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                            <input
                              type="tel"
                              required
                              placeholder="+234 801 234 5678"
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              className="w-full pl-12 pr-4 py-4 rounded-xl border-2 border-gray-100 outline-none focus:border-[#F26522] font-bold text-[#1A1F3C] bg-gray-50/50 focus:bg-white transition-all font-mono"
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-xs font-black uppercase tracking-widest text-gray-500">
                            Prayer Group / Community <span className="text-red-500">*</span>
                          </label>
                          <select
                            required
                            value={preferredGroup}
                            onChange={(e) => setPreferredGroup(e.target.value)}
                            className={cn(
                              "w-full px-4 py-4 rounded-xl border-2 border-gray-100 outline-none focus:border-[#F26522] font-bold bg-gray-50/50 focus:bg-white transition-all cursor-pointer",
                              preferredGroup ? "text-[#1A1F3C]" : "text-gray-400"
                            )}
                          >
                            <option value="">-- Select your Prayer Group --</option>
                            {groupOptions.map(opt => (
                              <option key={opt} value={opt} className="text-[#1A1F3C]">{opt}</option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-2 md:col-span-2">
                          <label className="text-xs font-black uppercase tracking-widest text-gray-500">
                            Timezone <span className="text-red-500">*</span>
                          </label>
                          <select
                            required
                            value={timezone}
                            onChange={(e) => setTimezone(e.target.value)}
                            className="w-full px-4 py-4 rounded-xl border-2 border-gray-100 outline-none focus:border-[#F26522] font-bold text-[#1A1F3C] bg-gray-50/50 focus:bg-white transition-all cursor-pointer"
                          >
                            <option value="WAT (Nigeria)">WAT (Nigeria)</option>
                            <option value="EST (USA/Canada)">EST (USA/Canada)</option>
                            <option value="GMT (UK)">GMT (UK)</option>
                            <option value="CAT/EAT (East/Central Africa)">CAT/EAT (East/Central Africa)</option>
                          </select>
                        </div>
                      </div>

                      <label className="flex items-center space-x-3 p-3.5 bg-[#25D366]/10 border border-[#25D366]/30 rounded-xl cursor-pointer">
                        <input
                          type="checkbox"
                          required
                          checked={isWhatsappConfirmed}
                          onChange={(e) => setIsWhatsappConfirmed(e.target.checked)}
                          className="w-4 h-4 rounded border-gray-300 text-[#25D366] focus:ring-[#25D366] shrink-0"
                        />
                        <span className="text-xs font-bold text-[#1A1F3C]">
                          I confirm this phone number is active on WhatsApp. <span className="text-red-500">*</span>
                        </span>
                      </label>

                      <div className="flex flex-col sm:flex-row gap-3 pt-2">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="flex-1 py-4 bg-[#F26522] hover:bg-[#d9561a] text-white rounded-2xl font-black uppercase tracking-widest text-xs sm:text-sm shadow-xl shadow-[#F26522]/25 transition-all flex items-center justify-center space-x-2 disabled:opacity-50 cursor-pointer"
                        >
                          <UserPlus size={18} />
                          <span>{isSubmitting ? 'Submitting Registration...' : 'Complete Registration'}</span>
                        </button>
                        {showFormOverride && activeRegDisplay && (
                          <button
                            type="button"
                            onClick={() => setShowFormOverride(false)}
                            className="px-6 py-4 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-2xl font-black uppercase tracking-widest text-xs transition-all cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                      </div>

                      <div className="bg-amber-50/80 border border-amber-200/80 rounded-2xl p-5 text-center space-y-3 mt-6">
                        <p className="text-xs font-bold text-amber-900">Just visiting for today's prayer?</p>
                        <button
                          type="button"
                          onClick={(e) => launchZoom(e)}
                          className="w-full py-3 bg-[#1A1F3C] text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-2 hover:bg-[#252c54] transition-all shadow cursor-pointer"
                        >
                          <Video size={16} />
                          <span>Join Daily Zoom As Guest Visitor</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <form onSubmit={handleSubmitTestimony} className="space-y-6">
                  {testimonyError && (
                    <div className="p-4 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">
                      {testimonyError}
                    </div>
                  )}
                  {testimonySuccess && (
                    <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl flex items-center space-x-2">
                      <CheckCircle2 size={16} />
                      <span>{testimonySuccess}</span>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-xs font-black uppercase tracking-widest text-gray-400">Your Name</label>
                      <div className="relative">
                        <User className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                        <input
                          type="text"
                          placeholder={localMemberProfile?.zoomName || profile?.displayName || "Your Name"}
                          value={testimonyName}
                          onChange={(e) => setTestimonyName(e.target.value)}
                          className="w-full pl-11 pr-4 py-4 rounded-xl border-2 border-gray-100 outline-none focus:border-[#F26522] font-medium"
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-black uppercase tracking-widest text-gray-400">Category</label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as any)}
                        className="w-full px-6 py-4 rounded-xl border-2 border-gray-100 outline-none focus:border-[#F26522] font-bold"
                      >
                        <option value="Healing">Healing</option>
                        <option value="Deliverance">Deliverance</option>
                        <option value="Provision">Provision</option>
                        <option value="Restoration">Restoration</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-black uppercase tracking-widest text-gray-400">Your Story</label>
                    <textarea
                      placeholder="Share what God has done for you..."
                      value={story}
                      onChange={(e) => setStory(e.target.value)}
                      className="w-full px-6 py-4 rounded-xl border-2 border-gray-100 outline-none focus:border-[#F26522] font-medium h-48"
                    ></textarea>
                  </div>
                  <div className="flex items-center space-x-3">
                    <input
                      type="checkbox"
                      id="anonymous"
                      checked={isAnonymous}
                      onChange={(e) => setIsAnonymous(e.target.checked)}
                      className="w-5 h-5 rounded border-gray-300 text-[#F26522] focus:ring-[#F26522]"
                    />
                    <label htmlFor="anonymous" className="text-sm font-bold text-gray-600">Share as Anonymous</label>
                  </div>
                  <button
                    type="submit"
                    disabled={submittingTestimony}
                    className="w-full py-5 bg-[#F26522] text-white rounded-2xl font-black uppercase tracking-[0.2em] shadow-xl shadow-[#F26522]/20 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {submittingTestimony ? 'Submitting...' : 'Submit Testimony for Review'}
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Second: Prayer Cells & Share */}
          <div className="lg:w-1/3 space-y-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-[#1A1F3C] uppercase tracking-tight">Prayer Cells</h2>
                {isFromWhatsapp && (
                  <span className="px-2.5 py-1 bg-[#25D366]/10 text-[#25D366] rounded-full text-[10px] font-black uppercase border border-[#25D366]/20">
                    WhatsApp Invite
                  </span>
                )}
              </div>

              {/* Regional Communities list */}
              <div className="space-y-2.5">
                {whatsappGroups.map((group, idx) => {
                  const isAssigned = Boolean(
                    activeRegDisplay?.group === group.name || preferredGroup === group.name
                  );
                  return (
                    <div
                      key={idx}
                      className={cn(
                        "w-full text-left flex items-center justify-between p-3.5 bg-white rounded-2xl border transition-all",
                        isAssigned ? "border-emerald-400 ring-2 ring-emerald-100 bg-emerald-50/40 shadow-sm" : "border-gray-100 shadow-sm"
                      )}
                    >
                      <div className="flex items-center space-x-3">
                        <div className={cn(
                          "p-2 rounded-xl",
                          isAssigned ? "bg-emerald-500 text-white shadow-sm" : "bg-[#25D366]/10 text-[#25D366]"
                        )}>
                          <MessageCircle size={16} />
                        </div>
                        <div>
                          <span className="font-black text-[#1A1F3C] text-sm block">{group.name}</span>
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Prayer Cell</span>
                        </div>
                      </div>
                      <div>
                        {isAssigned ? (
                          <span className="text-[10px] font-black uppercase tracking-widest text-emerald-800 bg-emerald-100/90 px-2.5 py-1 rounded-xl inline-flex items-center space-x-1 border border-emerald-200">
                            <CheckCircle2 size={11} className="text-emerald-700" />
                            <span>Selected</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-black uppercase tracking-widest text-gray-500 bg-gray-100 px-2.5 py-1 rounded-xl inline-flex items-center space-x-1 border border-gray-200/60">
                            <Lock size={10} className="text-gray-400" />
                            <span>Admin Added</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Share Registration Link Tool */}
              <div className="p-5 bg-gradient-to-br from-[#1A1F3C] to-[#252b4d] text-white rounded-2xl space-y-3 border border-white/10 shadow-lg">
                <div className="flex items-center space-x-2 text-[#F26522]">
                  <Share2 size={18} />
                  <h3 className="text-xs font-black uppercase tracking-wider">Share Registration Form</h3>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <a
                    href={generateWhatsAppShareUrl(undefined, groupParam || undefined)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-2 transition-all shadow-md"
                  >
                    <MessageCircle size={15} />
                    <span>Share on WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyReferralLink}
                    className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-2 border border-white/20 transition-all cursor-pointer"
                  >
                    {copiedLink ? <Check size={15} className="text-emerald-400" /> : <Copy size={15} />}
                    <span>{copiedLink ? 'Link Copied!' : 'Copy Link'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
