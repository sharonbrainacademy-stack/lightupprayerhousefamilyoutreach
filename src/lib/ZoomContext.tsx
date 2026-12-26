/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect } from 'react';
import { doc, onSnapshot, setDoc, updateDoc, serverTimestamp, getDoc } from 'firebase/firestore';
import { db } from './firebase';
import { useAuth } from './auth';
import { markAttendanceForToday, getTodayDateString } from './attendance';
import { logActivity } from './activityLog';
import { JoinPrayerModal } from '../components/JoinPrayerModal';

export const ZOOM_MEETING_URL = "https://us06web.zoom.us/j/88218305077?pwd=S8eJdfwpKQfZNhBkJPfOkJBoaIoHmg.1";
export const ZOOM_EMBED_URL = "https://zoom.us/wc/88218305077/join?pwd=S8eJdfwpKQfZNhBkJPfOkJBoaIoHmg.1";
export const ZOOM_MEETING_ID = "882 1830 5077";
export const ZOOM_PASSCODE = "308137";

export function getOrCreateGuestId(): string {
  let guestId = localStorage.getItem('guest_device_id');
  if (!guestId) {
    guestId = 'Guest-' + Math.random().toString(36).substring(2, 8).toUpperCase();
    localStorage.setItem('guest_device_id', guestId);
  }
  return guestId;
}

export function getDeviceInfo(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  
  if (/android/i.test(ua)) {
    const match = ua.match(/Android\s+([^\s;]+);\s+([^;)]+)/);
    if (match && match[2]) return `Android (${match[2].trim()})`;
    return 'Android Mobile';
  }
  if (/iPhone/i.test(ua)) {
    return 'iPhone';
  }
  if (/iPad/i.test(ua)) {
    return 'iPad';
  }
  if (/Macintosh/i.test(ua)) return 'Mac OS';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Linux/i.test(ua)) return 'Linux PC';
  
  return 'Web Browser';
}

/**
 * Returns a permanent, deterministic document key for each unique visitor.
 * Deduplicates by phone if present, then by name, then by unique device ID.
 */
export function getGuestDocKey(phone?: string, name?: string): string {
  const cleanPhone = (phone || '').replace(/\D/g, '');
  if (cleanPhone.length >= 7) {
    return `phone_${cleanPhone}`;
  }
  const cleanName = (name || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
  if (cleanName && cleanName !== 'anonymous_guest' && cleanName !== 'guest' && cleanName.length > 2) {
    return `name_${cleanName}`;
  }
  return `id_${getOrCreateGuestId()}`;
}

interface ZoomContextType {
  showEmbeddedZoom: boolean;
  setShowEmbeddedZoom: (val: boolean) => void;
  toastMessage: string | null;
  setToastMessage: (msg: string | null) => void;
  isGlobalMeetingLive: boolean;
  activeParticipantsCount: number;
  guestName: string;
  setGuestName: (name: string) => void;
  guestPhone: string;
  setGuestPhone: (phone: string) => void;
  showNamePrompt: boolean;
  setShowNamePrompt: (val: boolean) => void;
  showJoinModal: boolean;
  setShowJoinModal: (val: boolean) => void;
  joinModalTab: 'member' | 'visitor';
  setJoinModalTab: (tab: 'member' | 'visitor') => void;
  openJoinPrayerModal: (preferredTab?: 'member' | 'visitor') => void;
  localMemberProfile: any;
  saveMemberRegistration: (data: {
    zoomName: string;
    whatsappName: string;
    displayName?: string;
    phone?: string;
    whatsappCommunity?: string;
    whatsappGroupName?: string;
    timezone?: string;
    whatsappConfirmed?: boolean;
  }) => Promise<{ success: boolean; error?: string; memberId?: string }>;
  launchZoom: (e?: React.MouseEvent | React.SyntheticEvent, embedded?: boolean, overrideName?: string, overridePhone?: string) => void;
  stopZoomSession: () => void;
  endGlobalLiveMeeting: () => Promise<void>;
  startGlobalLiveMeeting: () => Promise<void>;
}

const ZoomContext = createContext<ZoomContextType | undefined>(undefined);

export function ZoomProvider({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth();
  const [showEmbeddedZoom, setShowEmbeddedZoom] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [guestName, setGuestNameState] = useState('');
  const [guestPhone, setGuestPhoneState] = useState('');
  const [showNamePrompt, setShowNamePrompt] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinModalTab, setJoinModalTab] = useState<'member' | 'visitor'>('visitor');

  const [localMemberProfile, setLocalMemberProfile] = useState<any>(() => {
    try {
      const saved = localStorage.getItem('lightup_member_reg');
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });

  const openJoinPrayerModal = (preferredTab: 'member' | 'visitor' = 'visitor') => {
    setJoinModalTab(preferredTab);
    setShowJoinModal(true);
  };

  const saveMemberRegistration = async (data: {
    zoomName: string;
    whatsappName: string;
    displayName?: string;
    phone?: string;
    whatsappCommunity?: string;
    whatsappGroupName?: string;
    timezone?: string;
    whatsappConfirmed?: boolean;
  }): Promise<{ success: boolean; error?: string; memberId?: string }> => {
    const cleanZoomName = (data.zoomName || data.displayName || '').trim();
    const cleanWhatsappName = (data.whatsappName || '').trim();
    const cleanPhone = (data.phone || '').trim();
    const phoneDigitsOnly = cleanPhone.replace(/\D/g, '');
    const cleanCommunity = (data.whatsappCommunity || data.whatsappGroupName || '').trim();
    const cleanTimezone = (data.timezone || 'WAT (Nigeria)').trim();

    if (!cleanZoomName) {
      return { success: false, error: 'Please enter your Zoom name.' };
    }
    if (!cleanWhatsappName) {
      return { success: false, error: 'Please enter your WhatsApp name.' };
    }
    if (!cleanPhone || phoneDigitsOnly.length < 10 || phoneDigitsOnly.length > 15) {
      return { success: false, error: 'Please enter a valid WhatsApp phone number (10–15 digits).' };
    }
    if (data.whatsappConfirmed === false) {
      return { success: false, error: 'Please confirm that your phone number is active on WhatsApp.' };
    }
    if (!cleanCommunity || cleanCommunity === 'Unassigned') {
      return { success: false, error: 'Please select your Prayer Group / Community.' };
    }

    const isGlobalCommunity = /global|international/i.test(cleanCommunity);
    const derivedCountry = isGlobalCommunity ? 'International' : 'Nigeria';
    const nowIso = new Date().toISOString();
    const memberObj = {
      displayName: cleanZoomName,
      zoomName: cleanZoomName,
      whatsappName: cleanWhatsappName,
      email: '',
      phone: cleanPhone,
      country: derivedCountry,
      timezone: cleanTimezone,
      whatsappCommunity: cleanCommunity,
      whatsappGroupName: cleanCommunity,
      whatsappGroup: cleanCommunity,
      whatsappConfirmed: Boolean(data.whatsappConfirmed ?? true),
      isRegistered: true,
      registeredAt: nowIso,
      joinedAt: nowIso,
      role: 'member' as const,
      trafficSource: localStorage.getItem('whatsapp_referral_active') === 'true' ? 'WhatsApp' : 'Direct',
    };

    try {
      let memberKey = '';
      if (user?.uid && profile?.role === 'member') {
        memberKey = user.uid;
        await setDoc(doc(db, 'users', memberKey), {
          ...memberObj,
          uid: memberKey,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      } else {
        const phoneDigits = cleanPhone.replace(/\D/g, '');
        if (phoneDigits.length >= 7) {
          memberKey = `member_p_${phoneDigits.slice(-10)}`;
        } else {
          const slug = cleanZoomName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
          memberKey = `member_n_${slug || Date.now()}`;
        }

        const existingRef = doc(db, 'users', memberKey);
        const existingSnap = await getDoc(existingRef);

        if (existingSnap.exists()) {
          await updateDoc(existingRef, {
            displayName: cleanZoomName,
            zoomName: cleanZoomName,
            whatsappName: cleanWhatsappName,
            phone: cleanPhone || existingSnap.data().phone || '',
            country: derivedCountry,
            timezone: cleanTimezone,
            whatsappCommunity: cleanCommunity,
            whatsappGroupName: cleanCommunity,
            whatsappGroup: cleanCommunity,
            isRegistered: true,
            updatedAt: serverTimestamp(),
          });
          void logActivity({
            category: 'member_signup',
            action: 'Member Updated Registration',
            actorName: cleanZoomName,
            community: cleanCommunity,
            details: `WA: ${cleanWhatsappName} • Phone: ${cleanPhone}`,
          });
        } else {
          await setDoc(existingRef, {
            ...memberObj,
            uid: memberKey,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            attendanceDaysList: [],
            attendanceCount: 0,
            todayMinutes: 0,
            totalMinutes: 0,
          }, { merge: true });
          void logActivity({
            category: 'member_signup',
            action: 'New Member Registered',
            actorName: cleanZoomName,
            community: cleanCommunity,
            details: `WA: ${cleanWhatsappName} • Phone: ${cleanPhone}`,
          });
        }
      }

      const savedLocal = { ...memberObj, uid: memberKey };
      localStorage.setItem('lightup_member_reg', JSON.stringify(savedLocal));
      localStorage.setItem('zoom_guest_name', cleanZoomName);
      if (cleanPhone) localStorage.setItem('zoom_guest_phone', cleanPhone);
      setLocalMemberProfile(savedLocal);
      setGuestName(cleanZoomName);
      if (cleanPhone) setGuestPhone(cleanPhone);

      return { success: true, memberId: memberKey };
    } catch (err: any) {
      console.error('saveMemberRegistration error:', err);
      return {
        success: false,
        error: err?.message || 'Could not save your registration right now. Please check your internet connection and try again.'
      };
    }
  };

  // Persistence for guest details
  const setGuestName = (name: string) => {
    setGuestNameState(name);
    localStorage.setItem('zoom_guest_name', name);
  };

  const setGuestPhone = (phone: string) => {
    setGuestPhoneState(phone);
    localStorage.setItem('zoom_guest_phone', phone);
  };

  useEffect(() => {
    const savedName = localStorage.getItem('zoom_guest_name');
    const savedPhone = localStorage.getItem('zoom_guest_phone');
    if (savedName) setGuestNameState(savedName);
    if (savedPhone) setGuestPhoneState(savedPhone);
  }, []);

  // Global live meeting status from Firestore
  const [isGlobalMeetingLive, setIsGlobalMeetingLive] = useState(false);
  const [activeParticipantsCount, setActiveParticipantsCount] = useState(0);

  // 1. Listen to real-time global live meeting status from Firestore with 2-minute auto-expiration
  useEffect(() => {
    const liveDocRef = doc(db, 'live_meetings', 'zoom');
    const unsubscribe = onSnapshot(
      liveDocRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          const isLive = Boolean(data.isMeetingLive);
          const count = Math.max(0, data.activeParticipantsCount || 0);

          let isStale = false;
          if (data.lastActiveAt?.seconds) {
            const lastActiveMs = data.lastActiveAt.seconds * 1000;
            const twoMinutesMs = 2 * 60 * 1000;
            if (Date.now() - lastActiveMs > twoMinutesMs) {
              isStale = true;
            }
          }

          if (isStale || count <= 0 || !isLive) {
            setIsGlobalMeetingLive(false);
            setActiveParticipantsCount(0);

            if (isLive && isStale) {
              setDoc(
                liveDocRef,
                { isMeetingLive: false, activeParticipantsCount: 0, endedReason: 'stale_timeout_2m' },
                { merge: true }
              ).catch(() => {});
            }
          } else {
            setIsGlobalMeetingLive(true);
            setActiveParticipantsCount(count);
          }
        } else {
          setIsGlobalMeetingLive(false);
          setActiveParticipantsCount(0);
        }
      },
      (err) => {
        console.warn('Live meeting listener error:', err);
      }
    );

    return () => unsubscribe();
  }, []);

  const endGlobalLiveMeeting = async () => {
    try {
      const liveDocRef = doc(db, 'live_meetings', 'zoom');
      await setDoc(
        liveDocRef,
        {
          isMeetingLive: false,
          activeParticipantsCount: 0,
          endedByAdminAt: serverTimestamp(),
        },
        { merge: true }
      );
      setIsGlobalMeetingLive(false);
      setActiveParticipantsCount(0);
      setToastMessage('✓ Live Zoom broadcast stopped for all visitors.');
      setTimeout(() => setToastMessage(null), 4000);
    } catch (err) {
      console.error('Error stopping live broadcast:', err);
    }
  };

  const startGlobalLiveMeeting = async () => {
    try {
      const liveDocRef = doc(db, 'live_meetings', 'zoom');
      await setDoc(
        liveDocRef,
        {
          isMeetingLive: true,
          activeParticipantsCount: 1,
          lastActiveAt: serverTimestamp(),
        },
        { merge: true }
      );
      setIsGlobalMeetingLive(true);
      setActiveParticipantsCount(1);
      setToastMessage('✓ Live Zoom broadcast started across website.');
      setTimeout(() => setToastMessage(null), 4000);
    } catch (err) {
      console.error('Error starting live broadcast:', err);
    }
  };

  // Launch Zoom handler (no automatic duration calculation)
  const launchZoom = (
    e?: React.MouseEvent | React.SyntheticEvent,
    embedded: boolean = false,
    overrideName?: string,
    overridePhone?: string
  ) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    const effectiveName = (overrideName || guestName || localStorage.getItem('zoom_guest_name') || '').trim();
    const effectivePhone = (overridePhone || guestPhone || localStorage.getItem('zoom_guest_phone') || '').trim();

    if (overrideName) setGuestName(overrideName);
    if (overridePhone) setGuestPhone(overridePhone);

    // If not logged in and not registered member and no name prompt answered, show the Join Prayer Modal (Member vs Visitor)
    const isRegisteredMember = Boolean(
      user || profile?.displayName || localMemberProfile?.isRegistered
    );

    if (!isRegisteredMember && !effectiveName && !overrideName) {
      setJoinModalTab('visitor');
      setShowJoinModal(true);
      return;
    }

    if (embedded) {
      setShowEmbeddedZoom(true);
    } else {
      setShowEmbeddedZoom(false);
      window.open(ZOOM_MEETING_URL, '_blank', 'noopener=false');
    }

    setShowNamePrompt(false);

    if (user?.uid) {
      markAttendanceForToday(user.uid)
        .then(() => {
          setToastMessage(`✓ Welcome ${profile?.displayName || 'Member'}! Directed into the Zoom prayer meeting.`);
          setTimeout(() => setToastMessage(null), 5000);
        })
        .catch(() => {
          setToastMessage('✓ Directed into the Zoom prayer meeting!');
          setTimeout(() => setToastMessage(null), 5000);
        });
    } else {
      const todayStr = getTodayDateString();
      const guestKey = getGuestDocKey(effectivePhone, effectiveName);
      setDoc(
        doc(db, 'guest_attendance', guestKey),
        {
          guestId: guestKey,
          guestName: effectiveName || 'Anonymous Guest',
          guestPhone: effectivePhone,
          lastDateStr: todayStr,
          dateStr: todayStr,
          lastActiveAt: serverTimestamp(),
          deviceInfo: getDeviceInfo(),
          meetingType: 'Zoom Prayer Meeting',
        },
        { merge: true }
      ).catch(() => {});

      setToastMessage(`✓ Welcome ${effectiveName || 'Guest'}! Directed into the Zoom prayer meeting.`);
      setTimeout(() => setToastMessage(null), 5000);
    }
  };

  // Close embedded Zoom player
  const stopZoomSession = () => {
    setShowEmbeddedZoom(false);
  };

  return (
    <ZoomContext.Provider
      value={{
        showEmbeddedZoom,
        setShowEmbeddedZoom,
        toastMessage,
        setToastMessage,
        isGlobalMeetingLive,
        activeParticipantsCount,
        guestName,
        setGuestName,
        guestPhone,
        setGuestPhone,
        showNamePrompt,
        setShowNamePrompt,
        showJoinModal,
        setShowJoinModal,
        joinModalTab,
        setJoinModalTab,
        openJoinPrayerModal,
        localMemberProfile,
        saveMemberRegistration,
        launchZoom,
        stopZoomSession,
        endGlobalLiveMeeting,
        startGlobalLiveMeeting,
      }}
    >
      {children}
      <JoinPrayerModal
        isOpen={showJoinModal}
        onClose={() => setShowJoinModal(false)}
        defaultTab={joinModalTab}
      />
    </ZoomContext.Provider>
  );
}

export function useZoomSession() {
  const context = useContext(ZoomContext);
  if (!context) {
    throw new Error('useZoomSession must be used within a ZoomProvider');
  }
  return context;
}
