/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useMemo } from 'react';
import {
  X, Download, Upload, Database, FileJson, FileSpreadsheet,
  CheckCircle2, AlertTriangle, ShieldCheck, RefreshCw, Clock,
  Users, Info, Trash2
} from 'lucide-react';
import { doc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { SUPER_ADMIN_EMAILS } from '../../lib/auth';
import { handleFirestoreError, OperationType } from '../../lib/firestore-errors';
import { getMemberWhatsAppCommunity } from '../../lib/whatsapp';
import { UserProfile } from '../../types';
import { cn } from '../../lib/utils';

interface MembersBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: UserProfile[];
  isSuperAdmin: boolean;
  onSuccess?: (message: string) => void;
}

interface ParsedBackupRecord {
  uid: string;
  zoomName: string;
  whatsappName: string;
  displayName: string;
  phone: string;
  email: string;
  role: 'member' | 'admin_assistant' | 'super_admin';
  whatsappCommunity: string;
  whatsappGroupName: string;
  timezone: string;
  country: string;
  joinedAt: string;
  attendanceCount: number;
  attendanceDaysList: string[];
  dailyMinutes: Record<string, number>;
  totalMinutes: number;
  thisYearMinutes: number;
  thisWeekMinutes: number;
  todayMinutes: number;
  lastAttendedDate: string;
  trafficSource: string;
  status: 'new' | 'existing' | 'protected';
  matchedExistingUid?: string;
}

const BACKUP_META_KEY = 'lightup_last_member_backup_meta';

function getLastBackupMeta(): { at: string; count: number; format: string } | null {
  try {
    const raw = localStorage.getItem(BACKUP_META_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveLastBackupMeta(count: number, format: 'JSON' | 'CSV') {
  try {
    localStorage.setItem(
      BACKUP_META_KEY,
      JSON.stringify({ at: new Date().toISOString(), count, format })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function serializeTimestamp(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return new Date(val).toISOString();
  if (typeof val?.toDate === 'function') {
    try {
      return val.toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (typeof val?.seconds === 'number') {
    return new Date(val.seconds * 1000).toISOString();
  }
  return '';
}

function escapeCsvCell(val: any): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * RFC-4180 compliant CSV line parser handling quoted fields and escaped quotes
 */
function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        if (row.some(cell => cell.trim() !== '')) rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        if (row.some(cell => cell.trim() !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  row.push(field);
  if (row.some(cell => cell.trim() !== '')) {
    rows.push(row);
  }
  return rows;
}

function generateBackupFilename(ext: 'json' | 'csv'): string {
  const now = new Date();
  const datePart = now.toISOString().slice(0, 10);
  const timePart = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  return `LightUp_Members_Backup_${datePart}_${timePart}.${ext}`;
}

function buildDeterministicMemberUid(record: {
  uid?: string;
  phone?: string;
  zoomName?: string;
  displayName?: string;
}): string {
  const existingUid = (record.uid || '').trim();
  if (existingUid && !existingUid.includes('/') && existingUid.length <= 128) {
    return existingUid;
  }
  const phoneDigits = (record.phone || '').replace(/\D/g, '');
  if (phoneDigits.length >= 7) {
    return `member_p_${phoneDigits.slice(-10)}`;
  }
  const nameSlug = (record.zoomName || record.displayName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `member_n_${nameSlug || Date.now()}`;
}

function sanitizeDailyMinutes(input: any): Record<string, number> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(input)) {
    const num = Number(v);
    if (k && Number.isFinite(num) && num >= 0) {
      result[k] = Math.round(num);
    }
  }
  return result;
}

export const MembersBackupModal: React.FC<MembersBackupModalProps> = ({
  isOpen,
  onClose,
  members,
  isSuperAdmin,
  onSuccess,
}) => {
  const [activeTab, setActiveTab] = useState<'backup' | 'restore'>('backup');
  const [lastBackup, setLastBackup] = useState(getLastBackupMeta);
  const [backupNotice, setBackupNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Restore state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [parsedRecords, setParsedRecords] = useState<ParsedBackupRecord[]>([]);
  const [skippedInvalidCount, setSkippedInvalidCount] = useState(0);
  const [restoreMode, setRestoreMode] = useState<'missing_only' | 'merge_all'>('missing_only');
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState({ done: 0, total: 0 });
  const [confirmStep, setConfirmStep] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [restoreResult, setRestoreResult] = useState<string | null>(null);

  const memberStats = useMemo(() => {
    const groupCounts: Record<string, number> = {};
    let adminCount = 0;
    let regularCount = 0;

    for (const m of members) {
      const role = m.role || 'member';
      if (role === 'super_admin' || role === 'admin_assistant') adminCount++;
      else regularCount++;

      const grp = getMemberWhatsAppCommunity(m) || 'Unassigned';
      groupCounts[grp] = (groupCounts[grp] || 0) + 1;
    }

    const sortedGroups = Object.entries(groupCounts).sort((a, b) => b[1] - a[1]);
    return { total: members.length, adminCount, regularCount, sortedGroups };
  }, [members]);

  const restoreSummary = useMemo(() => {
    let newCount = 0;
    let existingCount = 0;
    let protectedCount = 0;
    for (const r of parsedRecords) {
      if (r.status === 'protected') protectedCount++;
      else if (r.status === 'new') newCount++;
      else existingCount++;
    }
    const actionableCount = restoreMode === 'missing_only' ? newCount : newCount + existingCount;
    return { newCount, existingCount, protectedCount, actionableCount };
  }, [parsedRecords, restoreMode]);

  if (!isOpen) return null;

  const triggerDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadJsonBackup = () => {
    try {
      const serializedMembers = members.map((m) => ({
        uid: m.uid,
        zoomName: m.zoomName || m.displayName || '',
        whatsappName: m.whatsappName || '',
        displayName: m.displayName || m.zoomName || '',
        phone: m.phone || '',
        email: m.email || '',
        role: m.role || 'member',
        whatsappCommunity: getMemberWhatsAppCommunity(m) || m.whatsappCommunity || '',
        whatsappGroupName: getMemberWhatsAppCommunity(m) || m.whatsappGroupName || '',
        timezone: m.timezone || 'WAT (Nigeria)',
        country: m.country || '',
        joinedAt: serializeTimestamp(m.joinedAt),
        attendanceCount: Number(m.attendanceCount) || 0,
        attendanceDaysList: Array.isArray(m.attendanceDaysList) ? Array.from(new Set(m.attendanceDaysList)) : [],
        dailyMinutes: sanitizeDailyMinutes(m.dailyMinutes),
        totalMinutes: Number(m.totalMinutes) || 0,
        thisYearMinutes: Number(m.thisYearMinutes) || 0,
        thisWeekMinutes: Number(m.thisWeekMinutes) || 0,
        todayMinutes: Number(m.todayMinutes) || 0,
        lastAttendedDate: m.lastAttendedDate || '',
        trafficSource: m.trafficSource || '',
      }));

      const payload = {
        app: 'Light Up Prayer House',
        backupType: 'members_full_backup',
        version: '1.0',
        exportedAt: new Date().toISOString(),
        totalRecords: serializedMembers.length,
        membersCount: memberStats.regularCount,
        adminsCount: memberStats.adminCount,
        members: serializedMembers,
      };

      const filename = generateBackupFilename('json');
      triggerDownload(JSON.stringify(payload, null, 2), filename, 'application/json;charset=utf-8');
      saveLastBackupMeta(serializedMembers.length, 'JSON');
      setLastBackup(getLastBackupMeta());
      setBackupNotice({
        type: 'success',
        text: `Downloaded full JSON backup (${serializedMembers.length} records) as ${filename}. Keep this file somewhere safe.`,
      });
    } catch (err: any) {
      setBackupNotice({
        type: 'error',
        text: err?.message || 'Failed to generate JSON backup.',
      });
    }
  };

  const handleDownloadCsvBackup = () => {
    try {
      const headers = [
        'UID',
        'Zoom Name',
        'WhatsApp Name',
        'Display Name',
        'Phone Number',
        'Prayer Group',
        'Role',
        'Timezone',
        'Email',
        'Country',
        'Attendance Days Count',
        'Total Minutes',
        'This Year Minutes',
        'Today Minutes',
        'Last Attended Date',
        'Joined At',
        'Traffic Source',
        'Attendance Dates',
      ];

      const rows = members.map((m) => {
        const group = getMemberWhatsAppCommunity(m) || '';
        const days = Array.isArray(m.attendanceDaysList) ? Array.from(new Set(m.attendanceDaysList)) : [];
        return [
          m.uid,
          m.zoomName || m.displayName || '',
          m.whatsappName || '',
          m.displayName || m.zoomName || '',
          m.phone || '',
          group,
          m.role || 'member',
          m.timezone || '',
          m.email || '',
          m.country || '',
          days.length || Number(m.attendanceCount) || 0,
          Number(m.totalMinutes) || 0,
          Number(m.thisYearMinutes) || 0,
          Number(m.todayMinutes) || 0,
          m.lastAttendedDate || '',
          serializeTimestamp(m.joinedAt),
          m.trafficSource || '',
          days.join('; '),
        ].map(escapeCsvCell).join(',');
      });

      const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
      const filename = generateBackupFilename('csv');
      triggerDownload(csv, filename, 'text/csv;charset=utf-8');
      saveLastBackupMeta(members.length, 'CSV');
      setLastBackup(getLastBackupMeta());
      setBackupNotice({
        type: 'success',
        text: `Downloaded full CSV backup (${members.length} records) as ${filename}.`,
      });
    } catch (err: any) {
      setBackupNotice({
        type: 'error',
        text: err?.message || 'Failed to generate CSV backup.',
      });
    }
  };

  const resetRestoreState = () => {
    setUploadedFileName('');
    setParsedRecords([]);
    setSkippedInvalidCount(0);
    setConfirmStep(false);
    setRestoreError('');
    setRestoreResult(null);
    setRestoreProgress({ done: 0, total: 0 });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const classifyRecord = (raw: any): ParsedBackupRecord | null => {
    const zoomName = String(raw.zoomName || raw.displayName || raw.name || '').trim();
    const whatsappName = String(raw.whatsappName || '').trim();
    const displayName = String(raw.displayName || zoomName || whatsappName || '').trim();
    const phone = String(raw.phone || raw.phoneNumber || '').trim();
    const email = String(raw.email || '').trim().toLowerCase();

    if (!displayName && !phone && !email) {
      return null;
    }

    const rawUid = String(raw.uid || '').trim();
    const uid = buildDeterministicMemberUid({ uid: rawUid, phone, zoomName, displayName });
    const communityRaw = String(raw.whatsappCommunity || raw.whatsappGroupName || raw.whatsappGroup || '').trim();
    const normalizedCommunity = communityRaw
      ? getMemberWhatsAppCommunity({ whatsappCommunity: communityRaw, whatsappGroupName: communityRaw } as UserProfile) || communityRaw
      : '';

    const rawDays: any[] = Array.isArray(raw.attendanceDaysList)
      ? raw.attendanceDaysList
      : typeof raw.attendanceDaysList === 'string' && raw.attendanceDaysList.trim()
        ? raw.attendanceDaysList.split(/[;|,]/).map((s: string) => s.trim()).filter(Boolean)
        : [];
    const attendanceDaysList: string[] = Array.from(
      new Set(rawDays.filter((d: unknown): d is string => typeof d === 'string' && d.trim().length > 0))
    );

    const lowerEmail = email.toLowerCase();
    const isProtectedEmail = SUPER_ADMIN_EMAILS.map(e => e.toLowerCase()).includes(lowerEmail);

    // Match against existing Firestore members by UID first, then email, then last-10 phone digits
    const phoneDigits = phone.replace(/\D/g, '');
    const matchedExisting = members.find((m) => {
      if (m.uid === uid) return true;
      if (lowerEmail && (m.email || '').toLowerCase() === lowerEmail) return true;
      if (phoneDigits.length >= 7) {
        const mDigits = (m.phone || '').replace(/\D/g, '');
        if (mDigits.length >= 7 && mDigits.slice(-10) === phoneDigits.slice(-10)) return true;
      }
      return false;
    });

    const isProtectedExisting = Boolean(
      matchedExisting &&
      SUPER_ADMIN_EMAILS.map(e => e.toLowerCase()).includes((matchedExisting.email || '').toLowerCase())
    );

    const roleRaw = String(raw.role || 'member').trim();
    const safeRole: 'member' | 'admin_assistant' | 'super_admin' =
      roleRaw === 'super_admin' && isSuperAdmin
        ? 'super_admin'
        : roleRaw === 'admin_assistant'
          ? 'admin_assistant'
          : 'member';

    const status: 'new' | 'existing' | 'protected' =
      isProtectedEmail || isProtectedExisting
        ? 'protected'
        : matchedExisting
          ? 'existing'
          : 'new';

    return {
      uid: matchedExisting?.uid || uid,
      zoomName: zoomName || displayName,
      whatsappName,
      displayName: displayName || zoomName,
      phone,
      email,
      role: matchedExisting?.role || safeRole,
      whatsappCommunity: normalizedCommunity,
      whatsappGroupName: normalizedCommunity,
      timezone: String(raw.timezone || 'WAT (Nigeria)').trim(),
      country: String(raw.country || '').trim(),
      joinedAt: serializeTimestamp(raw.joinedAt) || new Date().toISOString(),
      attendanceCount: Math.max(Number(raw.attendanceCount) || 0, attendanceDaysList.length),
      attendanceDaysList,
      dailyMinutes: sanitizeDailyMinutes(raw.dailyMinutes),
      totalMinutes: Number(raw.totalMinutes) || 0,
      thisYearMinutes: Number(raw.thisYearMinutes) || 0,
      thisWeekMinutes: Number(raw.thisWeekMinutes) || 0,
      todayMinutes: Number(raw.todayMinutes) || 0,
      lastAttendedDate: String(raw.lastAttendedDate || '').trim(),
      trafficSource: String(raw.trafficSource || '').trim(),
      status,
      matchedExistingUid: matchedExisting?.uid,
    };
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setRestoreError('');
    setRestoreResult(null);
    setConfirmStep(false);
    setUploadedFileName(file.name);

    try {
      const text = await file.text();
      let rawItems: any[] = [];

      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          rawItems = parsed;
        } else if (parsed && Array.isArray(parsed.members)) {
          rawItems = parsed.members;
        } else if (parsed && Array.isArray(parsed.records)) {
          rawItems = parsed.records;
        } else {
          throw new Error('JSON file does not contain a recognized members list.');
        }
      } else if (file.name.toLowerCase().endsWith('.csv')) {
        const rows = parseCsvRows(text);
        if (rows.length < 2) {
          throw new Error('CSV file must include a header row and at least one member row.');
        }
        const headers = rows[0].map((h) => h.trim().toLowerCase());
        const findIdx = (...names: string[]) => headers.findIndex((h) => names.includes(h));

        const idxUid = findIdx('uid', 'id');
        const idxZoom = findIdx('zoom name', 'zoomname');
        const idxWa = findIdx('whatsapp name', 'whatsappname');
        const idxDisplay = findIdx('display name', 'displayname', 'name', 'full name');
        const idxPhone = findIdx('phone number', 'phone', 'whatsapp phone', 'whatsapp number');
        const idxGroup = findIdx('prayer group', 'whatsapp community', 'community', 'group');
        const idxRole = findIdx('role');
        const idxTz = findIdx('timezone');
        const idxEmail = findIdx('email', 'email address');
        const idxCountry = findIdx('country');
        const idxAttCount = findIdx('attendance days count', 'attendance count', 'attendancecount');
        const idxTotalMin = findIdx('total minutes', 'totalminutes');
        const idxYearMin = findIdx('this year minutes', 'thisyearminutes');
        const idxTodayMin = findIdx('today minutes', 'todayminutes');
        const idxLastDate = findIdx('last attended date', 'lastattendeddate');
        const idxJoined = findIdx('joined at', 'joinedat');
        const idxSource = findIdx('traffic source', 'trafficsource');
        const idxDates = findIdx('attendance dates', 'attendancedayslist', 'attendance dates (yyyy-mm-dd)');

        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const get = (idx: number) => (idx >= 0 ? (r[idx] || '').trim() : '');
          rawItems.push({
            uid: get(idxUid),
            zoomName: get(idxZoom),
            whatsappName: get(idxWa),
            displayName: get(idxDisplay),
            phone: get(idxPhone),
            whatsappCommunity: get(idxGroup),
            role: get(idxRole) || 'member',
            timezone: get(idxTz) || 'WAT (Nigeria)',
            email: get(idxEmail),
            country: get(idxCountry),
            attendanceCount: Number(get(idxAttCount)) || 0,
            totalMinutes: Number(get(idxTotalMin)) || 0,
            thisYearMinutes: Number(get(idxYearMin)) || 0,
            todayMinutes: Number(get(idxTodayMin)) || 0,
            lastAttendedDate: get(idxLastDate),
            joinedAt: get(idxJoined),
            trafficSource: get(idxSource),
            attendanceDaysList: get(idxDates),
          });
        }
      } else {
        throw new Error('Please upload a .json or .csv backup file.');
      }

      let skipped = 0;
      const valid: ParsedBackupRecord[] = [];
      const seenUids = new Set<string>();

      for (const item of rawItems) {
        const rec = classifyRecord(item);
        if (!rec) {
          skipped++;
          continue;
        }
        if (seenUids.has(rec.uid)) {
          skipped++;
          continue;
        }
        seenUids.add(rec.uid);
        valid.push(rec);
      }

      if (valid.length === 0) {
        throw new Error('No valid member records were found in this file.');
      }

      setParsedRecords(valid);
      setSkippedInvalidCount(skipped);
    } catch (err: any) {
      setParsedRecords([]);
      setRestoreError(err?.message || 'Could not read the selected backup file.');
    }
  };

  const handleExecuteRestore = async () => {
    const targets = parsedRecords.filter((r) => {
      if (r.status === 'protected') return false;
      if (restoreMode === 'missing_only') return r.status === 'new';
      return true;
    });

    if (targets.length === 0) {
      setRestoreError('No eligible member records to restore under the selected mode.');
      return;
    }

    setIsRestoring(true);
    setRestoreError('');
    setRestoreResult(null);
    setRestoreProgress({ done: 0, total: targets.length });

    try {
      const CHUNK_SIZE = 400;
      let restoredCount = 0;

      for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
        const chunk = targets.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);

        for (const rec of chunk) {
          const existing = members.find((m) => m.uid === rec.uid);
          const mergedDays = Array.from(
            new Set([
              ...(Array.isArray(existing?.attendanceDaysList) ? existing.attendanceDaysList : []),
              ...rec.attendanceDaysList,
            ])
          ).sort();

          const mergedDailyMinutes: Record<string, number> = {
            ...sanitizeDailyMinutes(existing?.dailyMinutes),
          };
          for (const [dateKey, mins] of Object.entries(rec.dailyMinutes)) {
            mergedDailyMinutes[dateKey] = Math.max(mergedDailyMinutes[dateKey] || 0, mins);
          }

          const ref = doc(db, 'users', rec.uid);
          const payload: Record<string, any> = {
            uid: rec.uid,
            displayName: rec.displayName || existing?.displayName || rec.zoomName,
            zoomName: rec.zoomName || existing?.zoomName || rec.displayName,
            whatsappName: rec.whatsappName || existing?.whatsappName || '',
            phone: rec.phone || existing?.phone || '',
            email: rec.email || existing?.email || '',
            role: existing?.role || rec.role || 'member',
            whatsappCommunity: rec.whatsappCommunity || existing?.whatsappCommunity || '',
            whatsappGroupName: rec.whatsappGroupName || existing?.whatsappGroupName || '',
            whatsappGroup: rec.whatsappGroupName || existing?.whatsappGroup || '',
            timezone: rec.timezone || existing?.timezone || 'WAT (Nigeria)',
            country: rec.country || existing?.country || '',
            joinedAt: existing?.joinedAt || rec.joinedAt || new Date().toISOString(),
            attendanceDaysList: mergedDays,
            attendanceCount: Math.max(mergedDays.length, Number(existing?.attendanceCount) || 0, rec.attendanceCount),
            dailyMinutes: mergedDailyMinutes,
            totalMinutes: Math.max(Number(existing?.totalMinutes) || 0, rec.totalMinutes),
            thisYearMinutes: Math.max(Number(existing?.thisYearMinutes) || 0, rec.thisYearMinutes),
            thisWeekMinutes: Math.max(Number(existing?.thisWeekMinutes) || 0, rec.thisWeekMinutes),
            todayMinutes: Math.max(Number(existing?.todayMinutes) || 0, rec.todayMinutes),
            lastAttendedDate:
              (existing?.lastAttendedDate || '') > rec.lastAttendedDate
                ? existing?.lastAttendedDate
                : rec.lastAttendedDate,
            trafficSource: existing?.trafficSource || rec.trafficSource || 'Backup Restore',
            isRegistered: true,
            updatedAt: serverTimestamp(),
          };

          if (!existing) {
            payload.createdAt = serverTimestamp();
          }

          batch.set(ref, payload, { merge: true });
        }

        await batch.commit();
        restoredCount += chunk.length;
        setRestoreProgress({ done: restoredCount, total: targets.length });
      }

      const msg = `Successfully restored ${restoredCount} member record${restoredCount === 1 ? '' : 's'} from ${uploadedFileName}.`;
      setRestoreResult(msg);
      setConfirmStep(false);
      setParsedRecords([]);
      setUploadedFileName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (onSuccess) onSuccess(msg);
    } catch (err: any) {
      console.error('Member restore failed:', err);
      setRestoreError(err?.message || 'Failed to restore member records. Please try again.');
      handleFirestoreError(err, OperationType.WRITE, 'users');
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white w-full max-w-3xl rounded-3xl shadow-2xl border border-gray-100 overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-[#1A1F3C] text-white p-6 flex items-start justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 bg-[#F26522]/20 border border-[#F26522]/40 rounded-full text-[10px] font-black uppercase tracking-widest text-amber-300">
              <Database size={11} />
              <span>Data Safety</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black tracking-tight">Backup & Restore Members</h3>
            <p className="text-xs text-gray-300 font-medium">
              Download full backups of all member profiles and attendance, or safely restore from a saved file.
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

        {/* Tabs */}
        <div className="flex border-b border-gray-100 bg-gray-50/70">
          <button
            type="button"
            onClick={() => {
              setActiveTab('backup');
              setBackupNotice(null);
            }}
            className={cn(
              'flex-1 py-4 text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 transition-all cursor-pointer border-b-2',
              activeTab === 'backup'
                ? 'bg-white text-[#1A1F3C] border-[#F26522]'
                : 'text-gray-400 border-transparent hover:text-[#1A1F3C]'
            )}
          >
            <Download size={15} />
            <span>Download Backup</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('restore');
              setRestoreError('');
            }}
            className={cn(
              'flex-1 py-4 text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 transition-all cursor-pointer border-b-2',
              activeTab === 'restore'
                ? 'bg-white text-[#1A1F3C] border-[#F26522]'
                : 'text-gray-400 border-transparent hover:text-[#1A1F3C]'
            )}
          >
            <Upload size={15} />
            <span>Restore from Backup</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
          {activeTab === 'backup' ? (
            <div className="space-y-5">
              {backupNotice && (
                <div
                  className={cn(
                    'p-3.5 rounded-xl border text-xs font-bold flex items-start space-x-2',
                    backupNotice.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  )}
                >
                  {backupNotice.type === 'success' ? (
                    <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle size={16} className="text-red-500 shrink-0 mt-0.5" />
                  )}
                  <span>{backupNotice.text}</span>
                </div>
              )}

              {/* Summary Metrics */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100">
                  <div className="flex items-center justify-between text-gray-400 mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider">Total Records</span>
                    <Users size={15} className="text-[#F26522]" />
                  </div>
                  <p className="text-2xl font-black text-[#1A1F3C]">{memberStats.total}</p>
                  <p className="text-[10px] font-bold text-gray-500 mt-0.5">
                    {memberStats.regularCount} members · {memberStats.adminCount} admins
                  </p>
                </div>

                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100">
                  <div className="flex items-center justify-between text-gray-400 mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider">Prayer Groups</span>
                    <ShieldCheck size={15} className="text-emerald-600" />
                  </div>
                  <p className="text-2xl font-black text-[#1A1F3C]">{memberStats.sortedGroups.length}</p>
                  <p className="text-[10px] font-bold text-gray-500 mt-0.5">All groups included</p>
                </div>

                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100">
                  <div className="flex items-center justify-between text-gray-400 mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider">Last Download</span>
                    <Clock size={15} className="text-blue-600" />
                  </div>
                  {lastBackup ? (
                    <>
                      <p className="text-sm font-black text-[#1A1F3C]">
                        {new Date(lastBackup.at).toLocaleDateString()}
                      </p>
                      <p className="text-[10px] font-bold text-gray-500 mt-0.5">
                        {lastBackup.format} · {lastBackup.count} records
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-bold text-amber-700 mt-1">No backup yet</p>
                  )}
                </div>
              </div>

              {/* Download Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={handleDownloadJsonBackup}
                  disabled={members.length === 0}
                  className="text-left p-5 bg-gradient-to-br from-[#1A1F3C] to-[#282f5c] hover:from-[#151933] hover:to-[#222850] text-white rounded-2xl border border-white/10 shadow-lg space-y-3 transition-all cursor-pointer disabled:opacity-50"
                >
                  <div className="flex items-center justify-between">
                    <div className="p-2.5 bg-[#F26522] rounded-xl">
                      <FileJson size={20} />
                    </div>
                    <span className="px-2.5 py-0.5 bg-white/15 rounded-full text-[9px] font-black uppercase tracking-widest">
                      Recommended
                    </span>
                  </div>
                  <div>
                    <h4 className="font-black text-base">Full JSON Backup</h4>
                    <p className="text-xs text-gray-300 mt-1 leading-relaxed">
                      Saves every member detail, attendance history, and daily prayer minutes for exact restore.
                    </p>
                  </div>
                  <div className="inline-flex items-center space-x-1.5 text-xs font-black uppercase tracking-wider text-amber-300 pt-1">
                    <Download size={14} />
                    <span>Download .JSON</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadCsvBackup}
                  disabled={members.length === 0}
                  className="text-left p-5 bg-emerald-50 hover:bg-emerald-100/80 text-emerald-950 rounded-2xl border border-emerald-200 shadow-sm space-y-3 transition-all cursor-pointer disabled:opacity-50"
                >
                  <div className="flex items-center justify-between">
                    <div className="p-2.5 bg-emerald-600 text-white rounded-xl">
                      <FileSpreadsheet size={20} />
                    </div>
                    <span className="px-2.5 py-0.5 bg-emerald-200/70 text-emerald-900 rounded-full text-[9px] font-black uppercase tracking-widest">
                      Spreadsheet
                    </span>
                  </div>
                  <div>
                    <h4 className="font-black text-base">Full CSV Backup</h4>
                    <p className="text-xs text-emerald-800/80 mt-1 leading-relaxed">
                      Opens cleanly in Excel or Google Sheets for offline records, review, or backup restore.
                    </p>
                  </div>
                  <div className="inline-flex items-center space-x-1.5 text-xs font-black uppercase tracking-wider text-emerald-700 pt-1">
                    <Download size={14} />
                    <span>Download .CSV</span>
                  </div>
                </button>
              </div>

              {/* Group Breakdown */}
              {memberStats.sortedGroups.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-black uppercase tracking-wider text-gray-500">
                    Included Prayer Groups
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {memberStats.sortedGroups.map(([grp, count]) => (
                      <span
                        key={grp}
                        className="px-3 py-1.5 bg-gray-100 rounded-xl text-xs font-bold text-[#1A1F3C] inline-flex items-center space-x-1.5"
                      >
                        <span>{grp}</span>
                        <span className="text-[10px] font-black text-[#F26522]">{count}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {restoreResult && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs font-bold text-emerald-800 flex items-start space-x-2">
                  <CheckCircle2 size={17} className="text-emerald-600 shrink-0 mt-0.5" />
                  <span>{restoreResult}</span>
                </div>
              )}

              {restoreError && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs font-bold text-red-700 flex items-start space-x-2">
                  <AlertTriangle size={17} className="text-red-500 shrink-0 mt-0.5" />
                  <span>{restoreError}</span>
                </div>
              )}

              {/* File Upload */}
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
                  onChange={handleFileSelect}
                  className="hidden"
                  id="members-backup-upload"
                />
                <label
                  htmlFor="members-backup-upload"
                  className="flex flex-col items-center justify-center p-8 border-2 border-dashed border-gray-200 hover:border-[#F26522] bg-gray-50/70 hover:bg-orange-50/30 rounded-2xl cursor-pointer transition-all text-center space-y-2"
                >
                  <div className="w-12 h-12 rounded-2xl bg-[#1A1F3C]/10 text-[#1A1F3C] flex items-center justify-center">
                    <Upload size={22} />
                  </div>
                  <div>
                    <p className="text-sm font-black text-[#1A1F3C]">
                      {uploadedFileName ? uploadedFileName : 'Choose a .JSON or .CSV backup file'}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      You will preview everything before any record is saved.
                    </p>
                  </div>
                </label>
              </div>

              {/* Preview & Restore Options */}
              {parsedRecords.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wider text-[#1A1F3C]">
                      Backup Preview
                    </h4>
                    <button
                      type="button"
                      onClick={resetRestoreState}
                      className="text-[11px] font-bold text-gray-500 hover:text-red-600 inline-flex items-center space-x-1 cursor-pointer"
                    >
                      <Trash2 size={12} />
                      <span>Clear File</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-xl text-center">
                      <p className="text-xl font-black text-emerald-700">{restoreSummary.newCount}</p>
                      <p className="text-[10px] font-black uppercase text-emerald-800/70">Missing / New</p>
                    </div>
                    <div className="p-3 bg-blue-50 border border-blue-100 rounded-xl text-center">
                      <p className="text-xl font-black text-blue-700">{restoreSummary.existingCount}</p>
                      <p className="text-[10px] font-black uppercase text-blue-800/70">Already Exist</p>
                    </div>
                    <div className="p-3 bg-amber-50 border border-amber-100 rounded-xl text-center">
                      <p className="text-xl font-black text-amber-700">{restoreSummary.protectedCount}</p>
                      <p className="text-[10px] font-black uppercase text-amber-800/70">Protected Admin</p>
                    </div>
                    <div className="p-3 bg-gray-100 border border-gray-200 rounded-xl text-center">
                      <p className="text-xl font-black text-gray-700">{skippedInvalidCount}</p>
                      <p className="text-[10px] font-black uppercase text-gray-500">Skipped</p>
                    </div>
                  </div>

                  {/* Mode Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreMode('missing_only');
                        setConfirmStep(false);
                      }}
                      className={cn(
                        'p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer',
                        restoreMode === 'missing_only'
                          ? 'border-[#F26522] bg-orange-50/50'
                          : 'border-gray-100 bg-white hover:border-gray-200'
                      )}
                    >
                      <p className="text-xs font-black text-[#1A1F3C]">Restore Missing Only (Safe)</p>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        Adds only deleted or missing members without touching existing records.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setRestoreMode('merge_all');
                        setConfirmStep(false);
                      }}
                      className={cn(
                        'p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer',
                        restoreMode === 'merge_all'
                          ? 'border-[#F26522] bg-orange-50/50'
                          : 'border-gray-100 bg-white hover:border-gray-200'
                      )}
                    >
                      <p className="text-xs font-black text-[#1A1F3C]">Merge & Update All</p>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        Restores missing members and merges attendance days while keeping newer totals.
                      </p>
                    </button>
                  </div>

                  {/* Protected Admin Notice */}
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-[11px] text-gray-600 flex items-start space-x-2">
                    <Info size={14} className="text-[#1A1F3C] shrink-0 mt-0.5" />
                    <span>
                      Master admin accounts are automatically protected and will never be overwritten during restore.
                    </span>
                  </div>

                  {/* Sample Table Preview */}
                  <div className="border border-gray-100 rounded-2xl overflow-hidden">
                    <div className="max-h-48 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-gray-50 text-[10px] font-black uppercase tracking-wider text-gray-500 sticky top-0">
                          <tr>
                            <th className="px-3 py-2">Zoom Name</th>
                            <th className="px-3 py-2">Phone</th>
                            <th className="px-3 py-2">Group</th>
                            <th className="px-3 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {parsedRecords.slice(0, 50).map((r) => (
                            <tr key={r.uid}>
                              <td className="px-3 py-2 font-bold text-[#1A1F3C]">{r.zoomName}</td>
                              <td className="px-3 py-2 font-mono text-gray-600">{r.phone || '—'}</td>
                              <td className="px-3 py-2 text-gray-600">{r.whatsappCommunity || '—'}</td>
                              <td className="px-3 py-2">
                                <span
                                  className={cn(
                                    'px-2 py-0.5 rounded-full text-[9px] font-black uppercase',
                                    r.status === 'new'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : r.status === 'protected'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-blue-100 text-blue-800'
                                  )}
                                >
                                  {r.status === 'new' ? 'New' : r.status === 'protected' ? 'Protected' : 'Exists'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {parsedRecords.length > 50 && (
                      <div className="px-3 py-1.5 bg-gray-50 text-[10px] font-bold text-gray-500 text-center border-t border-gray-100">
                        Showing first 50 of {parsedRecords.length} records
                      </div>
                    )}
                  </div>

                  {/* Progress / Confirm / Restore Action */}
                  {isRestoring ? (
                    <div className="p-4 bg-[#1A1F3C] text-white rounded-2xl flex items-center justify-center space-x-3 text-xs font-black uppercase tracking-wider">
                      <RefreshCw size={16} className="animate-spin text-[#F26522]" />
                      <span>
                        Restoring {restoreProgress.done} / {restoreProgress.total} members...
                      </span>
                    </div>
                  ) : confirmStep ? (
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-3">
                      <p className="text-xs font-bold text-amber-900">
                        Confirm restoring <strong>{restoreSummary.actionableCount}</strong> member record
                        {restoreSummary.actionableCount === 1 ? '' : 's'} using{' '}
                        <strong>
                          {restoreMode === 'missing_only' ? 'Restore Missing Only' : 'Merge & Update All'}
                        </strong>
                        ?
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleExecuteRestore}
                          className="flex-1 py-3 bg-[#F26522] hover:bg-[#d9561a] text-white rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer transition-all"
                        >
                          Yes, Restore Now
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmStep(false)}
                          className="px-5 py-3 bg-white border border-gray-200 text-gray-700 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer hover:bg-gray-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={restoreSummary.actionableCount === 0}
                      onClick={() => setConfirmStep(true)}
                      className="w-full py-4 bg-[#F26522] hover:bg-[#d9561a] text-white rounded-2xl font-black uppercase tracking-wider text-xs shadow-lg shadow-[#F26522]/25 transition-all cursor-pointer disabled:opacity-40 flex items-center justify-center space-x-2"
                    >
                      <Upload size={16} />
                      <span>
                        Restore {restoreSummary.actionableCount} Member
                        {restoreSummary.actionableCount === 1 ? '' : 's'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MembersBackupModal;
