/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  X, UserCheck, Users, Flame, Video, CheckCircle2,
  ArrowRight, ShieldCheck, Globe, Phone, User,
  Sparkles, Heart, Check, ChevronRight, MessageCircle
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useZoomSession } from '../lib/ZoomContext';
import { WHATSAPP_COMMUNITY_OPTIONS } from '../lib/whatsapp';

interface JoinPrayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: 'member' | 'visitor';
}

export function JoinPrayerModal({ isOpen, onClose, defaultTab = 'visitor' }: JoinPrayerModalProps) {
  const { user, profile } = useAuth();
  const {
    launchZoom,
    guestName,
    guestPhone,
    setGuestName,
    setGuestPhone,
    saveMemberRegistration,
    localMemberProfile,
  } = useZoomSession();

  const [activeTab, setActiveTab] = useState<'member' | 'visitor'>(defaultTab);

  // Visitor Form State
  const [visitorName, setVisitorName] = useState(guestName || localStorage.getItem('zoom_guest_name') || '');
  const [visitorPhone, setVisitorPhone] = useState(guestPhone || localStorage.getItem('zoom_guest_phone') || '');
  const [visitorCountry, setVisitorCountry] = useState(localStorage.getItem('zoom_guest_country') || '');

  // Member Registration Form State (Zoom Name, WhatsApp Name, WhatsApp Phone, Prayer Community)
  const [zoomName, setZoomName] = useState(
    localMemberProfile?.zoomName || localMemberProfile?.displayName || profile?.displayName || visitorName || ''
  );
  const [whatsappName, setWhatsappName] = useState(
    localMemberProfile?.whatsappName || profile?.whatsappName || ''
  );
  const [memberPhone, setMemberPhone] = useState(
    localMemberProfile?.phone || profile?.phone || visitorPhone || ''
  );
  const [memberCommunity, setMemberCommunity] = useState(() => {
    const saved =
      localMemberProfile?.whatsappCommunity ||
      localMemberProfile?.whatsappGroupName ||
      profile?.whatsappCommunity ||
      profile?.whatsappGroupName ||
      '';
    return saved && saved !== 'Unassigned' ? saved : '';
  });
  const [isRegisteringMember, setIsRegisteringMember] = useState(false);
  const [isWhatsappConfirmed, setIsWhatsappConfirmed] = useState(false);
  const [regSuccessMessage, setRegSuccessMessage] = useState('');
  const [regErrorMessage, setRegErrorMessage] = useState('');

  // Sync state when modal opens
  useEffect(() => {
    if (isOpen) {
      const storedGuestName = guestName || localStorage.getItem('zoom_guest_name') || '';
      const storedGuestPhone = guestPhone || localStorage.getItem('zoom_guest_phone') || '';
      const storedCountry = localStorage.getItem('zoom_guest_country') || '';

      setVisitorName(storedGuestName);
      setVisitorPhone(storedGuestPhone);
      setVisitorCountry(storedCountry);

      const knownZoom = localMemberProfile?.zoomName || localMemberProfile?.displayName || profile?.zoomName || profile?.displayName || '';
      if (knownZoom) {
        setZoomName(knownZoom);
      } else if (storedGuestName && !zoomName) {
        setZoomName(storedGuestName);
      }

      if (localMemberProfile?.whatsappName || profile?.whatsappName) {
        setWhatsappName(localMemberProfile?.whatsappName || profile?.whatsappName || '');
      }

      if (localMemberProfile?.phone || profile?.phone) {
        setMemberPhone(localMemberProfile?.phone || profile?.phone || '');
      } else if (storedGuestPhone && !memberPhone) {
        setMemberPhone(storedGuestPhone);
      }

      const savedGroup =
        localMemberProfile?.whatsappCommunity ||
        localMemberProfile?.whatsappGroupName ||
        profile?.whatsappCommunity ||
        profile?.whatsappGroupName ||
        '';
      if (savedGroup && savedGroup !== 'Unassigned') {
        setMemberCommunity(savedGroup);
      }

      if (defaultTab) {
        setActiveTab(defaultTab);
      }
      setRegErrorMessage('');
      setRegSuccessMessage('');
      setIsWhatsappConfirmed(false);
    }
  }, [isOpen, defaultTab, profile, localMemberProfile, user, guestName, guestPhone]);

  if (!isOpen) return null;

  const isAlreadyRegisteredMember = Boolean(
    localMemberProfile?.isRegistered || (user && profile?.role === 'member' && profile?.whatsappName)
  );

  const effectiveDisplayName =
    localMemberProfile?.zoomName ||
    localMemberProfile?.displayName ||
    profile?.zoomName ||
    profile?.displayName ||
    user?.displayName;

  // Handle Visitor launch
  const handleContinueAsVisitor = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = visitorName.trim() || 'Visitor';
    const cleanPhone = visitorPhone.trim();

    setGuestName(cleanName);
    setGuestPhone(cleanPhone);
    if (visitorCountry) {
      localStorage.setItem('zoom_guest_country', visitorCountry.trim());
    }

    onClose();
    launchZoom(undefined, false, cleanName, cleanPhone);
  };

  // Handle Member Registration submission (no Google, no email, no country)
  const handleMemberRegistrationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanZoom = zoomName.trim();
    const cleanWhatsApp = whatsappName.trim();
    const cleanPhone = memberPhone.trim();
    const phoneDigitsOnly = cleanPhone.replace(/\D/g, '');
    const cleanCommunity = memberCommunity.trim();

    if (!cleanZoom) {
      setRegErrorMessage('Please enter your Zoom name.');
      return;
    }
    if (!cleanWhatsApp) {
      setRegErrorMessage('Please enter your WhatsApp name.');
      return;
    }
    if (!cleanPhone || phoneDigitsOnly.length < 10 || phoneDigitsOnly.length > 15) {
      setRegErrorMessage('Please enter a valid WhatsApp phone number (10–15 digits).');
      return;
    }
    if (!isWhatsappConfirmed) {
      setRegErrorMessage('Please confirm that this phone number is active on WhatsApp.');
      return;
    }
    if (!cleanCommunity || cleanCommunity === 'Unassigned') {
      setRegErrorMessage('Please select your Prayer Group / Community.');
      return;
    }

    setIsRegisteringMember(true);
    setRegErrorMessage('');
    setRegSuccessMessage('');

    try {
      const result = await saveMemberRegistration({
        zoomName: cleanZoom,
        whatsappName: cleanWhatsApp,
        displayName: cleanZoom,
        phone: cleanPhone,
        whatsappCommunity: cleanCommunity,
        whatsappGroupName: cleanCommunity,
        whatsappConfirmed: isWhatsappConfirmed,
      });

      if (result.success) {
        setRegSuccessMessage('Membership registration successful! Welcome to Light Up Prayer House family.');
        setTimeout(() => {
          onClose();
          launchZoom(undefined, false, cleanZoom, cleanPhone);
        }, 1000);
      } else {
        setRegErrorMessage(result.error || 'Failed to complete registration. Please try again.');
      }
    } catch (err: any) {
      console.error('Registration error:', err);
      setRegErrorMessage(err?.message || 'Could not complete registration. Please check your connection.');
    } finally {
      setIsRegisteringMember(false);
    }
  };

  // Switch to Member Registration from Visitor view
  const handleSwitchToMemberReg = () => {
    if (visitorName && !zoomName) setZoomName(visitorName);
    if (visitorPhone && !memberPhone) setMemberPhone(visitorPhone);
    setActiveTab('member');
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 bg-[#1A1F3C]/80 backdrop-blur-md transition-opacity"
      />

      {/* Modal Container */}
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 15 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: 15 }}
        className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl overflow-hidden my-auto border border-gray-100 z-10"
      >
        {/* Modal Header */}
        <div className="bg-[#1A1F3C] text-white p-6 sm:p-7 relative overflow-hidden">
          <div className="absolute top-0 right-0 p-6 opacity-10 pointer-events-none">
            <Flame size={120} />
          </div>

          <div className="flex items-start justify-between relative z-10">
            <div className="space-y-1">
              <div className="inline-flex items-center space-x-1.5 px-3 py-0.5 rounded-full bg-[#F26522]/20 border border-[#F26522]/40 text-[#F26522] text-[10px] font-black uppercase tracking-widest">
                <Flame size={12} className="fill-current" />
                <span>Daily Prayer Altar</span>
              </div>
              <h2 className="text-2xl font-black tracking-tight">Join Daily Prayer Meeting</h2>
              <p className="text-xs text-gray-300">
                Live intercession every weekday at 5:00 AM WAT
              </p>
            </div>

            <button
              onClick={onClose}
              className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors text-gray-300 hover:text-white cursor-pointer"
              aria-label="Close modal"
            >
              <X size={20} />
            </button>
          </div>

          {/* Tab Switcher: Member vs Visitor */}
          <div className="grid grid-cols-2 gap-2 mt-5 p-1.5 bg-white/10 rounded-2xl">
            <button
              type="button"
              onClick={() => setActiveTab('member')}
              className={`py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 transition-all cursor-pointer ${
                activeTab === 'member'
                  ? 'bg-[#F26522] text-white shadow-lg shadow-[#F26522]/30'
                  : 'text-gray-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <UserCheck size={16} />
              <span>I am a Member</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('visitor')}
              className={`py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 transition-all cursor-pointer ${
                activeTab === 'visitor'
                  ? 'bg-[#F26522] text-white shadow-lg shadow-[#F26522]/30'
                  : 'text-gray-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Users size={16} />
              <span>I am a Visitor</span>
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 sm:p-8 space-y-6">
          {/* TAB 1: MEMBER FLOW */}
          {activeTab === 'member' && (
            <div className="space-y-6">
              {isAlreadyRegisteredMember ? (
                /* Already Registered Member View */
                <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-2xl p-6 text-center space-y-4">
                  <div className="w-14 h-14 bg-emerald-500 text-white rounded-full flex items-center justify-center mx-auto shadow-md">
                    <CheckCircle2 size={30} />
                  </div>
                  <div className="space-y-1">
                    <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase tracking-wider rounded-full">
                      Registered Member
                    </span>
                    <h3 className="text-xl font-black text-emerald-950">
                      Welcome, {effectiveDisplayName || 'Valued Member'}!
                    </h3>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        launchZoom(undefined, false, effectiveDisplayName, localMemberProfile?.phone || profile?.phone);
                      }}
                      className="w-full py-4 bg-[#F26522] hover:bg-[#d9561a] text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl shadow-[#F26522]/30 flex items-center justify-center space-x-2 transition-all cursor-pointer hover:scale-[1.01]"
                    >
                      <Video size={16} />
                      <span>Enter Prayer Meeting Now</span>
                      <ArrowRight size={16} />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-2 text-[11px] text-gray-600">
                    {(localMemberProfile?.whatsappName || profile?.whatsappName) && (
                      <span>WhatsApp: <strong className="text-gray-800">{localMemberProfile?.whatsappName || profile?.whatsappName}</strong></span>
                    )}
                    <span>Group: <strong className="text-gray-800">{localMemberProfile?.whatsappCommunity || profile?.whatsappCommunity || 'Global / International'}</strong></span>
                  </div>
                </div>
              ) : (
                /* One-Time Member Registration Form (No Google, No Email, No Country) */
                <div className="space-y-5">
                  <div className="flex items-center space-x-2 text-[#F26522]">
                    <ShieldCheck size={18} />
                    <h3 className="text-sm font-black uppercase tracking-wider text-[#1A1F3C]">
                      Member Registration
                    </h3>
                  </div>

                  {regErrorMessage && (
                    <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">
                      {regErrorMessage}
                    </div>
                  )}

                  {regSuccessMessage && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl flex items-center space-x-2">
                      <CheckCircle2 size={16} />
                      <span>{regSuccessMessage}</span>
                    </div>
                  )}

                  <form onSubmit={handleMemberRegistrationSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                          Zoom Name <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <Video className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                          <input
                            type="text"
                            required
                            value={zoomName}
                            onChange={(e) => setZoomName(e.target.value)}
                            placeholder="Exact name on Zoom"
                            className="w-full pl-10 pr-3 py-3 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-[#1A1F3C] outline-none focus:border-[#F26522] focus:bg-white transition-all"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                          WhatsApp Name <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <MessageCircle className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#25D366]" size={16} />
                          <input
                            type="text"
                            required
                            value={whatsappName}
                            onChange={(e) => setWhatsappName(e.target.value)}
                            placeholder="Exact name on WhatsApp"
                            className="w-full pl-10 pr-3 py-3 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-[#1A1F3C] outline-none focus:border-[#F26522] focus:bg-white transition-all"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                          WhatsApp Phone Number <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                          <input
                            type="tel"
                            required
                            value={memberPhone}
                            onChange={(e) => setMemberPhone(e.target.value)}
                            placeholder="+234 800 000 0000"
                            className="w-full pl-10 pr-3 py-3 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-[#1A1F3C] outline-none focus:border-[#F26522] focus:bg-white transition-all"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                          WhatsApp Prayer Community <span className="text-red-500">*</span>
                        </label>
                        <select
                          required
                          value={memberCommunity}
                          onChange={(e) => setMemberCommunity(e.target.value)}
                          className={`w-full px-3 py-3 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold outline-none focus:border-[#F26522] focus:bg-white transition-all cursor-pointer ${memberCommunity ? 'text-[#1A1F3C]' : 'text-gray-400'}`}
                        >
                          <option value="">-- Select your Prayer Group --</option>
                          {WHATSAPP_COMMUNITY_OPTIONS.map(opt => (
                            <option key={opt} value={opt} className="text-[#1A1F3C]">{opt}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <label className="flex items-center space-x-2.5 p-3 bg-[#25D366]/10 border border-[#25D366]/30 rounded-xl cursor-pointer">
                      <input
                        type="checkbox"
                        required
                        checked={isWhatsappConfirmed}
                        onChange={(e) => setIsWhatsappConfirmed(e.target.checked)}
                        className="w-4 h-4 rounded border-gray-300 text-[#25D366] focus:ring-[#25D366] shrink-0"
                      />
                      <span className="text-[11px] font-bold text-[#1A1F3C]">
                        I confirm this phone number is active on WhatsApp. <span className="text-red-500">*</span>
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={isRegisteringMember}
                      className="w-full py-4 bg-[#F26522] hover:bg-[#d9561a] text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl shadow-[#F26522]/30 flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
                    >
                      {isRegisteringMember ? (
                        <span>Completing Registration...</span>
                      ) : (
                        <>
                          <Check size={16} />
                          <span>Complete Registration & Join Prayer</span>
                        </>
                      )}
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: VISITOR FLOW */}
          {activeTab === 'visitor' && (
            <div className="space-y-6">
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-5 space-y-2">
                <div className="flex items-center space-x-2 text-amber-700">
                  <Sparkles size={18} />
                  <h3 className="text-sm font-black uppercase tracking-wider">
                    Welcome to Light Up Prayer House!
                  </h3>
                </div>
                <p className="text-xs text-amber-900 leading-relaxed font-medium">
                  We are delighted to have you fellowship with us today. As a visitor, you are warmly invited to lift up your voice with believers around the globe.
                </p>
              </div>

              {/* Register Button Card */}
              <div className="bg-gradient-to-br from-[#1A1F3C] to-[#2a3261] text-white p-4 rounded-2xl shadow-md flex items-center justify-between gap-3 border border-white/10">
                <div className="flex items-center space-x-2.5">
                  <Heart size={18} className="fill-current text-[#F26522] shrink-0" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-white">
                    New Member?
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchToMemberReg}
                  className="py-2 px-4 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-black uppercase tracking-wider flex items-center space-x-1.5 transition-all cursor-pointer shrink-0"
                >
                  <span>Register</span>
                  <ChevronRight size={14} className="text-amber-400" />
                </button>
              </div>

              {/* Visitor Quick Form */}
              <form onSubmit={handleContinueAsVisitor} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                    Your Name / Greeting Title
                  </label>
                  <div className="relative">
                    <User className="absolute left-4 top-1/2 -translate-y-1/2 text-[#F26522]" size={16} />
                    <input
                      type="text"
                      value={visitorName}
                      onChange={(e) => setVisitorName(e.target.value)}
                      placeholder="e.g. John / Sis Ruth (or Guest)"
                      className="w-full pl-11 pr-4 py-3.5 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-[#1A1F3C] outline-none focus:border-[#F26522] focus:bg-white transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                        Phone / WhatsApp
                      </label>
                      <span className="text-[9px] text-gray-400 font-bold uppercase">Optional</span>
                    </div>
                    <div className="relative">
                      <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#F26522]" size={16} />
                      <input
                        type="tel"
                        value={visitorPhone}
                        onChange={(e) => setVisitorPhone(e.target.value)}
                        placeholder="+234 800 000 0000"
                        className="w-full pl-10 pr-3 py-3 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-[#1A1F3C] outline-none focus:border-[#F26522] focus:bg-white transition-all"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                        City / Country
                      </label>
                      <span className="text-[9px] text-gray-400 font-bold uppercase">Optional</span>
                    </div>
                    <div className="relative">
                      <Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#F26522]" size={16} />
                      <input
                        type="text"
                        value={visitorCountry}
                        onChange={(e) => setVisitorCountry(e.target.value)}
                        placeholder="e.g. London, Lagos, Dallas"
                        className="w-full pl-10 pr-3 py-3 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-[#1A1F3C] outline-none focus:border-[#F26522] focus:bg-white transition-all"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    className="w-full py-4 bg-[#F26522] hover:bg-[#d9561a] text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl shadow-[#F26522]/30 flex items-center justify-center space-x-2 transition-all cursor-pointer hover:scale-[1.01]"
                  >
                    <Video size={16} />
                    <span>Continue to Prayer Meeting as Visitor</span>
                    <ArrowRight size={16} />
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
