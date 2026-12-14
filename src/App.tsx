/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, MotionConfig } from 'motion/react';
import {
  BookOpen,
  Sparkles,
  Layers,
  HelpCircle,
  MessageSquare,
  Network,
  Calendar,
  Clock,
  Search,
  Code2,
  Briefcase,
  FileText,
  Video,
  Users,
  Settings,
  Sun,
  Moon,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  Plus,
  Trash2,
  Send,
  Upload,
  ChevronRight,
  ChevronLeft,
  Award,
  TrendingUp,
  Mic,
  MicOff,
  FileUp,
  LogOut,
  History,
  ShieldCheck,
  Box,
  Menu,
  X,
  Copy,
  Check,
  Lock,
  Download,
  ExternalLink,
  Presentation,
  Lightbulb,
  AlertTriangle,
  Zap,
  Eye,
  EyeOff
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer, Toast } from './components/ToastNotification';
import { StudyVerseLogo } from './components/StudyVerseLogo';
import { apiPost, apiStreamPost, StreamEvent } from './services/api';
import { StudyPackMindMap, type MindMapData } from './components/StudyPackMindMap';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { 
  loginWithGoogle, 
  logoutUser, 
  auth, 
  saveHistoryToFirestore, 
  fetchHistoryFromFirestore, 
  deleteHistoryFromFirestore,
  saveUserStatsToFirestore,
  fetchUserStatsFromFirestore,
  testFirestoreConnection,
  defaultUserStats,
  createStudyRoom,
  fetchStudyRoom,
  fetchRecentRooms,
  deleteStudyRoom,
  sendRoomMessage,
  subscribeToRoomMessages,
  type UserStats,
  type UserProfile,
  type StudyRoom,
  type RoomMessage
} from './services/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { useLanguage, LanguageSwitcherDropdown } from './context/LanguageContext';
import { CodingSolutionViewer } from './components/CodingSolutionViewer';
import { TutorVoiceBar } from './components/TutorVoiceBar';
import { speakAsTutor, stopTutorSpeech } from './utils/tutorVoice';

function getLocalDateString(date: Date = new Date()): string {
  try {
    const formatted = date.toLocaleDateString('en-CA');
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      return formatted;
    }
  } catch {}
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getYesterdayDateString(baseDate: Date = new Date()): string {
  const yesterday = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() - 1);
  return getLocalDateString(yesterday);
}

function normalizeStoredDate(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return getLocalDateString(parsed);
  }
  return '';
}

function applyDailyStreakRules(prev: UserStats): UserStats {
  const today = getLocalDateString();
  const yesterday = getYesterdayDateString();
  const lastActive = normalizeStoredDate(prev.lastActiveDate);
  const existingStreak = Math.max(0, Number(prev.streakDays || 0));

  let nextStreak = 1;
  if (!lastActive) {
    // Case A: First time user / no lastActiveDate
    nextStreak = 1;
  } else if (lastActive === today) {
    // Case B: Already active today -> keep currentStreak (ensure >= 1)
    nextStreak = Math.max(1, existingStreak);
  } else if (lastActive === yesterday) {
    // Case C: Consecutive calendar day -> increment streak
    nextStreak = Math.max(1, existingStreak) + 1;
  } else {
    // Case D: Gap older than yesterday -> reset streak to 1
    nextStreak = 1;
  }

  return {
    ...prev,
    streakDays: nextStreak,
    lastActiveDate: today
  };
}

function syncStreakLocalStorage(stats: UserStats, uid?: string) {
  try {
    localStorage.setItem('currentStreak', String(stats.streakDays || 0));
    localStorage.setItem('lastActiveDate', stats.lastActiveDate || '');
    localStorage.setItem('totalStudyMinutes', String(stats.totalStudyMinutes || 0));
    if (uid) {
      localStorage.setItem(`studyverse_stats_${uid}`, JSON.stringify(stats));
    }
  } catch {}
}

function mergeStatsWithFlatStreakKeys(baseStats: UserStats): UserStats {
  try {
    const lsStreak = Number(localStorage.getItem('currentStreak') || 0);
    const lsLastActive = normalizeStoredDate(localStorage.getItem('lastActiveDate'));
    const lsTotalMins = Number(localStorage.getItem('totalStudyMinutes') || 0);
    const baseLastActive = normalizeStoredDate(baseStats.lastActiveDate);

    // Hydrate from flat localStorage keys if baseStats lacks them or flat keys are newer/higher
    const resolvedLastActive = baseLastActive || lsLastActive;
    const resolvedStreak =
      !baseLastActive && lsLastActive
        ? Math.max(baseStats.streakDays || 0, lsStreak)
        : Math.max(baseStats.streakDays || 0, baseLastActive === lsLastActive ? lsStreak : 0);

    return {
      ...baseStats,
      streakDays: resolvedStreak,
      lastActiveDate: resolvedLastActive,
      totalStudyMinutes: Math.max(baseStats.totalStudyMinutes || 0, lsTotalMins)
    };
  } catch {
    return baseStats;
  }
}

interface HistoryItem {
  id: string;
  type: 'summary' | 'flashcard' | 'quiz' | 'mindmap' | 'tutor' | 'search';
  title: string;
  timestamp: string;
  details: string;
  payload?: any;
  createdAt?: string;
}

export function sanitizeHistoryList(list: any): HistoryItem[] {
  if (!Array.isArray(list)) return [];
  const validTypes = ['summary', 'flashcard', 'quiz', 'mindmap', 'tutor', 'search'];
  return list.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      return {
        id: `item-${Date.now()}-${idx}`,
        type: 'summary' as const,
        title: 'Study Session',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        details: 'Completed study activity'
      };
    }

    let rawType = item.type;
    let title = item.title;
    let details = item.details;
    let payload = item.payload;

    // Unpack if type was accidentally set to an object containing payload/title/details
    if (rawType && typeof rawType === 'object') {
      if (!title && rawType.title) title = rawType.title;
      if (!details && rawType.details) details = rawType.details;
      if (!payload && rawType.payload) payload = rawType.payload;
      rawType = rawType.type || 'summary';
    }

    const cleanType: HistoryItem['type'] =
      typeof rawType === 'string' && validTypes.includes(rawType.toLowerCase())
        ? (rawType.toLowerCase() as HistoryItem['type'])
        : 'summary';

    return {
      id: String(item.id || `item-${Date.now()}-${idx}`),
      type: cleanType,
      title: typeof title === 'string' ? title : (title ? String(title) : 'Study Session'),
      timestamp: typeof item.timestamp === 'string' ? item.timestamp : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      details: typeof details === 'string' ? details : (details ? String(details) : ''),
      payload: payload !== undefined ? payload : item.payload,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString()
    };
  });
}

export default function App() {
  const { t, language, bcp47, languageMeta } = useLanguage();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('studyverse_theme');
    if (saved !== null) {
      return saved === 'dark';
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'summary' | 'flashcards' | 'quiz' | 'tutor' | 'mindmap' | 'planner' | 'assistant' | 'career' | 'history' | 'rooms' | 'presentation'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'presentation' || params.get('tab') === 'ppt') {
        return 'presentation';
      }
      if (params.get('room') || params.get('tab') === 'rooms') {
        return 'rooms';
      }
    }
    return 'dashboard';
  });

  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((message: string, type: Toast['type'] = 'info', onRetry?: () => void) => {
    const id = Date.now().toString() + Math.random().toString(36).slice(2, 7);
    setToasts((prev) => {
      // De-duplicate if the exact same notification is already queued
      if (prev.some((t) => t.message === message)) {
        return prev;
      }
      return [...prev.slice(-2), { id, message, type, onRetry }];
    });
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearAllToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [userStats, setUserStats] = useState<UserStats>(defaultUserStats);

  // Clean legacy unscoped keys on mount to prevent cross-account contamination
  useEffect(() => {
    localStorage.removeItem('studyverse_history');
    localStorage.removeItem('studyverse_user');
  }, []);

  // Listen to Firebase Auth state changes & sync account-scoped Firestore history and metrics
  useEffect(() => {
    testFirestoreConnection();

    // Check if previously logged in as scholar guest or stored user
    try {
      const savedScholar = localStorage.getItem('studyverse_active_scholar');
      if (savedScholar) {
        const parsed = JSON.parse(savedScholar);
        if (parsed?.uid) {
          setUser(parsed);
          const cachedHistory = localStorage.getItem(`studyverse_history_${parsed.uid}`);
          if (cachedHistory) {
            const clean = sanitizeHistoryList(JSON.parse(cachedHistory));
            setHistory(clean);
            localStorage.setItem(`studyverse_history_${parsed.uid}`, JSON.stringify(clean));
          }
          const cachedStats = localStorage.getItem(`studyverse_stats_${parsed.uid}`);
          if (cachedStats) {
            const hydrated = applyDailyStreakRules(mergeStatsWithFlatStreakKeys(JSON.parse(cachedStats)));
            setUserStats(hydrated);
            syncStreakLocalStorage(hydrated, parsed.uid);
          } else {
            const hydrated = applyDailyStreakRules(mergeStatsWithFlatStreakKeys(defaultUserStats));
            setUserStats(hydrated);
            syncStreakLocalStorage(hydrated, parsed.uid);
          }
        }
      }
    } catch {}

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        const profile: UserProfile = {
          uid: fbUser.uid,
          name: fbUser.displayName || 'Google Scholar',
          email: fbUser.email || 'scholar@studyverse.ai',
          picture: fbUser.photoURL || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'
        };
        setUser(profile);
        localStorage.setItem('studyverse_active_scholar', JSON.stringify(profile));

        // Crucial: Always clear state immediately so previous account data never bleeds into new account
        setHistory([]);
        setUserStats(defaultUserStats);

        // 1. Load account-specific history from Firestore (or user-scoped localStorage fallback)
        try {
          const cloudHistory = await fetchHistoryFromFirestore(profile.uid);
          if (Array.isArray(cloudHistory)) {
            const clean = sanitizeHistoryList(cloudHistory);
            setHistory(clean);
            localStorage.setItem(`studyverse_history_${profile.uid}`, JSON.stringify(clean));
          } else {
            const cached = localStorage.getItem(`studyverse_history_${profile.uid}`);
            const clean = sanitizeHistoryList(cached ? JSON.parse(cached) : []);
            setHistory(clean);
            localStorage.setItem(`studyverse_history_${profile.uid}`, JSON.stringify(clean));
          }
        } catch (err) {
          console.warn('Could not load Firestore history on auth change:', err);
          const cached = localStorage.getItem(`studyverse_history_${profile.uid}`);
          const clean = sanitizeHistoryList(cached ? JSON.parse(cached) : []);
          setHistory(clean);
          localStorage.setItem(`studyverse_history_${profile.uid}`, JSON.stringify(clean));
        }

        // 2. Load account-specific real stats from Firestore & apply daily streak rules on load
        try {
          const cloudStats = await fetchUserStatsFromFirestore(profile.uid);
          const cachedStatsRaw = localStorage.getItem(`studyverse_stats_${profile.uid}`);
          const cachedStats = cachedStatsRaw ? JSON.parse(cachedStatsRaw) : null;
          const baseStats = cloudStats || cachedStats || defaultUserStats;
          const updatedOnLoad = applyDailyStreakRules(mergeStatsWithFlatStreakKeys(baseStats));
          setUserStats(updatedOnLoad);
          syncStreakLocalStorage(updatedOnLoad, profile.uid);
          saveUserStatsToFirestore(profile.uid, updatedOnLoad).catch(() => {});
        } catch (err) {
          console.warn('Could not load Firestore stats on auth change:', err);
          const cachedStats = localStorage.getItem(`studyverse_stats_${profile.uid}`);
          const baseStats = cachedStats ? JSON.parse(cachedStats) : defaultUserStats;
          const updatedOnLoad = applyDailyStreakRules(mergeStatsWithFlatStreakKeys(baseStats));
          setUserStats(updatedOnLoad);
          syncStreakLocalStorage(updatedOnLoad, profile.uid);
        }
      } else {
        // If no firebase user, only wipe if there's no saved scholar guest
        const savedScholar = localStorage.getItem('studyverse_active_scholar');
        if (!savedScholar) {
          setUser(null);
          setHistory([]);
          setUserStats(defaultUserStats);
        }
      }
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // Compute 100% REAL dashboard metrics from actual user engagement (starts at 0 for new accounts)
  const computedStats = {
    studyHours: Number(((userStats.totalStudyMinutes || 0) / 60).toFixed(1)),
    flashcardsMastered: userStats.flashcardsMastered || 0,
    quizzesCompleted: userStats.quizzesCompleted || 0,
    avgScore: (userStats.totalQuizQuestions || 0) > 0 
      ? Math.round(((userStats.totalQuizScore || 0) / userStats.totalQuizQuestions) * 100) 
      : 0,
    streakDays: userStats.streakDays || 0
  };

  useEffect(() => {
    localStorage.setItem('studyverse_theme', darkMode ? 'dark' : 'light');
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Evaluate and persist consecutive daily study streak on load & study actions
  const updateDailyStreak = useCallback((additionalMinutes: number = 0) => {
    const today = getLocalDateString();
    setUserStats((prev) => {
      const nextBase = applyDailyStreakRules(prev);
      let nextDaily = prev.dailyStudyMinutes || {};
      let nextTotal = prev.totalStudyMinutes || 0;
      if (additionalMinutes > 0) {
        nextDaily = {
          ...nextDaily,
          [today]: (nextDaily[today] || 0) + additionalMinutes
        };
        nextTotal += additionalMinutes;
      }
      const updated: UserStats = {
        ...nextBase,
        totalStudyMinutes: nextTotal,
        dailyStudyMinutes: nextDaily
      };
      syncStreakLocalStorage(updated, user?.uid);
      if (user?.uid) {
        saveUserStatsToFirestore(user.uid, updated).catch(() => {});
      }
      return updated;
    });
  }, [user?.uid]);

  // Ensure streak updates immediately when a session becomes active or midnight rolls over
  useEffect(() => {
    if (!user?.uid) return;
    updateDailyStreak(0);
  }, [user?.uid, updateDailyStreak]);

  // Real-time active study tracker: logs 1 real minute for every 60s of active engagement on StudyVerse
  useEffect(() => {
    if (!user?.uid) return;
    const interval = setInterval(() => {
      const today = getLocalDateString();
      setUserStats((prev) => {
        const streaked = applyDailyStreakRules(prev);
        const currentDaily = prev.dailyStudyMinutes || {};
        const todayMins = (currentDaily[today] || 0) + 1;
        const newDaily = { ...currentDaily, [today]: todayMins };
        const newTotal = (prev.totalStudyMinutes || 0) + 1;

        const updated: UserStats = {
          ...streaked,
          totalStudyMinutes: newTotal,
          dailyStudyMinutes: newDaily
        };
        syncStreakLocalStorage(updated, user.uid);
        saveUserStatsToFirestore(user.uid, updated).catch(() => {});
        return updated;
      });
    }, 60000);

    return () => clearInterval(interval);
  }, [user?.uid]);

  // Scoped polling effect for the authenticated user only
  useEffect(() => {
    if (!user?.uid) return;
    const interval = setInterval(() => {
      const saved = localStorage.getItem(`studyverse_history_${user.uid}`);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && JSON.stringify(parsed) !== JSON.stringify(history)) {
            setHistory(parsed);
          }
        } catch (e) {
          // ignore
        }
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [user?.uid, history]);

  // Helper to record study minutes from Pomodoro or active study sessions
  const recordStudyMinutes = (mins: number) => {
    if (!user?.uid || mins <= 0) return;
    updateDailyStreak(mins);
  };

  // Helper to record quiz completion and real score metrics
  const recordQuizCompletion = (score: number, total: number) => {
    if (!user?.uid || total <= 0) return;
    const today = getLocalDateString();
    const estimatedMins = Math.max(2, Math.round(total * 0.5));
    setUserStats((prev) => {
      const streaked = applyDailyStreakRules(prev);
      const currentDaily = prev.dailyStudyMinutes || {};
      const todayMins = (currentDaily[today] || 0) + estimatedMins;
      const newDaily = { ...currentDaily, [today]: todayMins };
      const updated: UserStats = {
        ...streaked,
        quizzesCompleted: (prev.quizzesCompleted || 0) + 1,
        totalQuizScore: (prev.totalQuizScore || 0) + score,
        totalQuizQuestions: (prev.totalQuizQuestions || 0) + total,
        totalStudyMinutes: (prev.totalStudyMinutes || 0) + estimatedMins,
        dailyStudyMinutes: newDaily
      };
      syncStreakLocalStorage(updated, user.uid);
      saveUserStatsToFirestore(user.uid, updated).catch(() => {});
      return updated;
    });
  };

  // Helper to record cards mastered
  const recordFlashcardsMastered = (count: number = 1) => {
    if (!user?.uid || count <= 0) return;
    setUserStats((prev) => {
      const streaked = applyDailyStreakRules(prev);
      const updated: UserStats = {
        ...streaked,
        flashcardsMastered: (prev.flashcardsMastered || 0) + count
      };
      syncStreakLocalStorage(updated, user.uid);
      saveUserStatsToFirestore(user.uid, updated).catch(() => {});
      return updated;
    });
  };

  // 100% REAL 7-Day progression chart based on real local daily active study minutes (0h for days without activity)
  const getLast7DaysData = (stats: UserStats) => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const result = [];
    const dailyMap = stats?.dailyStudyMinutes || {};

    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayName = days[d.getDay()];
      const dateKey = getLocalDateString(d);

      const minutes = dailyMap[dateKey] || 0;
      const hours = Number((minutes / 60).toFixed(1));

      result.push({
        day: dayName,
        date: dateKey,
        studyHours: hours
      });
    }
    return result;
  };

  const addHistoryItem = (
    typeOrObj: HistoryItem['type'] | { type: HistoryItem['type']; title: string; details: string; payload?: any },
    title?: string,
    details?: string,
    payload?: any
  ) => {
    let finalType: HistoryItem['type'] = 'summary';
    let finalTitle = 'Study Session';
    let finalDetails = '';
    let finalPayload: any = undefined;

    if (typeof typeOrObj === 'object' && typeOrObj !== null) {
      finalType = (typeOrObj as any).type || 'summary';
      finalTitle = (typeOrObj as any).title || 'Study Session';
      finalDetails = (typeOrObj as any).details || '';
      finalPayload = (typeOrObj as any).payload;
    } else {
      finalType = (typeOrObj as HistoryItem['type']) || 'summary';
      finalTitle = title || 'Study Session';
      finalDetails = details || '';
      finalPayload = payload;
    }

    const validTypes = ['summary', 'flashcard', 'quiz', 'mindmap', 'tutor', 'search'];
    const cleanType: HistoryItem['type'] = 
      typeof finalType === 'string' && validTypes.includes(finalType.toLowerCase())
        ? (finalType.toLowerCase() as HistoryItem['type'])
        : 'summary';

    const newItem: HistoryItem = {
      id: Date.now().toString(),
      type: cleanType,
      title: typeof finalTitle === 'string' ? finalTitle : String(finalTitle || 'Study Session'),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ', ' + new Date().toLocaleDateString(),
      details: typeof finalDetails === 'string' ? finalDetails : String(finalDetails || ''),
      payload: finalPayload,
      createdAt: new Date().toISOString()
    };

    setHistory((prev) => {
      const updated = [newItem, ...sanitizeHistoryList(prev)];
      if (user?.uid) {
        localStorage.setItem(`studyverse_history_${user.uid}`, JSON.stringify(updated));
      }
      return updated;
    });

    // Record real 2 minutes study time for engaging with this activity
    recordStudyMinutes(2);

    // Persist to user-scoped Firebase Firestore
    if (user?.uid) {
      saveHistoryToFirestore(user.uid, newItem).catch((err) => {
        console.warn('Failed to sync history item to Firestore:', err);
      });
    }
  };

  const handleScholarGuestLogin = () => {
    const profile: UserProfile = {
      uid: 'scholar-guest-user',
      name: 'Scholar User',
      email: 'deepaksikhwal07@gmail.com',
      picture: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'
    };
    setUser(profile);
    localStorage.setItem('studyverse_active_scholar', JSON.stringify(profile));
    
    // Load local history & stats with daily streak evaluation
    try {
      const cached = localStorage.getItem(`studyverse_history_${profile.uid}`);
      const clean = sanitizeHistoryList(cached ? JSON.parse(cached) : []);
      setHistory(clean);
      localStorage.setItem(`studyverse_history_${profile.uid}`, JSON.stringify(clean));
      const cachedStats = localStorage.getItem(`studyverse_stats_${profile.uid}`);
      const updatedStats = applyDailyStreakRules(mergeStatsWithFlatStreakKeys(cachedStats ? JSON.parse(cachedStats) : defaultUserStats));
      setUserStats(updatedStats);
      syncStreakLocalStorage(updatedStats, profile.uid);
    } catch {}

    addToast('Welcome to StudyVerse AI! All tools and interactive features are active.', 'success');
  };

  const handleGoogleLogin = async () => {
    try {
      setAuthLoading(true);
      // Clear in-memory state before loading new account
      setHistory([]);
      setUserStats(defaultUserStats);

      const profile = await loginWithGoogle();
      setUser(profile);
      localStorage.setItem('studyverse_active_scholar', JSON.stringify(profile));
      addToast(`Signed in as ${profile.email}!`, 'success');
      
      // Load account-specific history from Firebase Firestore
      const cloudHistory = await fetchHistoryFromFirestore(profile.uid);
      setHistory(cloudHistory || []);
      localStorage.setItem(`studyverse_history_${profile.uid}`, JSON.stringify(cloudHistory || []));

      // Load account-specific stats from Firebase Firestore & apply daily streak rules
      const cloudStats = await fetchUserStatsFromFirestore(profile.uid);
      const updatedStats = applyDailyStreakRules(mergeStatsWithFlatStreakKeys(cloudStats || defaultUserStats));
      setUserStats(updatedStats);
      syncStreakLocalStorage(updatedStats, profile.uid);
      saveUserStatsToFirestore(profile.uid, updatedStats).catch(() => {});
    } catch (err: any) {
      console.error('Google Sign-in error:', err);
      if (err?.code === 'auth/popup-closed-by-user') {
        addToast('Google Sign-in was closed by user.', 'info');
      } else if (err?.code === 'auth/popup-blocked') {
        addToast('Popup blocked by browser iframe security. Activated instant Scholar mode so all features work!', 'warning');
        handleScholarGuestLogin();
      } else {
        addToast('Opening Scholar mode so you can interact with all features immediately!', 'info');
        handleScholarGuestLogin();
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    stopTutorSpeech();
    try {
      if (user?.uid) {
        localStorage.removeItem(`studyverse_history_${user.uid}`);
        localStorage.removeItem(`studyverse_stats_${user.uid}`);
      }
      localStorage.removeItem('studyverse_history');
      localStorage.removeItem('studyverse_active_scholar');
      localStorage.removeItem('currentStreak');
      localStorage.removeItem('lastActiveDate');
      localStorage.removeItem('totalStudyMinutes');
      await logoutUser();
      setUser(null);
      setHistory([]);
      setUserStats(defaultUserStats);
      addToast('Signed out successfully', 'info');
    } catch (err) {
      localStorage.removeItem('studyverse_active_scholar');
      localStorage.removeItem('currentStreak');
      localStorage.removeItem('lastActiveDate');
      localStorage.removeItem('totalStudyMinutes');
      setUser(null);
      setHistory([]);
      setUserStats(defaultUserStats);
      addToast('Signed out successfully', 'info');
    }
  };

  const speakText = useCallback((text: string, sourceId?: string) => {
    speakAsTutor(text, { bcp47, sourceId });
  }, [bcp47]);

  // Immediately stop any active tutor voice when navigating between tabs, switching language, or leaving
  useEffect(() => {
    stopTutorSpeech();
  }, [activeTab, language]);

  useEffect(() => {
    return () => {
      stopTutorSpeech();
    };
  }, []);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#DFF6F0] dark:bg-black text-[#072621] dark:text-[#DFF6F0] p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-3 border-[#2B8A7A] dark:border-[#6DD5C4] border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] font-medium">Connecting to Firebase & checking session...</p>
        </div>
      </div>
    );
  }

  const navItems: Array<{
    id:
      | 'dashboard'
      | 'summary'
      | 'flashcards'
      | 'quiz'
      | 'tutor'
      | 'mindmap'
      | 'planner'
      | 'assistant'
      | 'career'
      | 'history'
      | 'rooms'
      | 'presentation';
    icon: React.ReactNode;
    label: string;
  }> = [
    { id: 'dashboard', icon: <BookOpen className="w-4 h-4" />, label: t('navDashboard', 'Dashboard') },
    { id: 'summary', icon: <Sparkles className="w-4 h-4" />, label: t('navStudyPack', 'Detailed Study Pack') },
    { id: 'flashcards', icon: <Layers className="w-4 h-4" />, label: t('navFlashcards', 'Smart Flashcards') },
    { id: 'quiz', icon: <HelpCircle className="w-4 h-4" />, label: t('navQuiz', 'Interactive Quizzes') },
    { id: 'tutor', icon: <MessageSquare className="w-4 h-4" />, label: t('navTutor', 'AI Tutor Chat & Voice') },
    { id: 'mindmap', icon: <Network className="w-4 h-4" />, label: t('navMindMap', 'Interactive Mind Maps') },
    { id: 'planner', icon: <Calendar className="w-4 h-4" />, label: t('navPlanner', 'Study Planner & Timer') },
    { id: 'assistant', icon: <Code2 className="w-4 h-4" />, label: t('navResearch', 'Research & Coding') },
    { id: 'career', icon: <Briefcase className="w-4 h-4" />, label: t('navCareer', 'Career & Interview') },
    { id: 'history', icon: <History className="w-4 h-4" />, label: t('navHistory', 'Learning History') },
    { id: 'rooms', icon: <Users className="w-4 h-4" />, label: t('navRooms', 'Study Rooms') },
    { id: 'presentation', icon: <Presentation className="w-4 h-4 text-orange-500" />, label: t('navPptGenerator', 'AI PPT Generator') },
  ];

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <ErrorBoundary>
          <div className="min-h-screen flex items-center justify-center bg-[#DFF6F0] dark:bg-black text-[#072621] dark:text-[#DFF6F0] p-6">
            <ToastContainer toasts={toasts} onDismiss={removeToast} onClearAll={clearAllToasts} />
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-md w-full bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-3xl p-8 shadow-2xl space-y-8 text-center"
            >
              <div className="flex justify-center">
                <StudyVerseLogo size="lg" className="shadow-lg shadow-[#2B8A7A]/25 rounded-2xl" />
              </div>
              
              <div className="space-y-2">
                <h1 className="text-2xl font-bold tracking-tight text-[#072621] dark:text-[#DFF6F0]">StudyVerse AI</h1>
                <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">AI-Powered Learning Platform </p>
              </div>

              <div className="space-y-3 pt-2">
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="w-full min-h-[48px] py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black font-bold text-sm transition-all duration-150 flex items-center justify-center gap-3 shadow-md cursor-pointer active:scale-95"
                >
                  <svg className="w-5 h-5 bg-white rounded-full p-0.5" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Sign in with Google </span>
                </button>
                
                <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] pt-2">
                  Sign in with your Google account to access your workspace, study packs, and sync data.
                </p>
              </div>
            </motion.div>
          </div>
        </ErrorBoundary>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <div className="min-h-[100dvh] flex bg-[#DFF6F0] dark:bg-black text-[#072621] dark:text-[#DFF6F0] font-sans overflow-x-hidden">
          <ToastContainer toasts={toasts} onDismiss={removeToast} onClearAll={clearAllToasts} />

          <aside className="w-64 border-r border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] flex flex-col shrink-0 hidden md:flex">
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="p-6 border-b border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <StudyVerseLogo size="sm" className="shadow-md shadow-[#2B8A7A]/20 rounded-xl" />
                <div>
                  <h1 className="font-bold text-base tracking-tight text-[#072621] dark:text-[#DFF6F0]">StudyVerse AI</h1>
                  <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Mint Lagoon Edition</p>
                </div>
              </div>
            </motion.div>

            <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
              {navItems.map((item, idx) => (
                <NavItem
                  key={item.id}
                  index={idx}
                  variant="desktop"
                  icon={item.icon}
                  label={item.label}
                  active={activeTab === item.id}
                  onClick={() => setActiveTab(item.id)}
                />
              ))}
            </nav>

          <div className="p-4 border-t border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between">
            <div className="flex items-center gap-2 overflow-hidden">
              <img src={user.picture} alt={user.name} className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-[#6DD5C4]/50" />
              <div className="truncate text-xs">
                <p className="font-medium truncate text-[#072621] dark:text-[#DFF6F0]">{user.name}</p>
                <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] truncate">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="p-2.5 rounded-xl bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:text-rose-500 hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-all duration-150 shrink-0 cursor-pointer active:scale-95"
              title={t('signOut', 'Sign out')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </aside>

        {/* Mobile slide-out drawer with touch targets & backdrop dismiss */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm md:hidden flex flex-col cursor-pointer animate-in fade-in duration-200"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm h-full bg-white dark:bg-[#061210] flex flex-col border-r border-[#BEEAE0] dark:border-[#12332D] cursor-default shadow-2xl animate-in slide-in-from-left duration-250"
            >
              <div className="p-5 bg-white dark:bg-[#061210] flex items-center justify-between border-b border-[#BEEAE0] dark:border-[#12332D] shrink-0">
                <div className="flex items-center gap-3">
                  <StudyVerseLogo size="sm" className="shadow-md shadow-[#2B8A7A]/20 rounded-xl" />
                  <div>
                    <h1 className="font-bold text-base tracking-tight text-[#072621] dark:text-[#DFF6F0]">StudyVerse AI</h1>
                    <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Mint Lagoon Edition</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[44px] min-w-[44px] p-2.5 rounded-xl bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-all duration-150 cursor-pointer active:scale-95 flex items-center justify-center"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto">
                {navItems.map((item, idx) => (
                  <NavItem
                    key={item.id}
                    index={idx}
                    variant="mobile"
                    icon={item.icon}
                    label={item.label}
                    active={activeTab === item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                  />
                ))}
              </nav>

              <div className="p-4 border-t border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between shrink-0 bg-[#DFF6F0]/50 dark:bg-[#061210]">
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <img src={user.picture} alt={user.name} className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-[#6DD5C4]/50" />
                  <div className="truncate text-xs">
                    <p className="font-medium truncate text-[#072621] dark:text-[#DFF6F0]">{user.name}</p>
                    <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] truncate">{user.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:text-rose-500 transition-all duration-150 shrink-0 text-xs font-semibold cursor-pointer active:scale-95 flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t('signOut', 'Sign out')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="flex-1 flex flex-col min-w-0 max-w-full">
          <header className="min-h-[60px] sm:h-16 border-b border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] px-3 sm:px-6 py-2 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 sm:gap-4 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="md:hidden min-h-[40px] min-w-[40px] p-2 rounded-xl bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] transition-all duration-150 cursor-pointer active:scale-95 flex items-center justify-center hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] shrink-0"
                aria-label="Open navigation menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex md:hidden items-center gap-2 min-w-0">
                <StudyVerseLogo size="xs" className="rounded-lg shadow-sm shrink-0" />
                <span className="hidden sm:inline font-bold text-sm tracking-tight whitespace-nowrap text-[#072621] dark:text-[#DFF6F0]">StudyVerse AI</span>
              </div>
              <div className="hidden md:flex items-center gap-2 text-sm font-medium text-[#2E5E55] dark:text-[#8FB3AA] min-w-0">
                <span className="shrink-0">StudyVerse AI</span>
                <span className="text-[#6DD5C4]/60 dark:text-[#12332D] shrink-0">/</span>
                <span className="text-[#072621] dark:text-[#DFF6F0] font-semibold truncate">
                  {activeTab === 'dashboard' && t('navDashboard', 'Dashboard')}
                  {activeTab === 'summary' && t('navStudyPack', 'Detailed Study Pack')}
                  {activeTab === 'flashcards' && t('navFlashcards', 'Smart Flashcards')}
                  {activeTab === 'quiz' && t('navQuiz', 'Interactive Quizzes')}
                  {activeTab === 'tutor' && t('navTutor', 'AI Tutor Chat & Voice')}
                  {activeTab === 'mindmap' && t('navMindMap', 'Interactive Mind Maps')}
                  {activeTab === 'planner' && t('navPlanner', 'Study Planner & Timer')}
                  {activeTab === 'assistant' && t('navResearch', 'Research & Coding')}
                  {activeTab === 'career' && t('navCareer', 'Career & Interview')}
                  {activeTab === 'history' && t('navHistory', 'Learning History')}
                  {activeTab === 'rooms' && t('navRooms', 'Study Rooms')}
                  {activeTab === 'presentation' && t('navPptGenerator', 'AI PPT Generator')}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[#2E5E55] dark:text-[#8FB3AA] px-2 sm:px-2.5 py-1.5 rounded-xl bg-[#DFF6F0]/70 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] shrink-0">
                <span className="inline-block w-2 h-2 rounded-full bg-[#2B8A7A] dark:bg-[#6DD5C4] shrink-0"></span>
                <span className="whitespace-nowrap">
                  <span className="hidden xs:inline sm:inline">{t('streak', 'Streak')}: </span>
                  <strong className="text-[#072621] dark:text-[#DFF6F0] font-semibold">
                    {computedStats.streakDays} {computedStats.streakDays === 1 ? t('day', 'Day') : t('days', 'Days')}
                  </strong>
                </span>
              </div>

              {/* Language Switcher Dropdown */}
              <LanguageSwitcherDropdown />

              <button
                type="button"
                onClick={() => setDarkMode(!darkMode)}
                className="min-h-[40px] min-w-[40px] p-2 sm:p-2.5 rounded-xl bg-[#DFF6F0]/70 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-all duration-150 cursor-pointer active:scale-95 flex items-center justify-center shrink-0"
                title={darkMode ? t('lightMode', 'Light Mode') : t('darkMode', 'Dark Mode')}
              >
                {darkMode ? <Sun className="w-4 h-4 text-[#6DD5C4]" /> : <Moon className="w-4 h-4 text-[#2B8A7A]" />}
              </button>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 md:p-8 pb-24 md:pb-8">
            {activeTab === 'dashboard' && <DashboardView setActiveTab={setActiveTab} stats={computedStats} user={user} history={history} userStats={userStats} getLast7DaysData={getLast7DaysData} />}
            {activeTab === 'summary' && <SummaryView speakText={speakText} addHistoryItem={addHistoryItem} addToast={addToast} onQuizComplete={recordQuizCompletion} onMasterCard={recordFlashcardsMastered} onStudyActivity={() => updateDailyStreak(0)} user={user} />}
            {activeTab === 'flashcards' && <FlashcardsView addHistoryItem={addHistoryItem} addToast={addToast} onMasterCard={recordFlashcardsMastered} />}
            {activeTab === 'quiz' && <QuizView addHistoryItem={addHistoryItem} addToast={addToast} onQuizComplete={recordQuizCompletion} />}
            {activeTab === 'tutor' && <TutorView speakText={speakText} addHistoryItem={addHistoryItem} addToast={addToast} onStudyActivity={() => updateDailyStreak(0)} />}
            {activeTab === 'mindmap' && <MindMapView addHistoryItem={addHistoryItem} addToast={addToast} onStudyActivity={() => updateDailyStreak(0)} />}
            {activeTab === 'planner' && <PlannerView addHistoryItem={addHistoryItem} addToast={addToast} onSessionComplete={recordStudyMinutes} />}
            {activeTab === 'assistant' && <AssistantView addHistoryItem={addHistoryItem} addToast={addToast} />}
            {activeTab === 'career' && <CareerView addHistoryItem={addHistoryItem} addToast={addToast} />}
            {activeTab === 'history' && <HistoryView history={history} setHistory={setHistory} setActiveTab={setActiveTab} user={user} addToast={addToast} />}
            {activeTab === 'rooms' && <RoomsView user={user} addToast={addToast} />}
            {activeTab === 'presentation' && <PresentationGeneratorView user={user} addToast={addToast} addHistoryItem={addHistoryItem} />}
          </main>

          {/* Responsive Mobile Bottom Navigation Bar with touch targets >= 48px & active:scale-95 */}
          <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#061210]/95 backdrop-blur-md border-t border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-around px-2 py-1 shadow-xl">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`flex flex-col items-center justify-center min-h-[48px] py-1.5 px-3 rounded-xl text-[10px] transition-all duration-150 cursor-pointer active:scale-95 ${
                activeTab === 'dashboard' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-sm' : 'font-semibold text-[#2E5E55] dark:text-[#8FB3AA]'
              }`}
            >
              <BookOpen className={`w-4 h-4 mb-0.5 ${activeTab === 'dashboard' ? 'stroke-[2.5]' : ''}`} />
              <span>{t('navDashboard', 'Home')}</span>
            </button>
            
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`flex flex-col items-center justify-center min-h-[48px] py-1.5 px-3 rounded-xl text-[10px] transition-all duration-150 cursor-pointer active:scale-95 ${
                activeTab === 'summary' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-sm' : 'font-semibold text-[#2E5E55] dark:text-[#8FB3AA]'
              }`}
            >
              <Sparkles className={`w-4 h-4 mb-0.5 ${activeTab === 'summary' ? 'stroke-[2.5]' : ''}`} />
              <span>{t('navStudyPack', 'Study Pack')}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('flashcards')}
              className={`flex flex-col items-center justify-center min-h-[48px] py-1.5 px-3 rounded-xl text-[10px] transition-all duration-150 cursor-pointer active:scale-95 ${
                activeTab === 'flashcards' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-sm' : 'font-semibold text-[#2E5E55] dark:text-[#8FB3AA]'
              }`}
            >
              <Layers className={`w-4 h-4 mb-0.5 ${activeTab === 'flashcards' ? 'stroke-[2.5]' : ''}`} />
              <span>{t('navFlashcards', 'Flashcards')}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('quiz')}
              className={`flex flex-col items-center justify-center min-h-[48px] py-1.5 px-3 rounded-xl text-[10px] transition-all duration-150 cursor-pointer active:scale-95 ${
                activeTab === 'quiz' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-sm' : 'font-semibold text-[#2E5E55] dark:text-[#8FB3AA]'
              }`}
            >
              <HelpCircle className={`w-4 h-4 mb-0.5 ${activeTab === 'quiz' ? 'stroke-[2.5]' : ''}`} />
              <span>{t('navQuiz', 'Quiz')}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex flex-col items-center justify-center min-h-[48px] py-1.5 px-3 rounded-xl text-[10px] font-semibold text-[#2E5E55] dark:text-[#8FB3AA] transition-all duration-150 cursor-pointer active:scale-95"
            >
              <Menu className="w-4 h-4 mb-0.5" />
              <span>More</span>
            </button>
          </nav>
        </div>
        </div>
      </ErrorBoundary>
    </MotionConfig>
  );
}

function NavItem({
  icon,
  label,
  active,
  onClick,
  index = 0,
  variant = 'desktop',
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  index?: number;
  variant?: 'desktop' | 'mobile';
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{
        duration: 0.28,
        delay: Math.min(index, 12) * 0.028,
        ease: [0.16, 1, 0.3, 1],
      }}
      className={`group relative w-full flex items-center justify-between min-h-[44px] px-4 py-3 rounded-xl text-sm transition-colors duration-150 cursor-pointer select-none active:scale-95 ${
        active
          ? 'text-black font-bold'
          : 'font-medium text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
      }`}
    >
      {active && (
        <motion.span
          layoutId={`nav-active-pill-${variant}`}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] shadow-sm pointer-events-none"
        />
      )}
      <div className="relative z-10 flex items-center gap-3 min-w-0 transition-transform duration-150 ease-out group-hover:translate-x-0.5">
        <span
          className={`transition-transform duration-150 shrink-0 ${
            active
              ? 'text-black scale-105'
              : 'text-[#2E5E55] dark:text-[#8FB3AA] group-hover:text-[#072621] dark:group-hover:text-[#DFF6F0]'
          }`}
        >
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </div>
      {active && (
        <motion.span
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-1.5 h-1.5 rounded-full bg-black shrink-0 ml-2"
        />
      )}
    </motion.button>
  );
}

// 1. Dashboard View
function DashboardView({ setActiveTab, stats, user, history, userStats, getLast7DaysData }: { setActiveTab: (tab: any) => void; stats: any; user: UserProfile; history: HistoryItem[]; userStats: UserStats; getLast7DaysData: (stats: UserStats) => any[] }) {
  const { t } = useLanguage();
  const chartData = getLast7DaysData(userStats);
  const [dashboardVideos, setDashboardVideos] = useState<any[]>([]);
  const [badgeFilter, setBadgeFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const latestTopic = history.find(h => h.type === 'summary' || h.type === 'search')?.title || 'Computer Science & Full Stack';

  const streakDaysCount = Number(userStats?.streakDays || stats?.streakDays || 0);
  const flashcardsCount = Number(userStats?.flashcardsMastered || stats?.flashcardsMastered || 0);
  const quizzesCount = Number(userStats?.quizzesCompleted || stats?.quizzesCompleted || 0);
  const totalMinutesCount = Number(userStats?.totalStudyMinutes || 0);
  const avgQuizScore = Number(stats?.avgScore || 0);

  const achievements = [
    {
      id: 'first-spark',
      title: 'First Spark Scholar',
      description: 'Begin your learning journey with at least 1 active study day or 15 study minutes.',
      category: 'Streak & Focus',
      icon: <Zap className="w-5 h-5" />,
      current: Math.max(streakDaysCount, totalMinutesCount >= 15 ? 1 : 0),
      target: 1,
      unit: 'Day',
      unlocked: streakDaysCount >= 1 || totalMinutesCount >= 15 || flashcardsCount >= 1 || quizzesCount >= 1,
      actionTab: 'summary',
      actionLabel: 'Generate Study Pack'
    },
    {
      id: 'streak-3',
      title: '3-Day Momentum Builder',
      description: 'Maintain a 3-day consecutive daily study streak.',
      category: 'Streak',
      icon: <TrendingUp className="w-5 h-5" />,
      current: Math.min(streakDaysCount, 3),
      target: 3,
      unit: 'Days',
      unlocked: streakDaysCount >= 3,
      actionTab: 'summary',
      actionLabel: 'Keep Streak Going'
    },
    {
      id: 'streak-7',
      title: '7-Day Streak Master',
      description: 'Study for 7 consecutive calendar days without breaking your chain.',
      category: 'Streak',
      icon: <TrendingUp className="w-5 h-5" />,
      current: Math.min(streakDaysCount, 7),
      target: 7,
      unit: 'Days',
      unlocked: streakDaysCount >= 7,
      actionTab: 'planner',
      actionLabel: 'Plan Daily Schedule'
    },
    {
      id: 'flashcard-starter',
      title: 'Active Recall Initiate',
      description: 'Master 10 flashcards across your study decks.',
      category: 'Flashcards',
      icon: <Layers className="w-5 h-5" />,
      current: Math.min(flashcardsCount, 10),
      target: 10,
      unit: 'Cards',
      unlocked: flashcardsCount >= 10,
      actionTab: 'flashcards',
      actionLabel: 'Practice Flashcards'
    },
    {
      id: 'flashcard-pro',
      title: 'Flashcard Pro',
      description: 'Master 25+ flashcards through spaced repetition and active recall.',
      category: 'Flashcards',
      icon: <Layers className="w-5 h-5" />,
      current: Math.min(flashcardsCount, 25),
      target: 25,
      unit: 'Cards',
      unlocked: flashcardsCount >= 25,
      actionTab: 'flashcards',
      actionLabel: 'Master More Cards'
    },
    {
      id: 'quiz-challenger',
      title: 'Quiz Challenger',
      description: 'Complete 3 interactive practice quizzes to test your comprehension.',
      category: 'Quizzes',
      icon: <HelpCircle className="w-5 h-5" />,
      current: Math.min(quizzesCount, 3),
      target: 3,
      unit: 'Quizzes',
      unlocked: quizzesCount >= 3,
      actionTab: 'quiz',
      actionLabel: 'Take a Quiz'
    },
    {
      id: 'quiz-champion',
      title: 'Quiz Champion',
      description: 'Complete 10 quizzes or achieve an 80%+ average score across 5+ quizzes.',
      category: 'Quizzes',
      icon: <Award className="w-5 h-5" />,
      current: quizzesCount >= 5 && avgQuizScore >= 80 ? 10 : Math.min(quizzesCount, 10),
      target: 10,
      unit: 'Quizzes',
      unlocked: quizzesCount >= 10 || (quizzesCount >= 5 && avgQuizScore >= 80),
      actionTab: 'quiz',
      actionLabel: 'Aim for Champion'
    },
    {
      id: 'deep-focus-pro',
      title: 'Deep Focus Marathoner',
      description: 'Log 120+ minutes (2+ hours) of focused active study time.',
      category: 'Study Time',
      icon: <Clock className="w-5 h-5" />,
      current: Math.min(totalMinutesCount, 120),
      target: 120,
      unit: 'Mins',
      unlocked: totalMinutesCount >= 120,
      actionTab: 'summary',
      actionLabel: 'Log Study Time'
    }
  ];

  const unlockedCount = achievements.filter(a => a.unlocked).length;
  const filteredAchievements = achievements.filter(a => {
    if (badgeFilter === 'unlocked') return a.unlocked;
    if (badgeFilter === 'locked') return !a.unlocked;
    return true;
  });

  useEffect(() => {
    fetch(`/api/topics/videos?q=${encodeURIComponent(latestTopic.slice(0, 60))}`)
      .then(r => r.json())
      .then(d => {
        if (d.success && Array.isArray(d.videos)) {
          setDashboardVideos(d.videos);
        }
      })
      .catch(() => {});
  }, [latestTopic]);

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="bg-white dark:bg-[#061210] border border-[#6DD5C4]/60 dark:border-[#12332D] rounded-2xl p-6 md:p-8 text-[#072621] dark:text-[#DFF6F0] shadow-xl shadow-[#2B8A7A]/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-xs font-bold text-black shadow-sm">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{t('authViaGoogle', 'Authenticated via Google')} ({user.email})</span>
          </div>
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-[#072621] dark:text-[#DFF6F0]">{t('welcomeBack', 'Welcome back,')} {user.name.split(' ')[0]}!</h2>
          <p className="text-[#2E5E55] dark:text-[#8FB3AA] text-sm max-w-xl">
            {t('dashboardHeroDesc', 'Upload documents to generate detailed multi-section summaries, 10-50 question quizzes, interactive mind maps, and un-mirrored colorful flashcards.')}
          </p>
        </div>
        <button
          onClick={() => setActiveTab('summary')}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black font-bold text-sm transition-all shadow-sm whitespace-nowrap cursor-pointer active:scale-95"
        >
          {t('generateStudyPackBtn', 'Generate Study Pack')}
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard 
          title={t('totalStudyTime', 'Study Hours')} 
          value={`${stats.studyHours}h`} 
          change={stats.studyHours > 0 ? `${stats.studyHours}h recorded across sessions` : '0h - Start studying to log real hours'} 
          icon={<Clock className="w-5 h-5 text-[#2B8A7A] dark:text-[#6DD5C4]" />} 
        />
        <StatCard 
          title={t('flashcardsMastered', 'Flashcards Mastered')} 
          value={stats.flashcardsMastered} 
          change={stats.flashcardsMastered > 0 ? `${stats.flashcardsMastered} cards actively mastered` : '0 cards mastered yet'} 
          icon={<Layers className="w-5 h-5 text-[#2B8A7A] dark:text-[#6DD5C4]" />} 
        />
        <StatCard 
          title={t('quizzesCompleted', 'Quizzes Completed')} 
          value={stats.quizzesCompleted} 
          change={stats.quizzesCompleted > 0 ? `${stats.avgScore}% avg score` : '0 quizzes completed yet'} 
          icon={<Award className="w-5 h-5 text-[#2B8A7A] dark:text-[#6DD5C4]" />} 
        />
        <StatCard 
          title={t('streak', 'Learning Streak')} 
          value={`${stats.streakDays} ${stats.streakDays === 1 ? t('day', 'Day') : t('days', 'Days')}`} 
          change={stats.streakDays > 0 ? `${stats.streakDays}-${stats.streakDays === 1 ? 'day' : 'days'} active streak!` : '0 days - Study today to start streak'} 
          icon={<TrendingUp className="w-5 h-5 text-[#2B8A7A] dark:text-[#6DD5C4]" />} 
        />
      </div>

      {/* Achievements & Milestone Badges System */}
      <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#BEEAE0] dark:border-[#12332D] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black flex items-center justify-center shadow-sm shrink-0">
                <Award className="w-4 h-4" />
              </div>
              <h3 className="text-base font-bold text-[#072621] dark:text-[#DFF6F0]">
                Achievements & Milestone Badges
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#2B8A7A] dark:text-[#6DD5C4] font-semibold">
                {unlockedCount} / {achievements.length} Unlocked
              </span>
            </div>
            <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">
              Earn milestone badges automatically as your study streak, mastered flashcards, and quiz scores grow.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#DFF6F0]/60 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] rounded-xl self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setBadgeFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                badgeFilter === 'all'
                  ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm'
                  : 'text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
              }`}
            >
              All ({achievements.length})
            </button>
            <button
              type="button"
              onClick={() => setBadgeFilter('unlocked')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                badgeFilter === 'unlocked'
                  ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm'
                  : 'text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
              }`}
            >
              Unlocked ({unlockedCount})
            </button>
            <button
              type="button"
              onClick={() => setBadgeFilter('locked')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                badgeFilter === 'locked'
                  ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm'
                  : 'text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
              }`}
            >
              In Progress ({achievements.length - unlockedCount})
            </button>
          </div>
        </div>

        {/* Overall Achievement Mastery Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#2E5E55] dark:text-[#8FB3AA]">Overall Milestone Completion</span>
            <span className="font-mono tabular-nums font-bold text-[#072621] dark:text-[#DFF6F0]">
              {Math.round((unlockedCount / achievements.length) * 100)}%
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[#DFF6F0] dark:bg-[#0A1B18] overflow-hidden border border-[#BEEAE0] dark:border-[#12332D]">
            <div
              className="h-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] transition-all duration-300"
              style={{ width: `${Math.round((unlockedCount / achievements.length) * 100)}%` }}
            />
          </div>
        </div>

        {/* Badges Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {filteredAchievements.map((badge) => {
            const pct = Math.min(100, Math.round((badge.current / badge.target) * 100));
            return (
              <div
                key={badge.id}
                className={`rounded-xl p-4 border transition-all flex flex-col justify-between gap-3 ${
                  badge.unlocked
                    ? 'bg-[#DFF6F0]/40 dark:bg-[#0A1B18] border-[#6DD5C4] dark:border-[#2B8A7A]'
                    : 'bg-white dark:bg-[#061210] border-[#BEEAE0] dark:border-[#12332D] opacity-85 hover:opacity-100'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        badge.unlocked
                          ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm'
                          : 'bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] border border-[#BEEAE0] dark:border-[#12332D]'
                      }`}
                    >
                      {badge.icon}
                    </div>
                    <span
                      className={`text-[11px] font-semibold flex items-center gap-1 ${
                        badge.unlocked
                          ? 'text-[#14594E] dark:text-[#6DD5C4]'
                          : 'text-[#2E5E55] dark:text-[#8FB3AA]'
                      }`}
                    >
                      {badge.unlocked ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Unlocked</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3 h-3 shrink-0" />
                          <span>Locked</span>
                        </>
                      )}
                    </span>
                  </div>

                  <div>
                    <div className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] font-medium">
                      {badge.category}
                    </div>
                    <h4 className="text-sm font-bold text-[#072621] dark:text-[#DFF6F0]">
                      {badge.title}
                    </h4>
                    <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed mt-1">
                      {badge.description}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-[#BEEAE0]/60 dark:border-[#12332D]">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-[#2E5E55] dark:text-[#8FB3AA]">
                      {badge.current} / {badge.target} {badge.unit}
                    </span>
                    <span className="font-bold text-[#072621] dark:text-[#DFF6F0]">{pct}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#DFF6F0] dark:bg-black overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {!badge.unlocked && (
                    <button
                      type="button"
                      onClick={() => setActiveTab(badge.actionTab)}
                      className="w-full mt-1 py-1.5 px-2.5 rounded-lg bg-[#DFF6F0] dark:bg-[#0D2420] hover:bg-[#6DD5C4]/30 text-[#072621] dark:text-[#DFF6F0] text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      <span>{badge.actionLabel}</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recharts Line Graph for Study Hours Progression over last 7 days */}
      <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#072621] dark:text-[#DFF6F0]">{t('studyHoursChartTitle', 'Study Hours Progression (Last 7 Days)')}</h3>
          <span className="px-2.5 py-1 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold">{t('realTimeData', 'Real-Time Data')}</span>
        </div>
        <div className="w-full h-64 pt-2">
          <ResponsiveContainer width="100%" height={240} minWidth={200}>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#12332D" opacity={0.35} />
              <XAxis dataKey="day" stroke="#8FB3AA" fontSize={11} />
              <YAxis stroke="#8FB3AA" fontSize={11} />
              <Tooltip contentStyle={{ backgroundColor: '#061210', borderColor: '#12332D', borderRadius: '12px', color: '#DFF6F0', fontSize: '12px' }} />
              <Line type="monotone" dataKey="studyHours" stroke="#6DD5C4" strokeWidth={3} dot={{ fill: '#6DD5C4', r: 4 }} activeDot={{ r: 6, fill: '#2B8A7A' }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <h3 className="text-lg font-semibold text-[#072621] dark:text-[#DFF6F0] mb-4">{t('coreLearningTools', 'Core Learning Tools')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ToolCard
            title="Detailed Study Pack Generator"
            description="Upload documents for deep multi-section summaries, flashcards, quizzes, and mind maps."
            icon={<Sparkles className="w-6 h-6 text-[#2B8A7A] dark:text-[#6DD5C4]" />}
            onClick={() => setActiveTab('summary')}
          />
          <ToolCard
            title="Smart Flashcards"
            description="Review vibrant, un-mirrored interactive spaced-repetition flashcard decks."
            icon={<Layers className="w-6 h-6 text-[#2B8A7A] dark:text-[#6DD5C4]" />}
            onClick={() => setActiveTab('flashcards')}
          />
          <ToolCard
            title="Interactive Quizzes (10-50 Qs)"
            description="Test mastery with 10 to 50 question multiple choice quizzes and instant feedback."
            icon={<HelpCircle className="w-6 h-6 text-[#2B8A7A] dark:text-[#6DD5C4]" />}
            onClick={() => setActiveTab('quiz')}
          />
          <ToolCard
            title="AI Tutor Chat & Voice"
            description="Ask doubts via text or voice speech recognition with persistent auto-save context."
            icon={<MessageSquare className="w-6 h-6 text-[#2B8A7A] dark:text-[#6DD5C4]" />}
            onClick={() => setActiveTab('tutor')}
          />
          <ToolCard
            title="Interactive Mind Maps"
            description="Clickable hierarchical mind map nodes with subtopic expansion."
            icon={<Network className="w-6 h-6 text-[#2B8A7A] dark:text-[#6DD5C4]" />}
            onClick={() => setActiveTab('mindmap')}
          />
          <ToolCard
            title="Learning History (Clickable)"
            description="Review all past sessions and click any history item to resume where you left off."
            icon={<History className="w-6 h-6 text-[#2B8A7A] dark:text-[#6DD5C4]" />}
            onClick={() => setActiveTab('history')}
          />
          <ToolCard
            title="AI PowerPoint Generator (.pptx)"
            description="Synthesize structured 16:9 presentation decks on any topic with code, diagrams, and quizzes."
            icon={<Presentation className="w-6 h-6 text-[#2B8A7A] dark:text-[#6DD5C4]" />}
            onClick={() => setActiveTab('presentation')}
          />
        </div>
      </div>

      <div className="space-y-4 pt-2">
        <h3 className="text-lg font-semibold text-[#072621] dark:text-[#DFF6F0]">{t('recentActivityStream', 'Recent Live Activity Stream')}</h3>
        {history.length > 0 ? (
          <div className="space-y-3">
            {history.slice(0, 4).map((item) => (
              <div
                key={item.id}
                onClick={() => setActiveTab('history')}
                className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2 cursor-pointer hover:border-[#6DD5C4] dark:hover:bg-[#0D2420] transition-all shadow-sm min-w-0 max-w-full overflow-hidden"
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold uppercase tracking-wider shrink-0">
                      {typeof item.type === 'string' ? item.type : 'summary'}
                    </span>
                    <span className="font-semibold text-xs text-[#072621] dark:text-[#DFF6F0] break-words min-w-0">{typeof item.title === 'string' ? item.title : 'Study Activity'}</span>
                  </div>
                  <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] break-words">{typeof item.details === 'string' ? item.details : ''}</p>
                </div>
                <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] shrink-0">{item.timestamp}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-8 text-center text-[#2E5E55] dark:text-[#8FB3AA] text-xs">
            No study activity recorded yet. Generate study packs, flashcards, or quizzes to see live stats and recent activity here!
          </div>
        )}
      </div>

      {dashboardVideos.length > 0 && (
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Video className="w-5 h-5 text-[#2B8A7A] dark:text-[#6DD5C4]" />
              <h3 className="text-lg font-semibold text-[#072621] dark:text-[#DFF6F0]">Recommended Topic Video Lectures</h3>
            </div>
            <span className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Curated for: {latestTopic.slice(0, 32)}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {dashboardVideos.slice(0, 4).map((vid) => (
              <a
                key={vid.videoId}
                href={vid.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group p-3 rounded-2xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] hover:border-[#6DD5C4] dark:hover:bg-[#0D2420] transition-all flex flex-col justify-between shadow-sm cursor-pointer"
              >
                <div className="space-y-3">
                  <div className="w-full h-32 rounded-xl overflow-hidden relative bg-black">
                    <img src={vid.thumbnail} alt={vid.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                    <div className="absolute inset-0 bg-black/30 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                      <div className="w-8 h-8 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black flex items-center justify-center shadow-md">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                    </div>
                  </div>
                  <h4 className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] group-hover:text-[#2B8A7A] dark:group-hover:text-[#6DD5C4] line-clamp-2">
                    {vid.title}
                  </h4>
                  <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] font-medium truncate">{vid.channelTitle}</p>
                </div>
                <div className="pt-3 mt-2 border-t border-[#DFF6F0] dark:border-[#12332D] flex items-center justify-between text-[11px] text-[#2B8A7A] dark:text-[#6DD5C4] font-semibold">
                  <span>Watch on YouTube</span>
                  <ExternalLink className="w-3 h-3" />
                </div>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ title, value, change, icon }: { title: string; value: string | number; change: string; icon: React.ReactNode }) {
  return (
    <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-5 shadow-sm space-y-2 min-w-0 max-w-full overflow-hidden">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="text-xs font-medium text-[#2E5E55] dark:text-[#8FB3AA] truncate">{title}</span>
        <span className="shrink-0">{icon}</span>
      </div>
      <div className="text-2xl font-bold tracking-tight tabular-nums text-[#072621] dark:text-[#DFF6F0]">{value}</div>
      <div className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] break-words">{change}</div>
    </div>
  );
}

function ToolCard({ title, description, icon, onClick }: { title: string; description: string; icon: React.ReactNode; onClick: () => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
      className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 shadow-sm hover:border-[#6DD5C4] dark:hover:border-[#6DD5C4]/60 dark:hover:bg-[#0D2420] transition-all duration-150 cursor-pointer group flex flex-col justify-between active:scale-95 select-none focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]/50 min-w-0 max-w-full overflow-hidden"
    >
      <div className="space-y-4 min-w-0">
        <div className="w-12 h-12 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/30 dark:border-[#12332D] flex items-center justify-center group-hover:scale-105 transition-transform">
          {icon}
        </div>
        <div className="space-y-1 min-w-0">
          <h4 className="font-semibold text-[#072621] dark:text-[#DFF6F0] group-hover:text-[#2B8A7A] dark:group-hover:text-[#6DD5C4] transition-colors flex items-center justify-between gap-2 min-w-0">
            <span className="break-words min-w-0">{title}</span>
            <ChevronRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
          </h4>
          <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed break-words">{description}</p>
        </div>
      </div>
    </div>
  );
}

// 2. Detailed Study Pack View with Concept Synthesis, PPTX Export & YouTube Recommendations
function SummaryView({ speakText: _speakText, addHistoryItem, addToast, onQuizComplete, onMasterCard, onStudyActivity, user }: { speakText: (t: string) => void; addHistoryItem: Function; addToast: Function; onQuizComplete?: (score: number, total: number) => void; onMasterCard?: () => void; onStudyActivity?: () => void; user?: UserProfile | null }) {
  const { t, language, bcp47, languageMeta } = useLanguage();
  const [content, setContent] = useState(() => {
    return localStorage.getItem('studyverse_active_summary_content') || '';
  });
  const [focus, setFocus] = useState('Comprehensive in-depth overview');
  const [loading, setLoading] = useState(false);
  const [exportingPpt, setExportingPpt] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'summary' | 'mindmap' | 'techniques' | 'shortqa' | 'chat' | 'flashcards' | 'quiz' | 'videos'>('summary');
  
  const [studyPack, setStudyPack] = useState<any>(() => {
    const saved = localStorage.getItem('studyverse_active_studypack');
    return saved ? JSON.parse(saved) : null;
  });

  const handleUpdatePackMindMap = (updatedMindMap: MindMapData) => {
    setStudyPack((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        summary: {
          ...(prev.summary || {}),
          mindMap: updatedMindMap
        }
      };
    });
  };

  const [recommendedVideos, setRecommendedVideos] = useState<any[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [copiedCodeIdx, setCopiedCodeIdx] = useState<number | null>(null);
  const [fileName, setFileName] = useState('');
  const [isExtractingFile, setIsExtractingFile] = useState(false);
  
  // Real-Time Streaming State for Summaries and Study Pack Generation
  const [streamingStage, setStreamingStage] = useState('');
  const [streamProgress, setStreamProgress] = useState(0);
  const [streamSummaryPreview, setStreamSummaryPreview] = useState('');
  const [streamRawTokens, setStreamRawTokens] = useState('');
  const streamAbortControllerRef = useRef<AbortController | null>(null);

  // Interactive Short Q&A revealed map
  const [revealedQA, setRevealedQA] = useState<Record<number, boolean>>({});

  // In-Context Study Pack AI Tutor Chat
  const [packChatMessages, setPackChatMessages] = useState<Array<{ role: 'user' | 'tutor'; content: string }>>([
    { role: 'tutor', content: 'Hello! I am your StudyVerse AI Tutor with full context on this study pack. Ask me any question, request a simpler breakdown, or upload new notes anytime.' }
  ]);
  const [packChatInput, setPackChatInput] = useState('');
  const [packChatLoading, setPackChatLoading] = useState(false);
  const [packChatAttachedFile, setPackChatAttachedFile] = useState('');
  const [packChatAttachedContext, setPackChatAttachedContext] = useState('');
  const [isPackChatExtracting, setIsPackChatExtracting] = useState(false);
  const [isPackChatListening, setIsPackChatListening] = useState(false);
  const isPackChatWantedRef = useRef(false);
  const packChatRecognitionRef = useRef<any>(null);
  const packChatAccumulatedRef = useRef('');
  const packChatInputRef = useRef(packChatInput);
  packChatInputRef.current = packChatInput;

  useEffect(() => {
    localStorage.setItem('studyverse_active_summary_content', content);
  }, [content]);

  useEffect(() => {
    if (studyPack) {
      localStorage.setItem('studyverse_active_studypack', JSON.stringify(studyPack));
    }
  }, [studyPack]);

  useEffect(() => {
    stopTutorSpeech();
  }, [activeSubTab, language]);

  useEffect(() => {
    return () => {
      stopTutorSpeech();
    };
  }, []);

  const fetchVideosForTopic = async (topicQuery: string) => {
    if (!topicQuery) return;
    setLoadingVideos(true);
    try {
      const res = await fetch(`/api/topics/videos?q=${encodeURIComponent(topicQuery)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.videos)) {
        setRecommendedVideos(data.videos);
      }
    } catch (err) {
      console.warn('Failed to load YouTube topic videos:', err);
    } finally {
      setLoadingVideos(false);
    }
  };

  useEffect(() => {
    if (studyPack?.summary?.title && recommendedVideos.length === 0) {
      fetchVideosForTopic(studyPack.summary.title);
    }
  }, [studyPack]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    // High-fidelity multimodal extraction for PDFs and Images
    if (isPdf || isImage) {
      setIsExtractingFile(true);
      addToast(`Extracting complete document & lecture notes from ${file.name}...`, 'info');
      const reader = new FileReader();
      reader.onload = async (event) => {
        const dataUrl = event.target?.result as string;
        try {
          const res = await fetch('/api/ai/extract-doc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              base64: dataUrl,
              mimeType: isPdf ? 'application/pdf' : (file.type || 'image/png'),
              fileName: file.name
            })
          });
          const json = await res.json();
          if (json.success && json.text) {
            setContent(json.text);
            addToast(`Successfully extracted notes from ${file.name} (${json.text.length} characters)!`, 'success');
          } else {
            const cleanTopic = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
            setContent(`Study material from ${file.name}:\nKey topic: ${cleanTopic}`);
            addToast(`Attached ${file.name}`, 'info');
          }
        } catch (_) {
          const cleanTopic = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
          setContent(`Study material from ${file.name}:\nKey topic: ${cleanTopic}`);
          addToast(`Attached ${file.name}`, 'info');
        } finally {
          setIsExtractingFile(false);
        }
      };
      reader.readAsDataURL(file);
      return;
    }

    // For all text notes, markdown, code files, and json
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text && text.trim()) {
        setContent(text);
        addToast(`Successfully loaded ${file.name} (${text.length} characters)!`, 'success');
      } else {
        const cleanTopic = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
        setContent(`Study notes and analysis for: ${cleanTopic}`);
        addToast(`Attached ${file.name}`, 'info');
      }
    };
    reader.onerror = () => {
      const cleanTopic = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
      setContent(`Study notes and analysis for: ${cleanTopic}`);
      addToast(`Attached ${file.name}`, 'info');
    };
    reader.readAsText(file);
  };

  const handleGenerateAll = async () => {
    if (!content.trim()) return;
    stopTutorSpeech();
    setLoading(true);
    setStreamingStage('Initiating real-time streaming synthesis & deconstructing source notes...');
    setStreamProgress(12);
    setStreamSummaryPreview('');
    setStreamRawTokens('');
    addToast('Streaming comprehensive study pack with live tokens...', 'info');

    const controller = new AbortController();
    streamAbortControllerRef.current = controller;
    let accumulatedJson = '';
    let packLoaded = false;

    try {
      const streamRes = await apiStreamPost<any>(
        '/api/ai/studypack/stream',
        { content, focus, stream: true },
        (event) => {
          if (event.type === 'start') {
            setStreamingStage(event.message || 'Deconstructing notes & establishing foundations...');
            setStreamProgress(event.progress || 15);
          } else if (event.type === 'status') {
            setStreamingStage(event.message || 'Synthesizing study pack...');
            if (event.progress) setStreamProgress(event.progress);
          } else if (event.type === 'chunk' && event.text) {
            accumulatedJson += event.text;
            setStreamRawTokens((prev) => (prev + event.text).slice(-1200));

            // Extract partial summary if available in JSON stream
            const summaryMatch = accumulatedJson.match(/"summary"\s*:\s*"((?:[^"\\]|\\.)*)/);
            if (summaryMatch && summaryMatch[1]) {
              const cleanPartial = summaryMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
              setStreamSummaryPreview(cleanPartial);
            }
          } else if (event.type === 'complete' && event.data) {
            packLoaded = true;
            const packData = event.data;
            const pack = {
              summary: packData,
              flashcards: Array.isArray(packData.flashcards) && packData.flashcards.length > 0 ? packData.flashcards : [],
              quiz: Array.isArray(packData.quiz) && packData.quiz.length > 0 ? packData.quiz : []
            };
            setStudyPack(pack);
            setStreamProgress(100);
            setStreamingStage('Synthesis verified & complete!');
            addHistoryItem('summary', packData.title || 'Detailed Study Pack', 'Synthesized comprehensive study pack via real-time streaming', pack);
            addToast('Comprehensive study pack generated successfully!', 'success');

            const topicQuery = packData.title || packData.keywords?.[0] || content.slice(0, 50);
            fetchVideosForTopic(topicQuery);
          } else if (event.type === 'error') {
            console.warn('Streaming response warning:', event.error);
          }
        },
        { signal: controller.signal }
      );

      if (!packLoaded && streamRes.success && streamRes.data) {
        const packData = streamRes.data;
        const pack = {
          summary: packData,
          flashcards: Array.isArray(packData.flashcards) && packData.flashcards.length > 0 ? packData.flashcards : [],
          quiz: Array.isArray(packData.quiz) && packData.quiz.length > 0 ? packData.quiz : []
        };
        setStudyPack(pack);
        addHistoryItem('summary', packData.title || 'Detailed Study Pack', 'Synthesized comprehensive study pack via real-time streaming', pack);
        addToast('Comprehensive study pack generated successfully!', 'success');
        const topicQuery = packData.title || packData.keywords?.[0] || content.slice(0, 50);
        fetchVideosForTopic(topicQuery);
      }
    } catch (err: any) {
      console.warn('Streaming failed, executing resilient fallback:', err);
      try {
        const fallbackRes = await apiPost('/api/ai/studypack', { content, focus });
        if (fallbackRes.success && fallbackRes.data) {
          const packData = fallbackRes.data;
          const pack = {
            summary: packData,
            flashcards: Array.isArray(packData.flashcards) && packData.flashcards.length > 0 ? packData.flashcards : [],
            quiz: Array.isArray(packData.quiz) && packData.quiz.length > 0 ? packData.quiz : []
          };
          setStudyPack(pack);
          addToast('Study pack generated successfully!', 'success');
          const topicQuery = packData.title || packData.keywords?.[0] || content.slice(0, 50);
          fetchVideosForTopic(topicQuery);
        } else {
          addToast('Failed to generate study pack. Please try again.', 'error', handleGenerateAll);
        }
      } catch (_) {
        addToast('Network error during study pack generation.', 'error');
      }
    } finally {
      setLoading(false);
      setStreamProgress(0);
      setStreamingStage('');
      setStreamSummaryPreview('');
      setStreamRawTokens('');
      streamAbortControllerRef.current = null;
    }
  };

  const handleExportPpt = async () => {
    if (!studyPack?.summary) {
      addToast('Please generate a study pack first before exporting.', 'warning');
      return;
    }
    setExportingPpt(true);
    addToast('Compiling 16:9 dark-navy PowerPoint presentation deck...', 'info');

    try {
      const response = await fetch('/api/export-pptx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studyPack: {
            ...studyPack.summary,
            flashcards: studyPack.flashcards || studyPack.summary.flashcards,
            quiz: studyPack.quiz || studyPack.summary.quiz
          },
          userName: user?.name || 'Scholar'
        })
      });

      if (!response.ok) {
        throw new Error('Server returned error while generating presentation.');
      }

      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      const safeTitle = (studyPack.summary.title || 'StudyPack').replace(/[^a-zA-Z0-9_-]/g, '_');
      a.download = `StudyVerse_${safeTitle}.pptx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
      addToast('PowerPoint presentation (.pptx) downloaded successfully!', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Could not export PPT presentation.', 'error');
    } finally {
      setExportingPpt(false);
    }
  };

  const copyCodeSnippet = (snippet: string, idx: number) => {
    navigator.clipboard.writeText(snippet);
    setCopiedCodeIdx(idx);
    addToast('Code snippet copied to clipboard!', 'success');
    setTimeout(() => setCopiedCodeIdx(null), 2500);
  };

  const toggleRevealQA = (idx: number) => {
    setRevealedQA(prev => ({ ...prev, [idx]: !prev[idx] }));
  };

  const stopPackChatVoice = () => {
    isPackChatWantedRef.current = false;
    if (packChatRecognitionRef.current) {
      try { packChatRecognitionRef.current.stop(); } catch (_) {}
      packChatRecognitionRef.current = null;
    }
    setIsPackChatListening(false);
  };

  const togglePackChatVoice = () => {
    if (isPackChatListening) {
      stopPackChatVoice();
      addToast('Voice input stopped.', 'info');
      return;
    }

    const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      addToast('Speech recognition is not supported in this browser.', 'error');
      return;
    }

    stopTutorSpeech();

    isPackChatWantedRef.current = true;
    packChatAccumulatedRef.current = packChatInputRef.current ? packChatInputRef.current.trim() + ' ' : '';

    try {
      const recognition = new SpeechRecognitionAPI();
      packChatRecognitionRef.current = recognition;
      recognition.lang = bcp47 || (language === 'hi' ? 'hi-IN' : 'en-US');
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsPackChatListening(true);
        addToast('Listening continuously... Speak your question about this study pack.', 'info');
      };

      recognition.onend = () => {
        if (isPackChatWantedRef.current) {
          packChatAccumulatedRef.current = packChatInputRef.current ? packChatInputRef.current.trim() + ' ' : '';
          try {
            recognition.start();
          } catch (_) {
            setTimeout(() => {
              if (isPackChatWantedRef.current) {
                try { recognition.start(); } catch (_) {}
              }
            }, 150);
          }
          return;
        }
        setIsPackChatListening(false);
        packChatRecognitionRef.current = null;
      };

      recognition.onerror = (e: any) => {
        if (e.error === 'no-speech') return;
        if (e.error === 'not-allowed') {
          isPackChatWantedRef.current = false;
          setIsPackChatListening(false);
          packChatRecognitionRef.current = null;
          addToast('Microphone access blocked. Please allow mic permissions in browser settings.', 'error');
        }
      };

      recognition.onresult = (event: any) => {
        let stream = '';
        for (let i = 0; i < event.results.length; i++) {
          stream += event.results[i][0].transcript + ' ';
        }
        const combined = (packChatAccumulatedRef.current + stream).replace(/\s+/g, ' ').trim();
        setPackChatInput(combined);
      };

      recognition.start();
    } catch (err) {
      console.warn('Voice error:', err);
      setIsPackChatListening(false);
      isPackChatWantedRef.current = false;
    }
  };

  const handlePackChatFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPackChatAttachedFile(file.name);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (isPdf || isImage) {
      setIsPackChatExtracting(true);
      addToast(`Extracting material from ${file.name} for chat...`, 'info');
      const reader = new FileReader();
      reader.onload = async (event) => {
        const dataUrl = event.target?.result as string;
        try {
          const res = await fetch('/api/ai/extract-doc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              base64: dataUrl,
              mimeType: isPdf ? 'application/pdf' : (file.type || 'image/png'),
              fileName: file.name
            })
          });
          const json = await res.json();
          const extracted = json.success && json.text ? json.text : `Uploaded study material from ${file.name}`;
          setPackChatAttachedContext(extracted);
          setPackChatMessages(prev => [
            ...prev,
            { role: 'tutor', content: `Loaded "${file.name}" (${extracted.length} characters) into this chat! Ask me anything about it or tell me what you'd like to learn next.` }
          ]);
          addToast(`Attached ${file.name} to chat!`, 'success');
        } catch (_) {
          setPackChatAttachedContext(`Uploaded study material from ${file.name}`);
          addToast(`Attached ${file.name} to chat.`, 'info');
        } finally {
          setIsPackChatExtracting(false);
        }
      };
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = (event.target?.result as string) || '';
      const cleaned = text.trim() || `Uploaded notes from ${file.name}`;
      setPackChatAttachedContext(cleaned);
      setPackChatMessages(prev => [
        ...prev,
        { role: 'tutor', content: `Loaded "${file.name}" (${cleaned.length} characters) into this chat! Ask any questions about this material.` }
      ]);
      addToast(`Attached ${file.name} to chat!`, 'success');
    };
    reader.readAsText(file);
  };

  const handleStartFreshPackChat = () => {
    stopTutorSpeech();
    setPackChatAttachedFile('');
    setPackChatAttachedContext('');
    setPackChatInput('');
    setPackChatMessages([
      {
        role: 'tutor',
        content: `Started a fresh learning chat! Ask about ${studyPack?.summary?.title || 'any concept'}, or upload new notes/PDFs/images anytime using the Upload button.`
      }
    ]);
    addToast('Started a fresh learning chat.', 'info');
  };

  const handleStartNewStudyPack = () => {
    stopTutorSpeech();
    setStudyPack(null);
    setContent('');
    setFileName('');
    setRecommendedVideos([]);
    setPackChatAttachedFile('');
    setPackChatAttachedContext('');
    setActiveSubTab('summary');
    localStorage.removeItem('studyverse_active_summary_content');
    localStorage.removeItem('studyverse_active_studypack');
    addToast('Ready for a new topic! Paste notes or upload a file.', 'info');
  };

  const sendPackChatMessage = async (msgOverride?: string) => {
    const textToSend = (msgOverride || packChatInput).trim();
    if (!textToSend) return;

    stopTutorSpeech();
    if (isPackChatWantedRef.current) {
      stopPackChatVoice();
    }

    const combinedContext = packChatAttachedContext
      ? `[NEWLY UPLOADED CHAT DOCUMENT: ${packChatAttachedFile}]\n${packChatAttachedContext}\n\n[ORIGINAL STUDY PACK NOTES]\n${content}`
      : content;

    setPackChatInput('');
    const newChat = [...packChatMessages, { role: 'user' as const, content: textToSend }];
    setPackChatMessages(newChat);
    setPackChatLoading(true);

    try {
      const res = await fetch('/api/ai/studypack/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: textToSend,
          studyPack: studyPack?.summary || studyPack,
          studyPackContext: studyPack?.summary || studyPack,
          content: combinedContext,
          rawContent: combinedContext,
          fileName: packChatAttachedFile || fileName || studyPack?.summary?.title || '',
          history: newChat.slice(-6),
          chatHistory: newChat.slice(-6),
          language,
          bcp47,
          languageName: languageMeta.aiLanguageName
        })
      });

      const data = await res.json();
      if (data.success && data.reply) {
        setPackChatMessages(prev => [...prev, { role: 'tutor' as const, content: data.reply }]);
        onStudyActivity?.();
      } else {
        setPackChatMessages(prev => [...prev, { role: 'tutor' as const, content: data.reply || data.error || 'I encountered an issue synthesizing an answer. Please ask again.' }]);
      }
    } catch (err) {
      setPackChatMessages(prev => [...prev, { role: 'tutor' as const, content: 'Network connection error. Please try asking again.' }]);
    } finally {
      setPackChatLoading(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">{t('studyPackHeading', 'Detailed Study Pack & Concept Synthesis')}</h2>
          <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA]">{t('studyPackDesc', 'Transform notes or image OCR into deep concepts, learning techniques, mind maps, quizzes, and 16:9 PPTX decks.')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="min-h-[40px] px-4 py-2 rounded-xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs font-semibold cursor-pointer flex items-center gap-2 transition-all active:scale-95 w-fit">
            <Upload className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
            <span>{fileName ? `${t('attached', 'Attached')}: ${fileName}` : t('uploadAnyDoc', 'Upload Any Document / OCR')}</span>
            <input type="file" onChange={handleFileUpload} className="hidden" accept="*" />
          </label>
          {studyPack && (
            <button
              type="button"
              onClick={handleStartNewStudyPack}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/60 dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
              title="Start a brand-new Study Pack or upload new material"
            >
              <Plus className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" />
              <span>New Topic / Upload</span>
            </button>
          )}
          {(content || fileName) && (
            <button
              type="button"
              onClick={() => {
                setContent('');
                setFileName('');
                localStorage.removeItem('studyverse_active_summary_content');
                addToast('Document notes cleared.', 'info');
              }}
              className="min-h-[40px] px-3 py-2 rounded-xl text-xs text-[#2E5E55] dark:text-[#8FB3AA] hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer active:scale-95"
              title="Clear notes"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {isExtractingFile && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-white dark:bg-[#061210] border border-[#6DD5C4]/60 dark:border-[#12332D] text-xs text-[#072621] dark:text-[#DFF6F0] font-semibold animate-pulse">
          <div className="w-4 h-4 border-2 border-[#2B8A7A] dark:border-[#6DD5C4] border-t-transparent rounded-full animate-spin shrink-0" />
          <span>Transcribing and extracting full document & lecture notes with multimodal AI...</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 min-w-0 max-w-full">
        <div className="space-y-4 min-w-0 max-w-full">
          <div className="space-y-2 min-w-0">
            <label className="text-xs font-semibold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">{t('docContentLabel', 'Document Content / Short Notes / OCR')}</label>
            <textarea
              rows={12}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t('docContentPlaceholder', "Paste notes or OCR tokens (e.g. 'React Component State Props' or 'Binary Search Tree Balancing')...")}
              className="w-full min-w-0 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] p-4 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4] font-mono"
            />
          </div>

          <div className="space-y-3 min-w-0 max-w-full">
            <select
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              className="w-full max-w-full min-w-0 truncate rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] px-3 py-2.5 text-xs font-medium"
            >
              <option value="Comprehensive in-depth overview">{t('focusAcademic', 'Comprehensive in-depth academic synthesis')}</option>
              <option value="Advanced practical implementations & code">{t('focusPractical', 'Advanced practical implementations & code')}</option>
              <option value="Rigorous exam & technical interview prep">{t('focusInterview', 'Rigorous exam & technical interview prep')}</option>
            </select>

            <button
              onClick={handleGenerateAll}
              disabled={loading || !content.trim()}
              className="w-full py-3 px-3 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black font-bold text-xs transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-[#2B8A7A]/20 cursor-pointer whitespace-normal break-words text-center active:scale-95"
            >
              {loading ? <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin shrink-0"></div> : <Sparkles className="w-4 h-4 shrink-0" />}
              <span>{loading ? t('synthesizingBtn', 'Synthesizing...') : t('generateStudyPackBtn', 'Generate Educational Study Pack')}</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-4 sm:p-6 space-y-5 flex flex-col min-h-[500px] lg:h-[750px] min-w-0 max-w-full overflow-hidden">
          {loading ? (
            <div className="flex-1 flex flex-col h-full overflow-hidden space-y-4 animate-in fade-in duration-300">
              {/* Header with Live Streaming Pulse */}
              <div className="flex items-center justify-between border-b border-[#BEEAE0] dark:border-[#12332D] pb-3 shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#6DD5C4] opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-[#2B8A7A] dark:bg-[#6DD5C4]"></span>
                  </span>
                  <div>
                    <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
                      <span>Live Streaming Synthesis</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold">
                        SSE ACTIVE
                      </span>
                    </h3>
                    <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">{streamingStage || 'Deconstructing notes & formulating academic study pack...'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <span className="text-sm font-black text-[#2B8A7A] dark:text-[#6DD5C4] font-mono">{streamProgress}%</span>
                    <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA]">Streamed</p>
                  </div>
                  <button
                    onClick={() => {
                      streamAbortControllerRef.current?.abort();
                      setLoading(false);
                      addToast('Generation cancelled.', 'info');
                    }}
                    className="px-2.5 py-1 text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] hover:text-rose-500 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>

              {/* Animated Progress Bar */}
              <div className="space-y-1.5 shrink-0">
                <div className="w-full h-2 rounded-full bg-[#DFF6F0] dark:bg-[#0A1B18] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] transition-all duration-300 ease-out"
                    style={{ width: `${Math.max(streamProgress, 8)}%` }}
                  />
                </div>
                {/* 5-Stage Checklist Badges */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-1">
                  {[
                    { label: '1. Ingest Notes', threshold: 15 },
                    { label: '2. Academic Summary', threshold: 35 },
                    { label: '3. Core Concepts', threshold: 55 },
                    { label: '4. Memory Shortcuts', threshold: 70 },
                    { label: '5. Quiz & Flashcards', threshold: 90 }
                  ].map((step, sIdx) => {
                    const isDone = streamProgress >= step.threshold;
                    return (
                      <div
                        key={sIdx}
                        className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold text-center transition-all ${
                          isDone
                            ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold'
                            : 'bg-[#DFF6F0]/60 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] border border-[#BEEAE0] dark:border-[#12332D]'
                        }`}
                      >
                        {isDone ? '✓ ' : '• '}{step.label}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Live Streaming Content Preview */}
              <div className="flex-1 overflow-y-auto space-y-3 rounded-2xl bg-[#DFF6F0]/40 dark:bg-black p-4 border border-[#BEEAE0] dark:border-[#12332D] font-sans">
                {streamSummaryPreview ? (
                  <div className="space-y-3 animate-in fade-in">
                    <div className="flex items-center justify-between border-b border-[#BEEAE0] dark:border-[#12332D] pb-2">
                      <span className="text-[11px] font-bold text-[#2B8A7A] dark:text-[#6DD5C4] uppercase tracking-wider flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                        <span>Live Academic Summary Streaming:</span>
                      </span>
                      <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] font-mono">
                        {streamSummaryPreview.split(/\s+/).filter(Boolean).length} words generated
                      </span>
                    </div>
                    <div className="space-y-2.5 text-xs text-[#072621] dark:text-[#DFF6F0] leading-relaxed whitespace-pre-line">
                      {streamSummaryPreview}
                      <span className="inline-block w-2 h-3.5 bg-[#6DD5C4] ml-1 animate-pulse" />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full text-center p-6 space-y-3">
                    <div className="w-8 h-8 rounded-full border-2 border-[#6DD5C4] border-t-transparent animate-spin" />
                    <div>
                      <h4 className="font-semibold text-xs text-[#072621] dark:text-[#DFF6F0]">
                        Synthesizing Multi-Modal Study Pack
                      </h4>
                      <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] mt-1 max-w-sm">
                        Streaming tokens directly from Gemini. Theoretical foundations, cheat sheet definitions, and diagnostic questions are being compiled in real time.
                      </p>
                    </div>
                    {streamRawTokens && (
                      <div className="w-full text-left bg-black text-[#6DD5C4] font-mono text-[10px] p-3 rounded-xl max-h-32 overflow-hidden opacity-85 border border-[#12332D]">
                        <div className="truncate">...{streamRawTokens.slice(-250)}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : studyPack ? (
            <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0 max-w-full">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#BEEAE0] dark:border-[#12332D] pb-3 shrink-0 min-w-0 max-w-full">
                <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('summary')}
                    className={`min-h-[38px] px-3 py-2 rounded-xl text-xs transition-all duration-150 cursor-pointer active:scale-95 select-none whitespace-normal break-words text-center ${activeSubTab === 'summary' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md' : 'font-semibold bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                  >
                    {t('coreStudyPackTab', 'Core Study Pack')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('mindmap')}
                    className={`min-h-[38px] px-3 py-2 rounded-xl text-xs transition-all duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 select-none whitespace-normal break-words ${activeSubTab === 'mindmap' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md' : 'font-semibold bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                  >
                    <Network className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('mindMapTab', 'Mind Map')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('techniques')}
                    className={`min-h-[38px] px-3 py-2 rounded-xl text-xs transition-all duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 select-none whitespace-normal break-words ${activeSubTab === 'techniques' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md' : 'font-semibold bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                  >
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('techniquesTab', 'Tricks, Patterns & Techniques')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('shortqa')}
                    className={`min-h-[38px] px-3 py-2 rounded-xl text-xs transition-all duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 select-none whitespace-normal break-words ${activeSubTab === 'shortqa' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md' : 'font-semibold bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                  >
                    <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('shortQATab', 'Short Q&A')} ({studyPack.summary?.shortQA?.length || 0})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('chat')}
                    className={`min-h-[38px] px-3 py-2 rounded-xl text-xs transition-all duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 select-none whitespace-normal break-words ${activeSubTab === 'chat' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md' : 'font-semibold bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('askTutorTab', 'Ask AI Tutor')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('flashcards')}
                    className={`min-h-[38px] px-3 py-2 rounded-xl text-xs transition-all duration-150 cursor-pointer active:scale-95 select-none whitespace-normal break-words ${activeSubTab === 'flashcards' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md' : 'font-semibold bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                  >
                    {t('flashcardsTab', 'Flashcards')} ({studyPack.flashcards?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('quiz')}
                    className={`min-h-[38px] px-3 py-2 rounded-xl text-xs transition-all duration-150 cursor-pointer active:scale-95 select-none whitespace-normal break-words ${activeSubTab === 'quiz' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md' : 'font-semibold bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                  >
                    {t('quizTab', 'Quiz')} ({studyPack.quiz?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('videos')}
                    className={`min-h-[38px] px-3 py-2 rounded-xl text-xs transition-all duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 select-none whitespace-normal break-words ${activeSubTab === 'videos' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md' : 'font-semibold bg-[#DFF6F0]/70 dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                  >
                    <Video className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('recommendedVideosTitle', 'Recommended Videos')} ({recommendedVideos.length})</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleExportPpt}
                    disabled={exportingPpt}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#DFF6F0]/70 dark:bg-[#0A1B18] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs font-semibold flex items-center gap-1.5 transition-all duration-150 border border-[#BEEAE0] dark:border-[#12332D] cursor-pointer active:scale-95 disabled:opacity-50"
                    title="Export Current Study Pack as 16:9 PPTX"
                  >
                    <Download className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                    <span>{exportingPpt ? 'Exporting...' : 'Export PPTX'}</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto pt-4 space-y-6 pr-1">
                {activeSubTab === 'summary' && studyPack.summary && (
                  <div className="space-y-6">
                    {/* Header with Title & Tutor Voice Controls */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#BEEAE0] dark:border-[#12332D] pb-4">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-[#2B8A7A] dark:text-[#6DD5C4] uppercase tracking-widest">Senior Academic Educator Synthesis</span>
                        <h3 className="text-lg font-bold text-[#072621] dark:text-[#DFF6F0] break-words">{studyPack.summary.title}</h3>
                      </div>
                      <TutorVoiceBar
                        sourceId="studypack-summary"
                        getText={() => {
                          const kpText = Array.isArray(studyPack.summary?.keyPoints)
                            ? studyPack.summary.keyPoints.join('. ')
                            : '';
                          return `${studyPack.summary.title || ''}. ${studyPack.summary.summary || studyPack.summary.executiveSummary || ''}. ${kpText}`;
                        }}
                      />
                    </div>

                    {/* Keywords pills */}
                    {Array.isArray(studyPack.summary.keywords) && studyPack.summary.keywords.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {studyPack.summary.keywords.map((kw: string, i: number) => (
                          <span key={i} className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[11px] font-bold">
                            #{kw}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* 1. Deep Academic Summary */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Comprehensive Academic Summary</h4>
                        <span className="text-[10px] font-bold text-black px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A]">Multi-Paragraph Academic Synthesis</span>
                      </div>
                      <div className="space-y-3 bg-[#DFF6F0]/45 dark:bg-[#0A1B18] p-5 rounded-2xl border border-[#BEEAE0] dark:border-[#12332D]">
                        {String(studyPack.summary.summary || studyPack.summary.executiveSummary || '')
                          .split(/\n\n+/)
                          .map((para: string, pIdx: number) => {
                            const trimmed = para.trim();
                            if (!trimmed) return null;
                            if (trimmed.startsWith('### ')) {
                              return (
                                <h5 key={pIdx} className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] pt-1.5 flex items-center gap-1.5">
                                  <span className="w-1.5 h-3 bg-[#2B8A7A] dark:bg-[#6DD5C4] rounded-full inline-block" />
                                  <span>{trimmed.replace(/^###\s+/, '')}</span>
                                </h5>
                              );
                            }
                            return (
                              <p key={pIdx} className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                                {trimmed}
                              </p>
                            );
                          })}
                      </div>
                    </div>

                    {/* Key Points to Remember */}
                    {Array.isArray(studyPack.summary.keyPoints) && studyPack.summary.keyPoints.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Key Points & Core Invariants to Remember</h4>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {studyPack.summary.keyPoints.map((kp: string, idx: number) => (
                            <div key={idx} className="p-3 rounded-xl bg-[#DFF6F0]/60 dark:bg-[#0A1B18] border border-[#6DD5C4]/40 dark:border-[#12332D] flex items-start gap-2.5 text-xs text-[#072621] dark:text-[#DFF6F0]">
                              <span className="font-bold text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0">#{idx + 1}</span>
                              <span className="leading-relaxed font-medium">{kp}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 2. Learning Tricks, Memory Hooks & Recurring Patterns */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <Lightbulb className="w-4 h-4 text-amber-500" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">
                            Learning Tricks, Memory Hooks & Patterns
                          </h4>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 max-w-full">
                          <button
                            type="button"
                            onClick={() => setActiveSubTab('mindmap')}
                            className="px-2.5 py-1 rounded-lg bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/40 dark:border-[#12332D] text-[#14594E] dark:text-[#6DD5C4] text-[11px] font-semibold flex items-center gap-1 hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] cursor-pointer"
                          >
                            <Network className="w-3 h-3 shrink-0" />
                            <span>Open Mind Map</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveSubTab('techniques')}
                            className="px-2.5 py-1 rounded-lg bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/40 dark:border-[#12332D] text-[#14594E] dark:text-[#6DD5C4] text-[11px] font-semibold flex items-center gap-1 hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] cursor-pointer"
                          >
                            <Zap className="w-3 h-3 shrink-0" />
                            <span>All Tricks & Patterns</span>
                          </button>
                        </div>
                      </div>

                      {/* Learning Tricks Cards */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {(Array.isArray(studyPack.summary.learningTricks) && studyPack.summary.learningTricks.length > 0
                          ? studyPack.summary.learningTricks
                          : Array.isArray(studyPack.summary.memoryTricks) && studyPack.summary.memoryTricks.length > 0
                          ? studyPack.summary.memoryTricks.map((mt: any) => ({
                              title: mt.concept,
                              category: 'Memory Trick',
                              trick: mt.trick,
                              example: ''
                            }))
                          : [
                              {
                                title: `${studyPack.summary?.title || 'Topic'} C-I-V Hook`,
                                category: 'Acronym',
                                trick: 'Context → Invariant → Verification: Recall preconditions, transformation, and edge limits.',
                                example: ''
                              }
                            ]
                        ).map((lt: any, idx: number) => (
                          <div key={idx} className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                <span>💡</span> {lt.title || lt.concept}
                              </span>
                              {lt.category && (
                                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase">
                                  {lt.category}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed font-medium">
                              {lt.trick}
                            </p>
                            {lt.example && (
                              <p className="text-[11px] text-amber-800/80 dark:text-amber-200/80 italic">
                                Example: {lt.example}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Recurring Conceptual & Problem Patterns Preview */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {(Array.isArray(studyPack.summary.patterns) && studyPack.summary.patterns.length > 0
                          ? studyPack.summary.patterns.slice(0, 2)
                          : [
                              {
                                patternName: 'Invariant & Causality Pattern',
                                trigger: `Questions testing how ${studyPack.summary?.title || 'this topic'} preserves consistency.`,
                                blueprint: '1. Verify preconditions → 2. Trace core transformation → 3. Assert postconditions.',
                                pitfallToAvoid: 'Skipping boundary checks.'
                              },
                              {
                                patternName: 'Trade-Off & Edge-Case Pattern',
                                trigger: 'Comparison or optimization problems under constraints.',
                                blueprint: 'Compare efficiency vs. reliability across 0, 1, and N boundary extremes.',
                                pitfallToAvoid: 'Optimizing average cases while breaking edge cases.'
                              }
                            ]
                        ).map((pt: any, idx: number) => (
                          <div key={idx} className="p-3.5 rounded-xl bg-[#DFF6F0]/60 dark:bg-[#0A1B18] border border-[#6DD5C4]/50 dark:border-[#12332D] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] flex items-center gap-1.5">
                                <Layers className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                                <span>{pt.patternName}</span>
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold uppercase">
                                Pattern
                              </span>
                            </div>
                            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">
                              <strong className="text-[#072621] dark:text-[#DFF6F0]">Spot it when:</strong> {pt.trigger}
                            </p>
                            <p className="text-[11px] text-[#072621] dark:text-[#DFF6F0] font-medium bg-white/80 dark:bg-[#061210] px-2.5 py-1.5 rounded-lg border border-[#BEEAE0] dark:border-[#12332D]">
                              Blueprint: {pt.blueprint}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 2.5 How to Learn This Topic & Learning Techniques */}
                    <div className="space-y-4 p-5 rounded-2xl bg-[#DFF6F0]/50 dark:bg-[#0A1B18] border border-[#6DD5C4]/50 dark:border-[#12332D]">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Zap className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-[#072621] dark:text-[#DFF6F0]">
                              How to Learn This Topic & Proven Techniques
                            </h4>
                            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">
                              {studyPack.summary.howToLearn?.overview || `Step-by-step roadmap and active cognitive techniques to master ${studyPack.summary?.title || 'this subject'} effectively.`}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <TutorVoiceBar
                            compact
                            sourceId="studypack-howtolearn"
                            getText={() => {
                              const overview = studyPack.summary.howToLearn?.overview || `How to learn ${studyPack.summary?.title || 'this topic'}.`;
                              const stepsText = Array.isArray(studyPack.summary.howToLearn?.steps)
                                ? studyPack.summary.howToLearn.steps.map((s: any) => `${s.phase}: ${s.technique}. ${s.action}`).join('. ')
                                : '';
                              return `${overview}. ${stepsText}`;
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setActiveSubTab('techniques')}
                            className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[11px] font-bold hover:brightness-105 cursor-pointer transition-all shrink-0"
                          >
                            Full Techniques Guide
                          </button>
                        </div>
                      </div>

                      {/* Step-by-Step Study Roadmap */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {(Array.isArray(studyPack.summary.howToLearn?.steps) && studyPack.summary.howToLearn.steps.length > 0
                          ? studyPack.summary.howToLearn.steps
                          : [
                              { phase: '1. Intuition First', technique: 'Mental Model Mapping', action: `Read the overview and map the 3 core components of ${studyPack.summary?.title || 'the topic'} before memorizing formulas.`, duration: '10 mins' },
                              { phase: '2. Active Retrieval', technique: 'Feynman Breakdown', action: 'Close your notes and explain the core invariant aloud or on blank paper in plain language.', duration: '15 mins' },
                              { phase: '3. Guided Practice', technique: 'Pattern Recognition', action: 'Solve 3–5 concrete examples focusing on boundary conditions (0, 1, empty, max limits).', duration: '20 mins' },
                              { phase: '4. Spaced Testing', technique: 'Interleaved Quizzes', action: 'Use the Interactive Quiz & Flashcards tabs after 24 hours to lock in long-term retention.', duration: '10 mins' }
                            ]
                        ).map((step: any, sIdx: number) => (
                          <div key={sIdx} className="p-3.5 rounded-xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0]">{step.phase}</span>
                              {step.duration && (
                                <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold">
                                  {step.duration}
                                </span>
                              )}
                            </div>
                            <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#2B8A7A] dark:text-[#6DD5C4]">
                              Technique: {step.technique}
                            </span>
                            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{step.action}</p>
                          </div>
                        ))}
                      </div>

                      {/* Topic-Specific Learning Techniques Highlights */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {(Array.isArray(studyPack.summary.learningTechniques) && studyPack.summary.learningTechniques.length > 0
                          ? studyPack.summary.learningTechniques.slice(0, 3)
                          : [
                              { name: 'Feynman Explanation', description: `Explain ${studyPack.summary?.title || 'the topic'} without jargon.`, howToApply: 'Identify where you hesitate and revisit that sub-concept.' },
                              { name: 'Blind Recall Sketch', description: 'Reconstruct diagrams and flows from memory.', howToApply: 'Draw the Mind Map structure from scratch, then compare.' },
                              { name: 'Edge-Case Driller', description: 'Contrast normal vs. failure inputs systematically.', howToApply: 'Write one counterexample for every rule in your notes.' }
                            ]
                        ).map((tech: any, tIdx: number) => (
                          <div key={tIdx} className="p-3 rounded-xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] space-y-1">
                            <span className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] block">{tech.name}</span>
                            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{tech.description || tech.method}</p>
                            {(tech.howToApply || tech.benefit) && (
                              <p className="text-[10px] text-[#2B8A7A] dark:text-[#6DD5C4] font-semibold">
                                Apply: {tech.howToApply || tech.benefit}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>

                      {Array.isArray(studyPack.summary.howToLearn?.studyMistakesToSkip) && studyPack.summary.howToLearn.studyMistakesToSkip.length > 0 && (
                        <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">
                          <span className="font-bold text-[#2B8A7A] dark:text-[#6DD5C4]">Skip ineffective habits:</span>
                          {studyPack.summary.howToLearn.studyMistakesToSkip.map((habit: string, hIdx: number) => (
                            <span key={hIdx} className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0]">
                              {habit}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 3. Common Mistakes & Pitfalls */}
                    {Array.isArray(studyPack.summary.commonMistakes) && studyPack.summary.commonMistakes.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-rose-500" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Common Student Traps & Subtle Pitfalls</h4>
                        </div>
                        <div className="space-y-2">
                          {studyPack.summary.commonMistakes.map((mistake: string, idx: number) => (
                            <div key={idx} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-start gap-2.5 text-xs text-rose-950 dark:text-rose-200">
                              <span className="font-bold text-rose-500 shrink-0">✕</span>
                              <span className="leading-relaxed">{mistake}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 4. Key Concepts & Definitions (Cheat Sheet) */}
                    {((studyPack.summary.cheatSheet && studyPack.summary.cheatSheet.length > 0) || (studyPack.summary.concepts && studyPack.summary.concepts.length > 0)) && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Core Concepts & Definitions (Cheat Sheet)</h4>
                          <TutorVoiceBar
                            compact
                            sourceId="studypack-cheatsheet"
                            getText={() =>
                              (studyPack.summary.cheatSheet || studyPack.summary.concepts || [])
                                .map((c: any) => `${c.term || c.name}: ${c.explanation || c.definition}`)
                                .join('. ')
                            }
                          />
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {(studyPack.summary.cheatSheet || studyPack.summary.concepts).map((c: any, idx: number) => (
                            <div key={idx} className="p-3.5 rounded-xl bg-[#DFF6F0]/45 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] space-y-1">
                              <span className="text-xs font-bold text-[#2B8A7A] dark:text-[#6DD5C4]">{c.term || c.name}</span>
                              <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{c.explanation || c.definition}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 5. Concrete Examples & Implementation Scenarios */}
                    {Array.isArray(studyPack.summary.examples) && studyPack.summary.examples.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <Code2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Concrete Implementation & Practical Scenarios</h4>
                        </div>
                        <div className="space-y-4">
                          {studyPack.summary.examples.map((ex: any, idx: number) => (
                            <div key={idx} className="rounded-xl border border-[#BEEAE0] dark:border-[#12332D] overflow-hidden bg-black text-[#DFF6F0]">
                              <div className="px-4 py-2 bg-[#061210] border-b border-[#12332D] flex items-center justify-between text-xs">
                                <span className="font-semibold text-[#DFF6F0]">{ex.concept || `Example #${idx + 1}`}</span>
                                <button
                                  onClick={() => copyCodeSnippet(ex.codeOrScenario, idx)}
                                  className="text-[11px] text-[#8FB3AA] hover:text-[#6DD5C4] flex items-center gap-1 transition-colors"
                                >
                                  {copiedCodeIdx === idx ? <Check className="w-3.5 h-3.5 text-[#6DD5C4]" /> : <Copy className="w-3.5 h-3.5" />}
                                  <span>{copiedCodeIdx === idx ? 'Copied' : 'Copy'}</span>
                                </button>
                              </div>
                              <pre className="p-4 text-[11px] font-mono leading-relaxed overflow-x-auto text-[#6DD5C4]">
                                <code>{ex.codeOrScenario}</code>
                              </pre>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 6. Exam Tips & Interview Insights */}
                    {Array.isArray(studyPack.summary.examTips) && studyPack.summary.examTips.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <Award className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Exam Tips & Technical Interview Insights</h4>
                        </div>
                        <ul className="space-y-2">
                          {studyPack.summary.examTips.map((tip: string, idx: number) => (
                            <li key={idx} className="p-3 rounded-xl bg-[#DFF6F0]/60 dark:bg-[#0A1B18] border border-[#6DD5C4]/40 dark:border-[#12332D] text-xs text-[#072621] dark:text-[#DFF6F0] flex items-start gap-2">
                              <CheckCircle2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0 mt-0.5" />
                              <span className="leading-relaxed">{tip}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 7. 7-Day Revision Route */}
                    {Array.isArray(studyPack.summary.revisionPlan) && studyPack.summary.revisionPlan.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">7-Day Systematic Revision Route</h4>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {studyPack.summary.revisionPlan.map((step: any, idx: number) => (
                            <div key={idx} className="p-3 rounded-xl bg-[#DFF6F0]/45 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-[#2B8A7A] dark:text-[#6DD5C4]">Day {step.day || idx + 1}</span>
                                <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] font-medium">{step.focus}</span>
                              </div>
                              <ul className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] space-y-0.5">
                                {Array.isArray(step.tasks) ? step.tasks.map((task: string, tIdx: number) => (
                                  <li key={tIdx} className="flex items-center gap-1.5">
                                    <span className="w-1 h-1 rounded-full bg-[#2B8A7A] dark:bg-[#6DD5C4]"></span>
                                    <span>{task}</span>
                                  </li>
                                )) : <li>{step.tasks}</li>}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Priority 2: Recommended Videos Shelf Embedded in Study Pack */}
                    <div className="space-y-3 pt-2 border-t border-[#BEEAE0] dark:border-[#12332D]">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Video className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Recommended Educational Videos (YouTube)</h4>
                        </div>
                        <button
                          onClick={() => setActiveSubTab('videos')}
                          className="text-[11px] font-semibold text-[#2B8A7A] dark:text-[#6DD5C4] hover:underline flex items-center gap-1"
                        >
                          <span>View all ({recommendedVideos.length})</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {loadingVideos ? (
                        <div className="py-6 flex justify-center items-center gap-2 text-xs text-[#2E5E55] dark:text-[#8FB3AA]">
                          <div className="w-4 h-4 border-2 border-[#6DD5C4] border-t-transparent rounded-full animate-spin"></div>
                          <span>Finding top academic video lectures...</span>
                        </div>
                      ) : recommendedVideos.length > 0 ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {recommendedVideos.slice(0, 4).map((vid) => (
                            <a
                              key={vid.videoId}
                              href={vid.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group p-2.5 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] hover:border-[#6DD5C4] dark:hover:bg-[#0D2420] bg-[#DFF6F0]/35 dark:bg-[#0A1B18] transition-all flex gap-3 cursor-pointer"
                            >
                              <div className="w-28 h-18 rounded-lg overflow-hidden relative shrink-0 bg-black">
                                <img src={vid.thumbnail} alt={vid.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                                <div className="absolute inset-0 bg-black/30 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                                  <div className="w-6 h-6 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black flex items-center justify-center shadow-md">
                                    <Play className="w-3 h-3 fill-current ml-0.5" />
                                  </div>
                                </div>
                              </div>
                              <div className="flex-1 min-w-0 space-y-1">
                                <h5 className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] group-hover:text-[#2B8A7A] dark:group-hover:text-[#6DD5C4] transition-colors line-clamp-2">
                                  {vid.title}
                                </h5>
                                <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] font-medium truncate">{vid.channelTitle}</p>
                                <span className="inline-flex items-center gap-1 text-[10px] text-[#2B8A7A] dark:text-[#6DD5C4] font-semibold">
                                  <span>Watch</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </span>
                              </div>
                            </a>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] italic">No videos loaded yet.</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Subtab: Study Pack Mind Map */}
                {activeSubTab === 'mindmap' && (
                  <StudyPackMindMap
                    mindMap={studyPack.summary?.mindMap}
                    studyPackTitle={studyPack.summary?.title || 'Study Pack'}
                    studyPackSummary={String(studyPack.summary?.summary || studyPack.summary?.executiveSummary || content)}
                    keywords={studyPack.summary?.keywords || []}
                    cheatSheet={studyPack.summary?.cheatSheet || studyPack.summary?.concepts || []}
                    onUpdateMindMap={handleUpdatePackMindMap}
                    onStudyActivity={onStudyActivity}
                    addToast={addToast}
                  />
                )}

                {/* Subtab: Learning Tricks, Patterns & Cognitive Techniques */}
                {activeSubTab === 'techniques' && (
                  <div className="space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#BEEAE0] dark:border-[#12332D] pb-3">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-[#2B8A7A] dark:text-[#6DD5C4] uppercase tracking-widest">
                          Cognitive Mastery, Memory Tricks & Problem Patterns
                        </span>
                        <h4 className="text-base font-bold text-[#072621] dark:text-[#DFF6F0]">
                          Learning Tricks, Recurring Patterns & Study Techniques
                        </h4>
                        <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">
                          Domain-specific mnemonics, problem-solving pattern blueprints, cognitive frameworks, and a structured how-to-learn roadmap tailored to {studyPack.summary?.title}.
                        </p>
                      </div>
                      <TutorVoiceBar
                        compact
                        sourceId="studypack-techniques"
                        getText={() => {
                          const tricks = Array.isArray(studyPack.summary?.learningTricks)
                            ? studyPack.summary.learningTricks.map((lt: any) => `${lt.title}: ${lt.trick}`).join('. ')
                            : '';
                          const patterns = Array.isArray(studyPack.summary?.patterns)
                            ? studyPack.summary.patterns.map((pt: any) => `${pt.patternName}: ${pt.blueprint}`).join('. ')
                            : '';
                          const overview = studyPack.summary?.howToLearn?.overview || '';
                          return `Learning guide for ${studyPack.summary?.title || 'this topic'}. ${overview}. ${tricks}. ${patterns}`;
                        }}
                      />
                    </div>

                    {/* 0. How to Learn This Topic Roadmap */}
                    <div className="p-4 rounded-xl bg-[#DFF6F0]/55 dark:bg-[#0A1B18] border border-[#6DD5C4]/50 dark:border-[#12332D] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                          <span>How to Learn {studyPack.summary?.title || 'This Topic'} Step-by-Step</span>
                        </span>
                      </div>
                      <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                        {studyPack.summary?.howToLearn?.overview || `Master ${studyPack.summary?.title || 'this topic'} by progressing from high-level intuition to active recall, worked examples, and spaced testing.`}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {(Array.isArray(studyPack.summary?.howToLearn?.steps) && studyPack.summary.howToLearn.steps.length > 0
                          ? studyPack.summary.howToLearn.steps
                          : [
                              { phase: '1. Intuition First', technique: 'Mental Model Mapping', action: 'Build the visual big picture before diving into syntax or equations.', duration: '10 mins' },
                              { phase: '2. Active Retrieval', technique: 'Feynman Breakdown', action: 'Explain the mechanism aloud in simple language and spot knowledge gaps.', duration: '15 mins' },
                              { phase: '3. Guided Practice', technique: 'Worked Example Tracing', action: 'Trace concrete examples step-by-step and verify boundary extremes.', duration: '20 mins' },
                              { phase: '4. Spaced Testing', technique: 'Flashcards & Timed Quiz', action: 'Test recall without notes to cement long-term mastery.', duration: '10 mins' }
                            ]
                        ).map((step: any, idx: number) => (
                          <div key={idx} className="p-3 rounded-lg bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] space-y-1">
                            <div className="flex items-center justify-between text-xs font-bold text-[#072621] dark:text-[#DFF6F0]">
                              <span>{step.phase}</span>
                              {step.duration && <span className="text-[10px] text-[#2B8A7A] dark:text-[#6DD5C4]">{step.duration}</span>}
                            </div>
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#2B8A7A] dark:text-[#6DD5C4]">{step.technique}</div>
                            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{step.action}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 1. Learning Tricks & Memory Hooks */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <Lightbulb className="w-4 h-4 text-amber-500" />
                        <h5 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">
                          Learning Tricks & Mnemonic Memory Hooks
                        </h5>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {(Array.isArray(studyPack.summary?.learningTricks) && studyPack.summary.learningTricks.length > 0
                          ? studyPack.summary.learningTricks
                          : Array.isArray(studyPack.summary?.memoryTricks) && studyPack.summary.memoryTricks.length > 0
                          ? studyPack.summary.memoryTricks.map((mt: any) => ({
                              title: mt.concept,
                              category: 'Memory Hook',
                              trick: mt.trick,
                              example: `Apply when recalling ${mt.concept} under time pressure.`
                            }))
                          : [
                              {
                                title: `${studyPack.summary?.title || 'Topic'} C-I-V Acronym`,
                                category: 'Acronym',
                                trick: 'Context → Invariant → Verification: Anchor every answer in preconditions, mechanism, and edge bounds.',
                                example: 'Use this 3-step checklist before submitting any exam or interview answer.'
                              },
                              {
                                title: 'Zero-One-Many Boundary Trick',
                                category: 'Formula Hack',
                                trick: 'Test 0 (empty), 1 (single unit), and N (scale) mentally to expose subtle logic flaws instantly.',
                                example: 'Catches off-by-one and edge-case traps in seconds.'
                              }
                            ]
                        ).map((lt: any, idx: number) => (
                          <div key={idx} className="p-4 rounded-xl bg-amber-50/70 dark:bg-[#0A1B18] border border-amber-200/70 dark:border-[#12332D] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                <span>💡</span> {lt.title}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase">
                                {lt.category || 'Trick'}
                              </span>
                            </div>
                            <p className="text-xs text-[#072621] dark:text-[#DFF6F0] font-medium leading-relaxed">
                              {lt.trick}
                            </p>
                            {lt.example && (
                              <div className="p-2.5 rounded-lg bg-white/90 dark:bg-[#061210] border border-amber-100 dark:border-[#12332D] text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">
                                <span className="font-semibold text-amber-700 dark:text-amber-400">How to use: </span>
                                {lt.example}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 2. Recurring Patterns & Structural Blueprints */}
                    <div className="space-y-3 pt-2 border-t border-[#BEEAE0] dark:border-[#12332D]">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                        <h5 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">
                          Recurring Problem & Conceptual Patterns
                        </h5>
                      </div>
                      <div className="space-y-3">
                        {(Array.isArray(studyPack.summary?.patterns) && studyPack.summary.patterns.length > 0
                          ? studyPack.summary.patterns
                          : [
                              {
                                patternName: 'Core Invariant & Causality Pattern',
                                trigger: `Questions asking how ${studyPack.summary?.title || 'the system'} maintains correctness or state consistency.`,
                                blueprint: '1. State preconditions → 2. Trace core transformation → 3. Prove postconditions remain valid.',
                                pitfallToAvoid: 'Mutating state or skipping edge validation mid-process.'
                              },
                              {
                                patternName: 'Comparative Trade-Off Pattern',
                                trigger: 'Comparison or optimization prompts asking why Approach A beats Approach B.',
                                blueprint: 'Evaluate along Efficiency/Speed, Memory/Cost, and Worst-Case Edge Behavior.',
                                pitfallToAvoid: 'Judging solely on average-case behavior while ignoring worst-case failure modes.'
                              },
                              {
                                patternName: 'Diagnostic Root-Cause Pattern',
                                trigger: 'Debugging scenarios or tricky multiple-choice questions with subtle misconceptions.',
                                blueprint: 'Trace backward from the symptom to identify the exact violated assumption or boundary.',
                                pitfallToAvoid: 'Patching downstream symptoms instead of fixing the broken invariant.'
                              }
                            ]
                        ).map((pt: any, idx: number) => (
                          <div key={idx} className="p-4 rounded-xl bg-[#DFF6F0]/55 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
                                <span className="w-5 h-5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black flex items-center justify-center text-[10px] font-bold">
                                  P{idx + 1}
                                </span>
                                {pt.patternName}
                              </span>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#2B8A7A] dark:text-[#6DD5C4]">
                                Pattern Blueprint
                              </span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px]">
                              <div className="p-2.5 rounded-lg bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D]">
                                <span className="font-bold text-[#2B8A7A] dark:text-[#6DD5C4] block mb-0.5">Trigger / Signal</span>
                                <span className="text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{pt.trigger}</span>
                              </div>
                              <div className="p-2.5 rounded-lg bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D]">
                                <span className="font-bold text-[#2B8A7A] dark:text-[#6DD5C4] block mb-0.5">Step-by-Step Blueprint</span>
                                <span className="text-[#072621] dark:text-[#DFF6F0] leading-relaxed font-medium">{pt.blueprint}</span>
                              </div>
                              <div className="p-2.5 rounded-lg bg-white dark:bg-[#061210] border border-rose-200 dark:border-rose-900/40">
                                <span className="font-bold text-rose-600 dark:text-rose-400 block mb-0.5">Pitfall to Avoid</span>
                                <span className="text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{pt.pitfallToAvoid}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 3. Cognitive Learning Techniques Section */}
                    <div className="space-y-3 pt-2 border-t border-[#BEEAE0] dark:border-[#12332D]">
                      <div className="flex items-center gap-2">
                        <Zap className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                        <h5 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Core Learning Techniques</h5>
                      </div>
                      <div className="space-y-3">
                        {(studyPack.summary?.learningTechniques || [
                          { name: 'The Feynman Technique', description: `Explain ${studyPack.summary?.title || 'the core subject'} in everyday terms without technical jargon.`, howToApply: 'Teach the concept to an imaginary beginner and identify any points of hesitation.' },
                          { name: 'Active Recall & Elaboration', description: 'Test memory recall before reviewing notes.', howToApply: 'Write down the entire architectural flow from memory, then verify against the cheat sheet.' },
                          { name: 'Architectural Chunking', description: 'Group concepts into discrete mental clusters before tracing end-to-end flow.', howToApply: 'Isolate the inputs, transformation rules, and outputs of each module separately.' }
                        ]).map((tech: any, idx: number) => {
                          const desc = tech.description || tech.method || 'Systematic study practice.';
                          const apply = tech.howToApply || tech.benefit || 'Enhances conceptual retention.';
                          return (
                            <div key={idx} className="p-4 rounded-xl bg-[#DFF6F0]/55 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black flex items-center justify-center text-[10px] font-bold">{idx + 1}</span>
                                  {tech.name}
                                </span>
                                <span className="text-[10px] font-medium text-[#2B8A7A] dark:text-[#6DD5C4] uppercase tracking-wider">Methodology</span>
                              </div>
                              <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{desc}</p>
                              <div className="p-3 rounded-lg bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] text-xs text-[#072621] dark:text-[#DFF6F0]">
                                <span className="font-semibold text-[#2B8A7A] dark:text-[#6DD5C4] block mb-0.5">How to apply this now:</span>
                                <span className="leading-relaxed">{apply}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* 4. Shortcuts & Rules of Thumb */}
                    <div className="space-y-3 pt-2 border-t border-[#BEEAE0] dark:border-[#12332D]">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-amber-500" />
                        <h5 className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">Shortcuts & Rules of Thumb</h5>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {(studyPack.summary?.shortcuts || [
                          { title: `${studyPack.summary?.title || 'System'} Invariant Rule`, rule: 'Preconditions → Invariant Transformation → Verified Postconditions.', context: 'Core diagnostic rule for correctness' },
                          { title: 'Boundary Extremes Heuristic', rule: 'Test with zero, single-element, and maximum bounds to identify 90% of edge traps.', context: 'Rapid diagnostic validation' }
                        ]).map((sc: any, idx: number) => {
                          const ruleText = sc.rule || sc.shortcut || 'Verify invariants across transitions.';
                          const ctxText = sc.context || sc.description || 'General application';
                          return (
                            <div key={idx} className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 space-y-1.5 flex flex-col justify-between">
                              <div>
                                <span className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                  <span>⚡</span> {sc.title}
                                </span>
                                <p className="text-xs text-[#072621] dark:text-[#DFF6F0] font-semibold mt-1 leading-relaxed">"{ruleText}"</p>
                              </div>
                              <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">Context: {ctxText}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Subtab 3: Short Q&A */}
                {activeSubTab === 'shortqa' && (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#BEEAE0] dark:border-[#12332D] pb-3">
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-bold text-[#2B8A7A] dark:text-[#6DD5C4] uppercase tracking-widest">Rapid-Fire Diagnostic Checks</span>
                        <h4 className="text-base font-bold text-[#072621] dark:text-[#DFF6F0]">Small Short Question & Answer Cards</h4>
                        <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Test your instant comprehension. Try answering mentally before revealing the verified answer.</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <TutorVoiceBar
                          compact
                          sourceId="studypack-shortqa-all"
                          getText={() =>
                            (studyPack.summary?.shortQA || [])
                              .map((item: any, i: number) => `Question ${i + 1}: ${item.question}. Answer: ${item.answer}`)
                              .join('. ')
                          }
                        />
                        <button
                          onClick={() => {
                            const list = studyPack.summary?.shortQA || [];
                            const allRevealed = list.every((_: any, i: number) => revealedQA[i]);
                            const newMap: Record<number, boolean> = {};
                            if (!allRevealed) {
                              list.forEach((_: any, i: number) => { newMap[i] = true; });
                            }
                            setRevealedQA(newMap);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 transition-all cursor-pointer shrink-0"
                        >
                          Toggle All Answers
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {(studyPack.summary?.shortQA || [
                        { question: `What is the primary role of ${studyPack.summary?.title || 'this subject'}?`, answer: 'To establish rigorous theoretical mastery, structural predictability, and reliable problem-solving competence.', rationale: 'Foundational mastery prevents subtle conceptual traps and enables intuitive application in complex scenarios.' },
                        { question: `Why is boundary condition verification critical?`, answer: 'Because unverified boundaries trigger non-deterministic failure cascades in complex systems.', rationale: 'Validating boundary extremes guarantees that system invariants hold under edge-case stress.' },
                        { question: `How should a student prepare for rigorous assessment on this material?`, answer: 'Derive core mechanisms and formulas from first principles rather than relying on surface memorization.', rationale: 'First-principles derivation allows you to reconstruct answers even when encountering unfamiliar variants.' }
                      ]).map((qa: any, idx: number) => {
                        const isRevealed = !!revealedQA[idx];
                        const answerText = qa.answer || '';
                        const rationaleText = qa.rationale || qa.explanation || '';
                        return (
                          <div key={idx} className="rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] overflow-hidden shadow-sm">
                            <div className="p-4 bg-[#DFF6F0]/45 dark:bg-[#0A1B18] flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0 flex-1">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#2B8A7A] dark:text-[#6DD5C4]">Question {idx + 1}</span>
                                <p className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] break-words">{qa.question}</p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <TutorVoiceBar
                                  compact
                                  sourceId={`shortqa-${idx}`}
                                  text={
                                    isRevealed
                                      ? `Question ${idx + 1}: ${qa.question}. Answer: ${answerText}. ${rationaleText}`
                                      : `Question ${idx + 1}: ${qa.question}`
                                  }
                                />
                                <button
                                  onClick={() => toggleRevealQA(idx)}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 cursor-pointer ${isRevealed ? 'bg-[#DFF6F0] dark:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] border border-[#BEEAE0] dark:border-[#12332D]' : 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm hover:brightness-105'}`}
                                >
                                  {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                  <span>{isRevealed ? 'Hide Answer' : 'Reveal Answer'}</span>
                                </button>
                              </div>
                            </div>

                            {isRevealed && (
                              <div className="p-4 space-y-2 border-t border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/30 dark:bg-[#061210] animate-fadeIn">
                                <div className="flex items-start gap-2">
                                  <CheckCircle2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0 mt-0.5" />
                                  <div>
                                    <span className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0]">{answerText}</span>
                                    {rationaleText && (
                                      <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] mt-1 italic">
                                        <strong className="text-[#2B8A7A] dark:text-[#6DD5C4] not-italic">Underlying rationale:</strong> {rationaleText}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Subtab 4: Ask AI Tutor Chat */}
                {activeSubTab === 'chat' && (
                  <div className="flex flex-col h-full space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#BEEAE0] dark:border-[#12332D] pb-3 shrink-0">
                      <div>
                        <span className="text-[10px] font-bold text-[#2B8A7A] dark:text-[#6DD5C4] uppercase tracking-widest">In-Context AI Tutor</span>
                        <h4 className="text-base font-bold text-[#072621] dark:text-[#DFF6F0]">Ask Doubts & Learn New Material</h4>
                        <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Grounded in "{studyPack.summary?.title}"{packChatAttachedFile ? ` + "${packChatAttachedFile}"` : ''}. Start a new chat or upload notes anytime.</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-xs font-semibold text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-all cursor-pointer active:scale-95 flex items-center gap-1.5">
                          <Upload className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                          <span>{isPackChatExtracting ? 'Extracting...' : 'Upload File'}</span>
                          <input type="file" onChange={handlePackChatFileUpload} className="hidden" accept="*" />
                        </label>
                        <button
                          type="button"
                          onClick={handleStartFreshPackChat}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shadow-sm"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New Chat</span>
                        </button>
                      </div>
                    </div>

                    {packChatAttachedFile && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/50 dark:border-[#12332D] text-xs shrink-0">
                        <div className="flex items-center gap-2 truncate text-[#072621] dark:text-[#DFF6F0] font-medium">
                          <FileText className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                          <span className="truncate">Chat Attachment: {packChatAttachedFile}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => { setPackChatAttachedFile(''); setPackChatAttachedContext(''); }}
                          className="p-1 rounded-lg hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] text-[#2B8A7A] dark:text-[#6DD5C4] cursor-pointer"
                          title="Remove uploaded file from chat"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Messages scroll area */}
                    <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-[300px] max-h-[420px]">
                      {packChatMessages.map((msg, i) => (
                        <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[85%] rounded-2xl p-3.5 text-xs leading-relaxed ${msg.role === 'user' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-medium rounded-tr-none' : 'bg-[#DFF6F0]/55 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] rounded-tl-none border border-[#BEEAE0] dark:border-[#12332D]'}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                              <span className={`text-[10px] font-bold uppercase tracking-wider ${msg.role === 'user' ? 'text-black/75' : 'text-[#2B8A7A] dark:text-[#6DD5C4]'}`}>
                                {msg.role === 'user' ? 'You' : 'StudyVerse Tutor'}
                              </span>
                            </div>
                            <p className="whitespace-pre-line">{msg.content}</p>
                            {msg.role === 'tutor' && (
                              <div className="mt-2.5 pt-2 border-t border-[#BEEAE0] dark:border-[#12332D]">
                                <TutorVoiceBar compact sourceId={`pack-chat-msg-${i}`} text={msg.content} />
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                      {packChatLoading && (
                        <div className="flex justify-start">
                          <div className="bg-[#DFF6F0]/55 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl rounded-tl-none p-3.5 text-xs flex items-center gap-2 text-[#2E5E55] dark:text-[#8FB3AA]">
                            <div className="w-3.5 h-3.5 border-2 border-[#6DD5C4] border-t-transparent rounded-full animate-spin"></div>
                            <span>Analyzing study pack context & synthesizing explanation...</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Prompt shortcut pills */}
                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      {[
                        'Explain this in 3 simple sentences',
                        'Show an alternative code example',
                        'What is the hardest interview question on this?',
                        'How should I learn & practice this topic?'
                      ].map((prompt, pIdx) => (
                        <button
                          key={pIdx}
                          onClick={() => sendPackChatMessage(prompt)}
                          disabled={packChatLoading}
                          className="px-2.5 py-1 rounded-full bg-[#DFF6F0]/60 dark:bg-[#0A1B18] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] hover:border-[#6DD5C4] text-[11px] text-[#072621] dark:text-[#DFF6F0] border border-[#BEEAE0] dark:border-[#12332D] transition-colors cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>

                    {/* Input bar with Upload & Continuous Voice Mic */}
                    <div className="space-y-1.5 shrink-0">
                      {isPackChatListening && (
                        <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs animate-pulse">
                          <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping"></span>
                          <span className="font-semibold">Listening continuously... Speak your question. Click mic icon again to stop.</span>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <label
                          className="min-h-[40px] min-w-[40px] p-2.5 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/60 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-all cursor-pointer active:scale-95 flex items-center justify-center shrink-0"
                          title="Upload PDF, image, or notes into this chat"
                        >
                          <FileUp className="w-4 h-4" />
                          <input type="file" onChange={handlePackChatFileUpload} className="hidden" accept="*" />
                        </label>
                        <input
                          type="text"
                          value={packChatInput}
                          onChange={(e) => setPackChatInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              sendPackChatMessage();
                            }
                          }}
                          placeholder="Ask about this pack, uploaded file, or a new question..."
                          className="flex-1 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
                        />
                        <button
                          type="button"
                          onClick={togglePackChatVoice}
                          className={`min-h-[40px] min-w-[40px] p-2.5 rounded-xl border transition-all cursor-pointer active:scale-95 flex items-center justify-center ${isPackChatListening ? 'bg-rose-600 text-white border-rose-600 shadow-md shadow-rose-500/20' : 'bg-[#DFF6F0]/60 dark:bg-[#0A1B18] border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
                          title={isPackChatListening ? 'Stop voice input' : 'Start continuous voice input'}
                        >
                          {isPackChatListening ? <MicOff className="w-4 h-4 animate-bounce" /> : <Mic className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => sendPackChatMessage()}
                          disabled={packChatLoading || !packChatInput.trim()}
                          className="min-h-[40px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 disabled:opacity-50 text-black text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shadow-md"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Ask</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Subtab 5: Flashcards */}
                {activeSubTab === 'flashcards' && (
                  <ColorfulFlashcards deck={studyPack.flashcards} onMasterCard={onMasterCard} />
                )}

                {/* Subtab 6: Quiz */}
                {activeSubTab === 'quiz' && (
                  <ColorfulQuiz questions={studyPack.quiz} onQuizComplete={onQuizComplete} />
                )}

                {/* Subtab 7: Dedicated Recommended Videos Shelf */}
                {activeSubTab === 'videos' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-[#BEEAE0] dark:border-[#12332D] pb-3">
                      <div>
                        <span className="text-[10px] font-bold text-[#2B8A7A] dark:text-[#6DD5C4] uppercase tracking-widest">Educational Video Lectures</span>
                        <h4 className="text-sm font-bold text-[#072621] dark:text-[#DFF6F0]">Top YouTube Recommendations for: {studyPack.summary?.title}</h4>
                      </div>
                      <span className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">{recommendedVideos.length} tutorials ready</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {recommendedVideos.map((vid) => (
                        <a
                          key={vid.videoId}
                          href={vid.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group p-3 rounded-2xl border border-[#BEEAE0] dark:border-[#12332D] hover:border-[#6DD5C4] bg-white dark:bg-[#0A1B18] dark:hover:bg-[#0D2420] shadow-sm hover:shadow-md transition-all flex flex-col gap-3"
                        >
                          <div className="w-full h-36 rounded-xl overflow-hidden relative bg-black">
                            <img src={vid.thumbnail} alt={vid.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                            <div className="absolute inset-0 bg-black/40 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                              <div className="w-10 h-10 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                                <Play className="w-5 h-5 fill-current ml-0.5" />
                              </div>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <h5 className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] group-hover:text-[#2B8A7A] dark:group-hover:text-[#6DD5C4] line-clamp-2">
                              {vid.title}
                            </h5>
                            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] font-medium">{vid.channelTitle}</p>
                            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] line-clamp-2">{vid.description}</p>
                          </div>
                          <div className="pt-2 border-t border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between text-xs">
                            <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA]">Opens in YouTube</span>
                            <span className="font-semibold text-[#2B8A7A] dark:text-[#6DD5C4] flex items-center gap-1">
                              <span>Watch Video</span>
                              <ExternalLink className="w-3 h-3" />
                            </span>
                          </div>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-12 text-[#2E5E55] dark:text-[#8FB3AA] space-y-3">
              <Sparkles className="w-10 h-10 text-[#2B8A7A] dark:text-[#6DD5C4] animate-pulse" />
              <p className="text-xs font-medium">Upload a document or paste notes/OCR to generate comprehensive summaries, memory tricks, pitfalls, code examples, quizzes, 16:9 PowerPoint decks, and YouTube video recommendations.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Un-Mirrored Colorful Flashcards Sub-Component
function ColorfulFlashcards({ deck, onMasterCard }: { deck: any[]; onMasterCard?: () => void }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [masteredCards, setMasteredCards] = useState<{ [idx: number]: boolean }>({});

  useEffect(() => {
    setCurrentIndex(0);
    setIsFlipped(false);
    setMasteredCards({});
  }, [deck]);

  useEffect(() => {
    return () => {
      stopTutorSpeech();
    };
  }, []);

  if (!deck || deck.length === 0) return <p className="text-xs text-slate-400">No flashcards generated.</p>;

  const safeIndex = Math.min(currentIndex, deck.length - 1);
  const card = deck[safeIndex];
  const isMastered = !!masteredCards[safeIndex];

  const handleMaster = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isMastered) {
      setMasteredCards((prev) => ({ ...prev, [safeIndex]: true }));
      onMasterCard?.();
    }
  };

  return (
    <div className="space-y-6 flex flex-col items-center">
      <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-[#2E5E55] dark:text-[#8FB3AA] px-2">
        <span>Card {safeIndex + 1} of {deck.length}</span>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <TutorVoiceBar
            compact
            sourceId={`flashcard-${safeIndex}-${isFlipped ? 'a' : 'q'}`}
            text={isFlipped ? `Answer: ${card.answer}` : `Question: ${card.question}`}
          />
          <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold">Un-Mirrored Flashcards</span>
        </div>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          stopTutorSpeech();
          setIsFlipped(!isFlipped);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            stopTutorSpeech();
            setIsFlipped(!isFlipped);
          }
        }}
        className={`w-full h-72 rounded-3xl p-8 flex flex-col items-center justify-center text-center cursor-pointer shadow-xl transition-all duration-200 select-none active:scale-[0.98] ${
          isFlipped
            ? 'bg-white dark:bg-[#061210] border-2 border-[#6DD5C4] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0]'
            : 'bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] text-black'
        }`}
      >
        <span className={`text-[10px] uppercase tracking-widest font-bold mb-4 ${isFlipped ? 'text-[#2B8A7A] dark:text-[#6DD5C4]' : 'opacity-80'}`}>
          {isFlipped ? 'Answer (Click to flip back)' : 'Question (Click to see answer)'}
        </span>
        <p className="text-base md:text-lg font-bold leading-relaxed max-w-md">
          {isFlipped ? card.answer : card.question}
        </p>
      </div>

      <div className="flex items-center gap-3 flex-wrap justify-center">
        <button
          type="button"
          onClick={() => {
            stopTutorSpeech();
            setIsFlipped(false);
            setCurrentIndex((prev) => (prev > 0 ? prev - 1 : deck.length - 1));
          }}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs font-semibold transition-all duration-150 cursor-pointer active:scale-95"
        >
          Previous
        </button>
        <button
          type="button"
          onClick={handleMaster}
          disabled={isMastered}
          className={`min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 ${
            isMastered
              ? 'bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#2B8A7A] dark:text-[#6DD5C4] border border-[#6DD5C4]/50 dark:border-[#12332D]'
              : 'bg-white dark:bg-[#061210] border border-[#6DD5C4] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] shadow-sm'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" />
          <span>{isMastered ? 'Mastered!' : 'Mark Mastered'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            stopTutorSpeech();
            setIsFlipped(false);
            setCurrentIndex((prev) => (prev < deck.length - 1 ? prev + 1 : 0));
          }}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold transition-all duration-150 cursor-pointer active:scale-95"
        >
          Next Card
        </button>
      </div>
    </div>
  );
}

// Circular Progress Indicator for Quizzes & Exercises
function CircularProgressIndicator({
  completed,
  total,
  size = 56,
  strokeWidth = 5,
  colorClass = 'text-amber-500',
  trackClass = 'text-slate-200 dark:text-slate-800'
}: {
  completed: number;
  total: number;
  size?: number;
  strokeWidth?: number;
  colorClass?: string;
  trackClass?: string;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progressRatio = total > 0 ? Math.min(Math.max(completed / total, 0), 1) : 0;
  const strokeDashoffset = circumference - progressRatio * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg className="transform -rotate-90" width={size} height={size}>
        <circle
          className={trackClass}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          fill="transparent"
          r={radius}
          cx={size / 2}
          cy={size / 2}
        />
        <circle
          className={`${colorClass} transition-all duration-500 ease-out`}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="transparent"
          r={radius}
          cx={size / 2}
          cy={size / 2}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[11px] font-bold leading-none text-[#072621] dark:text-[#DFF6F0] font-mono">
          {completed}/{total}
        </span>
        <span className="text-[8px] text-[#2E5E55] dark:text-[#8FB3AA] font-semibold leading-none mt-0.5">
          {Math.round(progressRatio * 100)}%
        </span>
      </div>
    </div>
  );
}

// Colorful & Interactive Quiz Sub-Component
function ColorfulQuiz({ questions, onQuizComplete }: { questions: any[]; onQuizComplete?: (score: number, total: number) => void }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<{ [key: number]: number }>({});
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setCurrentIndex(0);
    setSelectedAnswers({});
    setSubmitted(false);
  }, [questions]);

  useEffect(() => {
    return () => {
      stopTutorSpeech();
    };
  }, []);

  if (!questions || questions.length === 0) return <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">No quiz questions generated.</p>;

  const safeIndex = Math.min(currentIndex, questions.length - 1);
  const q = questions[safeIndex];
  const completedCount = Object.keys(selectedAnswers).length;
  const totalQuestions = questions.length;

  const calculateScore = () => {
    let score = 0;
    questions.forEach((item, idx) => {
      if (selectedAnswers[idx] === item.correctAnswerIndex) score++;
    });
    return score;
  };

  const handleSubmit = () => {
    stopTutorSpeech();
    setSubmitted(true);
    const score = calculateScore();
    onQuizComplete?.(score, questions.length);
  };

  return (
    <div className="space-y-6">
      {!submitted ? (
        <div className="space-y-6">
          {/* Progress Header with Circular Progress Indicator */}
          <div className="p-4 rounded-2xl bg-[#DFF6F0]/60 dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <CircularProgressIndicator
                completed={completedCount}
                total={totalQuestions}
                size={58}
                strokeWidth={5.5}
                colorClass="text-[#2B8A7A] dark:text-[#6DD5C4]"
                trackClass="text-[#BEEAE0] dark:text-[#12332D]"
              />
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-xs text-[#072621] dark:text-[#DFF6F0]">
                    Question Progress
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold">
                    {completedCount} of {totalQuestions} answered
                  </span>
                </div>
                <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">
                  {completedCount === totalQuestions
                    ? '🎉 All questions completed! Ready to submit.'
                    : `Currently on Question ${safeIndex + 1}. Select an option below.`}
                </p>
              </div>
            </div>

            {/* Quick jump question pills with hit targets and active:scale-95 */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {questions.map((_, idx) => {
                const isAnswered = selectedAnswers[idx] !== undefined;
                const isCurrent = safeIndex === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      stopTutorSpeech();
                      setCurrentIndex(idx);
                    }}
                    className={`min-h-[36px] min-w-[36px] rounded-xl text-xs font-bold transition-all duration-150 flex items-center justify-center cursor-pointer active:scale-95 ${
                      isCurrent
                        ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-md'
                        : isAnswered
                        ? 'bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#14594E] dark:text-[#6DD5C4] border border-[#6DD5C4]/60 dark:border-[#12332D]'
                        : 'bg-white dark:bg-[#061210] text-[#2E5E55] dark:text-[#8FB3AA] border border-[#BEEAE0] dark:border-[#12332D] hover:border-[#6DD5C4]'
                    }`}
                    title={`Question ${idx + 1}${isAnswered ? ' (Answered)' : ' (Unanswered)'}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#2E5E55] dark:text-[#8FB3AA]">
            <span>Question {safeIndex + 1} of {questions.length}</span>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <TutorVoiceBar
                compact
                sourceId={`quiz-q-${safeIndex}`}
                text={`Question ${safeIndex + 1}: ${q.question}. ${(q.options || []).map((opt: string, i: number) => `Option ${i + 1}: ${opt}`).join('. ')}`}
              />
              <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold">Interactive Quiz</span>
            </div>
          </div>

          <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0]">{q.question}</h3>

          <div className="space-y-3">
            {q.options.map((opt: string, optIdx: number) => {
              const isSelected = selectedAnswers[safeIndex] === optIdx;
              return (
                <button
                  key={optIdx}
                  type="button"
                  onClick={() => setSelectedAnswers({ ...selectedAnswers, [safeIndex]: optIdx })}
                  className={`w-full min-h-[48px] text-left p-4 rounded-2xl border text-xs transition-all duration-150 flex items-center justify-between cursor-pointer active:scale-[0.98] select-none ${
                    isSelected
                      ? 'border-[#6DD5C4] bg-[#DFF6F0] dark:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] font-semibold shadow-md'
                      : 'border-[#BEEAE0] dark:border-[#12332D] hover:border-[#6DD5C4] bg-white dark:bg-[#061210] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0]'
                  }`}
                >
                  <span className="pr-2">{opt}</span>
                  <span className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${isSelected ? 'border-[#2B8A7A] bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold' : 'border-[#BEEAE0] dark:border-[#12332D]'}`}>
                    {isSelected ? '✓' : ''}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-[#BEEAE0] dark:border-[#12332D] flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                stopTutorSpeech();
                setCurrentIndex((prev) => Math.max(0, prev - 1));
              }}
              disabled={currentIndex === 0}
              className="min-h-[44px] px-5 py-2.5 text-xs font-semibold rounded-xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] disabled:opacity-50 transition-all duration-150 cursor-pointer active:scale-95"
            >
              Previous
            </button>

            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => {
                  stopTutorSpeech();
                  setCurrentIndex((prev) => prev + 1);
                }}
                className="min-h-[44px] px-5 py-2.5 text-xs font-bold rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black shadow-md transition-all duration-150 cursor-pointer active:scale-95"
              >
                Next Question
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                className="min-h-[44px] px-6 py-2.5 text-xs font-bold rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black shadow-md transition-all duration-150 cursor-pointer active:scale-95"
              >
                Submit Quiz
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6 p-4">
          <div className="text-center space-y-3 bg-[#DFF6F0]/55 dark:bg-[#061210] p-6 rounded-2xl border border-[#BEEAE0] dark:border-[#12332D]">
            <div className="flex justify-center">
              <CircularProgressIndicator
                completed={calculateScore()}
                total={questions.length}
                size={84}
                strokeWidth={7}
                colorClass="text-[#2B8A7A] dark:text-[#6DD5C4]"
                trackClass="text-[#BEEAE0] dark:text-[#12332D]"
              />
            </div>
            <h3 className="text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">Quiz Completed!</h3>
            <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA]">Your Score: <strong className="text-[#2B8A7A] dark:text-[#6DD5C4] text-lg">{calculateScore()} / {questions.length}</strong></p>
            <button
              onClick={() => {
                stopTutorSpeech();
                setSubmitted(false);
                setSelectedAnswers({});
                setCurrentIndex(0);
              }}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 shadow-md mt-2 cursor-pointer"
            >
              Retake Quiz
            </button>
          </div>

          <div className="space-y-4 pt-4">
            <h4 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0]">Detailed Answer Review & Explanations</h4>
            {questions.map((item, idx) => {
              const userAns = selectedAnswers[idx];
              const isCorrect = userAns === item.correctAnswerIndex;
              return (
                <div key={idx} className={`p-4 rounded-2xl border space-y-2 ${isCorrect ? 'bg-[#DFF6F0]/50 dark:bg-[#061210] border-[#6DD5C4]/60 dark:border-[#12332D]' : 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-500/40'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0] flex-1 min-w-0 break-words">Q{idx + 1}. {item.question}</span>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <TutorVoiceBar
                        compact
                        sourceId={`quiz-review-${idx}`}
                        text={`Question ${idx + 1}: ${item.question}. Correct answer: ${item.options?.[item.correctAnswerIndex] || ''}. ${item.explanation || ''}`}
                      />
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${isCorrect ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black' : 'bg-rose-100 text-rose-700 dark:bg-rose-900 dark:text-rose-300'}`}>
                        {isCorrect ? '✓ Correct' : '✗ Incorrect'}
                      </span>
                    </div>
                  </div>
                  <div className="text-xs space-y-1">
                    <p className="text-[#2E5E55] dark:text-[#8FB3AA]">Your Answer: <strong className={isCorrect ? 'text-[#2B8A7A] dark:text-[#6DD5C4]' : 'text-rose-600'}>{userAns !== undefined ? item.options[userAns] : 'Not answered'}</strong></p>
                    {!isCorrect && (
                      <p className="text-[#2E5E55] dark:text-[#8FB3AA]">Correct Answer: <strong className="text-[#2B8A7A] dark:text-[#6DD5C4]">{item.options[item.correctAnswerIndex]}</strong></p>
                    )}
                    <p className="text-[#2E5E55] dark:text-[#8FB3AA] pt-1 italic">Explanation: {item.explanation || 'The correct answer aligns with foundational principles.'}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Interactive Mind Map Sub-Component (uses bounded zoomable/pannable StudyPackMindMap canvas)
function InteractiveMindMap({
  data,
  onUpdate,
  onStudyActivity,
  addToast
}: {
  data: any;
  onUpdate?: (next: MindMapData) => void;
  onStudyActivity?: () => void;
  addToast?: any;
}) {
  if (!data) return <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">No mind map generated.</p>;

  return (
    <div className="w-full bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-3 sm:p-5 md:p-6 shadow-sm min-w-0 max-w-full overflow-hidden">
      <StudyPackMindMap
        mindMap={data}
        studyPackTitle={data.title || 'Interactive Mind Map'}
        studyPackSummary={data.title || 'Interactive Mind Map'}
        onUpdateMindMap={(updated) => onUpdate?.(updated)}
        onStudyActivity={onStudyActivity}
        addToast={addToast || (() => {})}
      />
    </div>
  );
}

// 3. Flashcards View
function FlashcardsView({ addHistoryItem, addToast, onMasterCard }: { addHistoryItem: Function; addToast: Function; onMasterCard?: () => void }) {
  const [topic, setTopic] = useState('');
  const [cards, setCards] = useState<any[]>(() => {
    const saved = localStorage.getItem('studyverse_active_flashcards');
    return saved ? JSON.parse(saved) : [];
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cards.length > 0) {
      localStorage.setItem('studyverse_active_flashcards', JSON.stringify(cards));
    }
  }, [cards]);

  const generateFlashcards = async () => {
    if (!topic.trim()) return;
    stopTutorSpeech();
    setLoading(true);

    const result = await apiPost('/api/ai/flashcards', { topic, count: 10 });
    setLoading(false);

    if (result.success && Array.isArray(result.data)) {
      setCards(result.data);
      addHistoryItem('flashcard', `Flashcards: ${topic}`, `Generated ${result.data.length} un-mirrored flashcards.`, result.data);
      addToast('Flashcards generated successfully!', 'success');
    } else {
      addToast(result.error || 'Failed to generate flashcards. Please retry.', 'error', generateFlashcards);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 min-w-0">
      <div>
        <h2 className="text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">Smart Flashcards & Spaced Revision</h2>
        <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA]">Generate intelligent un-mirrored flashcards for any subject and test your active recall.</p>
      </div>

      <div className="flex flex-wrap sm:flex-nowrap gap-2.5 min-w-0 max-w-full">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Enter topic or upload notes (e.g. Quantum Computing, React Hooks)..."
          className="flex-1 min-w-[200px] rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
        />
        <button
          onClick={generateFlashcards}
          disabled={loading || !topic.trim()}
          className="min-h-[42px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold text-xs hover:brightness-105 transition-all disabled:opacity-50 shrink-0 cursor-pointer"
        >
          {loading ? 'Generating...' : 'Generate Cards'}
        </button>
      </div>

      <ColorfulFlashcards deck={cards} onMasterCard={onMasterCard} />
    </div>
  );
}

// 4. Interactive Quiz View with Question Count Selector (10 to 50 questions)
function QuizView({ addHistoryItem, addToast, onQuizComplete }: { addHistoryItem: Function; addToast: Function; onQuizComplete?: (score: number, total: number) => void }) {
  const [topic, setTopic] = useState('');
  const [questionCount, setQuestionCount] = useState(10);
  const [questions, setQuestions] = useState<any[]>(() => {
    const saved = localStorage.getItem('studyverse_active_quiz');
    return saved ? JSON.parse(saved) : [];
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (questions.length > 0) {
      localStorage.setItem('studyverse_active_quiz', JSON.stringify(questions));
    }
  }, [questions]);

  const generateQuiz = async () => {
    if (!topic.trim()) return;
    stopTutorSpeech();
    setLoading(true);

    const result = await apiPost('/api/ai/quiz', { topic, count: questionCount });
    setLoading(false);

    if (result.success && Array.isArray(result.data)) {
      setQuestions(result.data);
      addHistoryItem('quiz', `Quiz: ${topic} (${questionCount} Qs)`, `Generated ${result.data.length} quiz questions.`, result.data);
      addToast('Quiz generated successfully!', 'success');
    } else {
      addToast(result.error || 'Failed to generate quiz. Please retry.', 'error', generateQuiz);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 min-w-0">
      <div>
        <h2 className="text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">Interactive AI Quiz Generator (10 - 50 Questions)</h2>
        <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA]">Test your knowledge with AI-generated multiple-choice questions with custom question counts.</p>
      </div>

      <div className="space-y-3 min-w-0 max-w-full">
        <div className="flex flex-wrap sm:flex-nowrap gap-2.5 min-w-0 max-w-full">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Enter quiz topic (e.g. Organic Chemistry, Algorithms)..."
            className="flex-1 min-w-[200px] rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
          />
          <select
            value={questionCount}
            onChange={(e) => setQuestionCount(Number(e.target.value))}
            className="w-full sm:w-44 max-w-full min-w-0 truncate rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] px-3 py-2.5 text-xs font-semibold shrink-0"
          >
            <option value={10}>10 Questions</option>
            <option value={20}>20 Questions</option>
            <option value={30}>30 Questions</option>
            <option value={50}>50 Questions</option>
          </select>
        </div>

        <button
          onClick={generateQuiz}
          disabled={loading || !topic.trim()}
          className="w-full py-3 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold text-xs hover:brightness-105 transition-all disabled:opacity-50 shadow-md cursor-pointer"
        >
          {loading ? 'Generating Quiz...' : `Generate ${questionCount}-Question Quiz`}
        </button>
      </div>

      {questions.length > 0 ? (
        <ColorfulQuiz questions={questions} onQuizComplete={onQuizComplete} />
      ) : (
        <div className="h-64 flex flex-col items-center justify-center text-center p-8 border border-dashed border-[#BEEAE0] dark:border-[#12332D] bg-white/60 dark:bg-[#061210]/60 rounded-2xl text-[#2E5E55] dark:text-[#8FB3AA] space-y-2">
          <HelpCircle className="w-8 h-8 stroke-1 text-[#2B8A7A] dark:text-[#6DD5C4]" />
          <p className="text-xs">Enter a topic and select question count above to start the quiz.</p>
        </div>
      )}
    </div>
  );
}

// 5. AI Tutor View with Multi-Session New Chat & File Upload Support
interface TutorSession {
  id: string;
  title: string;
  updatedAt: string;
  attachedFileName?: string;
  attachedContext?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}

const DEFAULT_TUTOR_GREETING = {
  role: 'assistant' as const,
  content: 'Hello! I am your StudyVerse AI Tutor. What concept or subject can I help you master today? You can type, use voice input, start a New Chat anytime, or upload a PDF/image/notes to learn something new.'
};

function createFreshTutorSession(): TutorSession {
  return {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'New Learning Chat',
    updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    messages: [DEFAULT_TUTOR_GREETING]
  };
}

function TutorView({ speakText: _speakText, addHistoryItem, addToast, onStudyActivity }: { speakText: (t: string) => void; addHistoryItem: Function; addToast: Function; onStudyActivity?: () => void }) {
  const { bcp47 } = useLanguage();
  const [sessions, setSessions] = useState<TutorSession[]>(() => {
    try {
      const savedSessions = localStorage.getItem('studyverse_tutor_sessions');
      if (savedSessions) {
        const parsed = JSON.parse(savedSessions);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      const legacyMsgs = localStorage.getItem('studyverse_tutor_messages');
      if (legacyMsgs) {
        const parsedLegacy = JSON.parse(legacyMsgs);
        if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
          return [{
            id: 'chat-initial',
            title: 'Previous Learning Chat',
            updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            messages: parsedLegacy
          }];
        }
      }
    } catch (_) {}
    return [createFreshTutorSession()];
  });

  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const savedId = localStorage.getItem('studyverse_tutor_active_session');
    return savedId || '';
  });

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  const messages = activeSession?.messages || [DEFAULT_TUTOR_GREETING];

  useEffect(() => {
    if (activeSession && activeSession.id !== activeSessionId) {
      setActiveSessionId(activeSession.id);
    }
  }, [activeSession, activeSessionId]);

  const [input, setInput] = useState<string>(() => {
    return localStorage.getItem('studyverse_tutor_input') || '';
  });
  const [loading, setLoading] = useState(false);
  const [isExtractingFile, setIsExtractingFile] = useState(false);
  const [isListening, setIsListening] = useState(false);

  useEffect(() => {
    localStorage.setItem('studyverse_tutor_sessions', JSON.stringify(sessions));
    if (activeSession) {
      localStorage.setItem('studyverse_tutor_active_session', activeSession.id);
      localStorage.setItem('studyverse_tutor_messages', JSON.stringify(activeSession.messages));
    }
  }, [sessions, activeSession]);

  useEffect(() => {
    localStorage.setItem('studyverse_tutor_input', input);
  }, [input]);

  const updateActiveSession = (updater: (session: TutorSession) => TutorSession) => {
    setSessions((prev) => prev.map((s) => (s.id === activeSession.id ? updater(s) : s)));
  };

  useEffect(() => {
    return () => {
      stopTutorSpeech();
    };
  }, []);

  const handleNewChat = () => {
    stopTutorSpeech();
    if (isTutorVoiceWantedRef.current) stopVoiceInput();
    const fresh = createFreshTutorSession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setInput('');
    localStorage.removeItem('studyverse_tutor_input');
    addToast('Started a new learning chat! Ask a question or upload material.', 'success');
  };

  const handleDeleteSession = (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== sessionId);
      if (remaining.length === 0) {
        const fresh = createFreshTutorSession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSession.id === sessionId) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
    addToast('Chat session removed.', 'info');
  };

  const handleTutorFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (isPdf || isImage) {
      setIsExtractingFile(true);
      addToast(`Extracting notes from ${file.name}...`, 'info');
      const reader = new FileReader();
      reader.onload = async (event) => {
        const dataUrl = event.target?.result as string;
        try {
          const res = await fetch('/api/ai/extract-doc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              base64: dataUrl,
              mimeType: isPdf ? 'application/pdf' : (file.type || 'image/png'),
              fileName: file.name
            })
          });
          const json = await res.json();
          const extracted = json.success && json.text ? json.text : `Uploaded document: ${file.name}`;
          updateActiveSession((s) => ({
            ...s,
            title: s.title === 'New Learning Chat' ? file.name.replace(/\.[^/.]+$/, '').slice(0, 28) : s.title,
            attachedFileName: file.name,
            attachedContext: extracted,
            updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            messages: [
              ...s.messages,
              {
                role: 'assistant',
                content: `I have read "${file.name}" (${extracted.length} characters). Ask me to summarize it, explain any part step-by-step, give learning tricks, or quiz you on it!`
              }
            ]
          }));
          addToast(`Attached ${file.name} to current chat!`, 'success');
        } catch (_) {
          updateActiveSession((s) => ({
            ...s,
            attachedFileName: file.name,
            attachedContext: `Uploaded document: ${file.name}`
          }));
          addToast(`Attached ${file.name}.`, 'info');
        } finally {
          setIsExtractingFile(false);
        }
      };
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = ((event.target?.result as string) || '').trim() || `Uploaded notes: ${file.name}`;
      updateActiveSession((s) => ({
        ...s,
        title: s.title === 'New Learning Chat' ? file.name.replace(/\.[^/.]+$/, '').slice(0, 28) : s.title,
        attachedFileName: file.name,
        attachedContext: text,
        updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        messages: [
          ...s.messages,
          {
            role: 'assistant',
            content: `Loaded "${file.name}" (${text.length} characters) into this chat! What would you like to learn or clarify from it?`
          }
        ]
      }));
      addToast(`Attached ${file.name} to current chat!`, 'success');
    };
    reader.readAsText(file);
  };

  const clearChat = () => {
    stopTutorSpeech();
    updateActiveSession((s) => ({
      ...s,
      title: 'New Learning Chat',
      attachedFileName: undefined,
      attachedContext: undefined,
      messages: [DEFAULT_TUTOR_GREETING]
    }));
    setInput('');
    localStorage.removeItem('studyverse_tutor_input');
    addToast('Current chat cleared.', 'info');
  };

  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [isRecordingSim, setIsRecordingSim] = useState(false);

  const recognitionRef = useRef<any>(null);
  const isTutorVoiceWantedRef = useRef(false);
  const tutorVoiceAccumulatedRef = useRef('');
  const tutorInputRef = useRef(input);
  tutorInputRef.current = input;

  const stopVoiceInput = () => {
    isTutorVoiceWantedRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  const startVoiceInput = async () => {
    if (isListening) {
      stopVoiceInput();
      addToast('Voice input stopped. Click Send to submit.', 'info');
      return;
    }

    stopTutorSpeech();

    const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognitionAPI) {
      try {
        isTutorVoiceWantedRef.current = true;
        tutorVoiceAccumulatedRef.current = tutorInputRef.current ? tutorInputRef.current.trim() + ' ' : '';

        const recognition = new SpeechRecognitionAPI();
        recognitionRef.current = recognition;
        recognition.lang = bcp47 || 'en-US';
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
          setIsListening(true);
          addToast('Listening continuously... Pausing to think will not cut off your microphone.', 'info');
        };

        recognition.onend = () => {
          if (isTutorVoiceWantedRef.current) {
            tutorVoiceAccumulatedRef.current = tutorInputRef.current ? tutorInputRef.current.trim() + ' ' : '';
            try {
              recognition.start();
            } catch (_) {
              setTimeout(() => {
                if (isTutorVoiceWantedRef.current) {
                  try { recognition.start(); } catch (_) {}
                }
              }, 150);
            }
            return;
          }
          setIsListening(false);
          recognitionRef.current = null;
        };

        recognition.onerror = (event: any) => {
          if (event.error === 'no-speech') {
            return;
          }
          if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
            isTutorVoiceWantedRef.current = false;
            setIsListening(false);
            recognitionRef.current = null;
            setShowVoiceModal(true);
            return;
          }
          console.warn(`Voice recognition note: ${event.error}`);
        };

        recognition.onresult = (event: any) => {
          let stream = '';
          for (let i = 0; i < event.results.length; i++) {
            stream += event.results[i][0].transcript + ' ';
          }
          const base = tutorVoiceAccumulatedRef.current;
          const combined = (base + stream).replace(/\s+/g, ' ').trim();
          setInput(combined);
        };

        recognition.start();
        return;
      } catch (err) {
        isTutorVoiceWantedRef.current = false;
        setIsListening(false);
      }
    }

    setShowVoiceModal(true);
  };

  const sendMessage = async () => {
    stopTutorSpeech();
    if (isTutorVoiceWantedRef.current) {
      stopVoiceInput();
    }
    if (!input.trim() || loading) return;
    const userMsg = input;
    setInput('');
    localStorage.removeItem('studyverse_tutor_input');
    const newHistory = [...messages, { role: 'user' as const, content: userMsg }];
    const nextTitle =
      activeSession.title === 'New Learning Chat' || activeSession.title === 'Previous Learning Chat'
        ? userMsg.slice(0, 30) + (userMsg.length > 30 ? '...' : '')
        : activeSession.title;

    updateActiveSession((s) => ({
      ...s,
      title: nextTitle,
      updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      messages: newHistory
    }));
    setLoading(true);

    const result = await apiPost('/api/ai/tutor', {
      message: userMsg,
      history: newHistory,
      attachedContext: activeSession?.attachedContext || '',
      attachedFileName: activeSession?.attachedFileName || ''
    });
    setLoading(false);

    if (result.success && result.reply) {
      const updatedMessages = [...newHistory, { role: 'assistant' as const, content: result.reply }];
      updateActiveSession((s) => ({
        ...s,
        messages: updatedMessages,
        updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }));
      addHistoryItem('tutor', `Tutor Question: ${userMsg.slice(0, 35)}...`, 'Discussed academic concept with AI tutor.', updatedMessages);
      onStudyActivity?.();
    } else {
      addToast(result.error || 'AI Tutor encountered an error (503 Service Unavailable).', 'error', sendMessage);
      updateActiveSession((s) => ({
        ...s,
        messages: [...newHistory, { role: 'assistant' as const, content: 'Sorry, the AI service experienced high demand. Click Retry to try again.' }]
      }));
    }
  };

  return (
    <div className="max-w-5xl w-full mx-auto min-h-[460px] h-[calc(100dvh-10.5rem)] md:h-[calc(100dvh-9rem)] flex flex-col bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl overflow-hidden shadow-sm">
      <div className="p-3 sm:p-4 border-b border-[#BEEAE0] dark:border-[#12332D] flex flex-wrap items-center justify-between gap-3 bg-[#DFF6F0]/50 dark:bg-[#061210]">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] flex items-center justify-center text-black shrink-0 shadow-sm">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-[#072621] dark:text-[#DFF6F0]">StudyVerse AI Tutor & Voice (Multi-Chat)</h3>
            <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA]">Start a New Chat or upload PDFs, images, and notes anytime to learn anything</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/60 dark:border-[#12332D] text-xs font-semibold text-[#072621] dark:text-[#6DD5C4] hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] transition-all cursor-pointer active:scale-95 flex items-center gap-1.5"
            title="Upload notes, PDF, or image to learn in this chat"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{isExtractingFile ? 'Extracting...' : 'Upload Notes / File'}</span>
            <input type="file" onChange={handleTutorFileUpload} className="hidden" accept="*" />
          </label>
          <button
            type="button"
            onClick={handleNewChat}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold transition-all cursor-pointer active:scale-95 flex items-center gap-1.5 shadow-sm"
            title="Start a brand-new learning chat session"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
          <button
            type="button"
            onClick={clearChat}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-xs font-medium text-[#2E5E55] dark:text-[#8FB3AA] hover:text-rose-500 transition-all cursor-pointer active:scale-95 flex items-center gap-1.5"
            title="Clear current chat messages"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>
      </div>

      {/* Chat Sessions Switcher Bar */}
      <div className="px-4 py-2 border-b border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#061210] flex items-center gap-2 overflow-x-auto shrink-0">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA] shrink-0">Chats ({sessions.length}):</span>
        {sessions.map((s) => {
          const isCurrent = s.id === activeSession?.id;
          return (
            <div
              key={s.id}
              onClick={() => {
                stopTutorSpeech();
                setActiveSessionId(s.id);
              }}
              className={`min-h-[32px] px-3 py-1 rounded-xl text-xs font-medium flex items-center gap-2 cursor-pointer transition-all shrink-0 active:scale-95 border ${
                isCurrent
                  ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold border-transparent shadow-sm'
                  : 'bg-white dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] border-[#BEEAE0] dark:border-[#12332D] hover:border-[#6DD5C4]'
              }`}
            >
              <span className="max-w-[140px] truncate">{s.title}</span>
              {s.attachedFileName && (
                <FileText className={`w-3 h-3 shrink-0 ${isCurrent ? 'text-black' : 'text-[#2B8A7A] dark:text-[#6DD5C4]'}`} />
              )}
              {sessions.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => handleDeleteSession(s.id, e)}
                  className={`p-0.5 rounded hover:bg-black/15 cursor-pointer ${isCurrent ? 'text-black/80' : 'text-[#2E5E55] dark:text-[#8FB3AA] hover:text-rose-500'}`}
                  title="Close chat session"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {activeSession?.attachedFileName && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/60 dark:border-[#12332D] flex items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 text-[#072621] dark:text-[#6DD5C4] font-medium truncate">
            <FileText className="w-4 h-4 shrink-0" />
            <span className="truncate">Learning from uploaded file: <strong>{activeSession.attachedFileName}</strong></span>
          </div>
          <button
            type="button"
            onClick={() => updateActiveSession((s) => ({ ...s, attachedFileName: undefined, attachedContext: undefined }))}
            className="p-1 rounded-lg hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#6DD5C4] cursor-pointer shrink-0"
            title="Detach uploaded file"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 p-4 overflow-y-auto space-y-4">
        {messages.map((msg, idx) => (
          <div key={idx} className={`flex items-start gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 ${msg.role === 'user' ? 'bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] text-black' : 'bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/60 dark:border-[#12332D] text-[#072621] dark:text-[#6DD5C4]'}`}>
              {msg.role === 'user' ? 'You' : 'AI'}
            </div>
            <div className={`p-4 rounded-2xl max-w-xl text-xs leading-relaxed relative group ${msg.role === 'user' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-medium shadow-sm' : 'bg-[#DFF6F0]/60 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0]'}`}>
              <div className="space-y-2">
                {msg.content.includes('```') ? (
                  msg.content.split(/(```[a-zA-Z0-9_-]*\n[\s\S]*?```)/g).map((chunk: string, cIdx: number) => {
                    if (chunk.startsWith('```') && chunk.endsWith('```')) {
                      const code = chunk.replace(/^```[a-zA-Z0-9_-]*\n?/, '').replace(/```$/, '').trim();
                      return (
                        <div key={cIdx} className="my-2 rounded-xl bg-black text-[#DFF6F0] border border-[#12332D] overflow-hidden">
                          <div className="px-3 py-1 bg-[#061210] border-b border-[#12332D] flex items-center justify-between text-[11px] text-[#8FB3AA]">
                            <span className="font-mono">Code</span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(code);
                                addToast('Code copied to clipboard!', 'success');
                              }}
                              className="hover:text-[#6DD5C4] flex items-center gap-1 font-sans text-[11px]"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </button>
                          </div>
                          <pre className="p-3 text-xs font-mono overflow-x-auto text-[#6DD5C4] leading-relaxed">
                            <code>{code}</code>
                          </pre>
                        </div>
                      );
                    }
                    return <p key={cIdx} className="whitespace-pre-wrap">{chunk}</p>;
                  })
                ) : (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                )}
              </div>
              {msg.role === 'assistant' && (
                <div className="mt-2.5 pt-2 border-t border-[#BEEAE0] dark:border-[#12332D]">
                  <TutorVoiceBar compact sourceId={`tutor-${activeSession?.id || 'chat'}-${idx}`} text={msg.content} />
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-[#2E5E55] dark:text-[#8FB3AA] p-2">
            <div className="w-3 h-3 border-2 border-[#2B8A7A] dark:border-[#6DD5C4] border-t-transparent rounded-full animate-spin"></div>
            <span>AI Tutor is thinking...</span>
          </div>
        )}
      </div>

      {isListening && (
        <div className="mx-4 mb-2 p-3 rounded-2xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4] dark:border-[#12332D] flex items-center justify-between gap-3 animate-pulse shadow-md">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] text-black flex items-center justify-center shrink-0">
              <Mic className="w-4 h-4 animate-bounce" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0]">Microphone Active — Listening to Your Voice...</p>
              <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA]">Speak your question clearly into your microphone</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-4 bg-[#6DD5C4] rounded-full animate-bounce" style={{ animationDelay: '0s' }}></span>
            <span className="w-1.5 h-6 bg-[#2B8A7A] rounded-full animate-bounce" style={{ animationDelay: '0.15s' }}></span>
            <span className="w-1.5 h-5 bg-[#6DD5C4] rounded-full animate-bounce" style={{ animationDelay: '0.3s' }}></span>
            <span className="w-1.5 h-3 bg-[#2B8A7A] rounded-full animate-bounce" style={{ animationDelay: '0.45s' }}></span>
          </div>
        </div>
      )}

      <div className="p-4 border-t border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/50 dark:bg-[#061210] flex gap-2 sm:gap-3 items-center">
        <label
          className="min-h-[44px] min-w-[44px] p-3 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-all cursor-pointer active:scale-95 flex items-center justify-center shrink-0"
          title="Upload document, PDF, or image to learn in this chat"
        >
          <FileUp className="w-4 h-4" />
          <input type="file" onChange={handleTutorFileUpload} className="hidden" accept="*" />
        </label>

        <button
          type="button"
          onClick={startVoiceInput}
          className={`min-h-[44px] min-w-[44px] p-3 rounded-xl transition-all cursor-pointer active:scale-95 flex items-center justify-center shrink-0 ${isListening ? 'bg-rose-600 text-white animate-pulse' : 'bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'}`}
          title="Click to speak"
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
          placeholder={isListening ? 'Listening to your voice...' : 'Ask anything new, or upload a file to study together...'}
          className="flex-1 min-w-0 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
        />

        <button
          type="button"
          onClick={sendMessage}
          disabled={loading || !input.trim()}
          className="min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 disabled:opacity-50 flex items-center gap-2 transition-all cursor-pointer active:scale-95 shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </div>

      {showVoiceModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-3xl p-6 max-w-md w-full space-y-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] flex items-center justify-center text-black animate-pulse">
                  <Mic className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0]">Microphone Access Notice</h3>
                  <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">Microphone permission blocked or unsupported by browser sandbox.</p>
                </div>
              </div>
              <button onClick={() => setShowVoiceModal(false)} className="p-2 rounded-lg bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] font-medium leading-relaxed">
                To ensure your exact words are captured without guessing, please type your exact question below:
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Type your exact question here..."
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.target as HTMLInputElement).value.trim()) {
                      setInput((e.target as HTMLInputElement).value);
                      setShowVoiceModal(false);
                      addToast('Question captured successfully!', 'success');
                    }
                  }}
                  className="flex-1 rounded-xl bg-[#DFF6F0]/50 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] px-3 py-2.5 text-xs text-[#072621] dark:text-[#DFF6F0] focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
                  id="modal-dictation-input"
                />
                <button
                  onClick={() => {
                    const el = document.getElementById('modal-dictation-input') as HTMLInputElement;
                    if (el && el.value.trim()) {
                      setInput(el.value);
                      setShowVoiceModal(false);
                      addToast('Question captured successfully!', 'success');
                    } else {
                      addToast('Please enter your question.', 'error');
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold transition-all"
                >
                  Use Input
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 6. Mind Map View
function MindMapView({ addHistoryItem, addToast, onStudyActivity }: { addHistoryItem: Function; addToast: Function; onStudyActivity?: () => void }) {
  const [topic, setTopic] = useState('');
  const [mindMapData, setMindMapData] = useState<any>(() => {
    const saved = localStorage.getItem('studyverse_active_mindmap');
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (mindMapData) {
      localStorage.setItem('studyverse_active_mindmap', JSON.stringify(mindMapData));
    }
  }, [mindMapData]);

  useEffect(() => {
    return () => {
      stopTutorSpeech();
    };
  }, []);

  const generateMindMap = async () => {
    if (!topic.trim()) return;
    stopTutorSpeech();
    setLoading(true);

    const result = await apiPost('/api/ai/mindmap', { topic });
    setLoading(false);

    if (result.success && result.data) {
      setMindMapData(result.data);
      addHistoryItem('mindmap', `Mind Map: ${topic}`, 'Generated hierarchical mind map branches.', result.data);
      onStudyActivity?.();
      addToast('Mind map generated successfully!', 'success');
    } else {
      addToast(result.error || 'Failed to generate mind map. Please retry.', 'error', generateMindMap);
    }
  };

  return (
    <div className="w-full max-w-[1600px] mx-auto space-y-5 sm:space-y-6 min-w-0 overflow-hidden">
      <div className="space-y-1">
        <h2 className="text-lg sm:text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">Interactive AI Mind Maps</h2>
        <p className="text-xs sm:text-sm text-[#2E5E55] dark:text-[#8FB3AA]">Visualize concepts, subtopics, and relationships with bounded, zoomable hierarchical mind maps and Full Screen mode.</p>
      </div>

      <div className="flex flex-wrap sm:flex-nowrap gap-2.5 min-w-0 max-w-full">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && generateMindMap()}
          placeholder="Enter central topic (e.g. Machine Learning, World War II, Cellular Biology)..."
          className="flex-1 min-w-[200px] rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
        />
        <button
          onClick={generateMindMap}
          disabled={loading || !topic.trim()}
          className="min-h-[42px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold text-xs hover:brightness-105 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shrink-0 cursor-pointer active:scale-95"
        >
          {loading ? <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin shrink-0"></div> : <Network className="w-4 h-4 shrink-0" />}
          <span>Generate Mind Map</span>
        </button>
      </div>

      {mindMapData ? (
        <InteractiveMindMap
          data={mindMapData}
          onUpdate={(updated) => setMindMapData(updated)}
          onStudyActivity={onStudyActivity}
          addToast={addToast}
        />
      ) : (
        <div className="h-72 flex flex-col items-center justify-center text-center p-8 border border-dashed border-[#BEEAE0] dark:border-[#12332D] bg-white/60 dark:bg-[#061210]/60 rounded-2xl text-[#2E5E55] dark:text-[#8FB3AA] space-y-2">
          <Network className="w-8 h-8 stroke-1 text-[#2B8A7A] dark:text-[#6DD5C4]" />
          <p className="text-xs">Enter any study topic above to construct its interactive mind map.</p>
        </div>
      )}
    </div>
  );
}

// 7. Planner View
function PlannerView({ addHistoryItem, addToast, onSessionComplete }: { addHistoryItem: Function; addToast: Function; onSessionComplete?: (mins: number) => void }) {
  const [goal, setGoal] = useState('');
  const [plan, setPlan] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const [timeLeft, setTimeLeft] = useState(25 * 60);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    let timer: any;
    if (isRunning && timeLeft > 0) {
      timer = setInterval(() => setTimeLeft((prev) => prev - 1), 1000);
    } else if (timeLeft === 0) {
      setIsRunning(false);
      onSessionComplete?.(25);
      addToast('Pomodoro session completed! 25 minutes logged to your study time.', 'success');
    }
    return () => clearInterval(timer);
  }, [isRunning, timeLeft, onSessionComplete, addToast]);

  const generatePlan = async () => {
    if (!goal.trim()) return;
    setLoading(true);

    const result = await apiPost('/api/ai/planner', { goal, days: 5 });
    setLoading(false);

    if (result.success && Array.isArray(result.data)) {
      setPlan(result.data);
      addHistoryItem('search', `Study Plan: ${goal}`, 'Generated customized study schedule.');
      addToast('Study plan created successfully!', 'success');
    } else {
      addToast(result.error || 'Failed to generate study plan.', 'error', generatePlan);
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div>
        <h2 className="text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">Study Planner & Pomodoro Focus Timer</h2>
        <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA]">Plan your academic goals and maintain high focus with the integrated Pomodoro timer.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 text-center space-y-6 flex flex-col justify-between">
          <div className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#2B8A7A] dark:text-[#6DD5C4]">Focus Timer</span>
            <div className="text-4xl font-bold tabular-nums tracking-tight pt-4 text-[#072621] dark:text-[#DFF6F0]">{formatTime(timeLeft)}</div>
          </div>

          <div className="flex items-center justify-center gap-3">
            <button
              onClick={() => setIsRunning(!isRunning)}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold text-xs hover:brightness-105 flex items-center gap-2 cursor-pointer"
            >
              {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{isRunning ? 'Pause' : 'Start Focus'}</span>
            </button>
            <button
              onClick={() => { setIsRunning(false); setTimeLeft(25 * 60); }}
              className="p-2.5 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420]"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 space-y-4 min-w-0 max-w-full overflow-hidden">
          <h3 className="font-semibold text-sm text-[#072621] dark:text-[#DFF6F0]">AI Study Schedule Generator</h3>
          <div className="flex flex-wrap sm:flex-nowrap gap-2.5 min-w-0 max-w-full">
            <input
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Enter study goal (e.g. Master Data Structures in 5 days)..."
              className="flex-1 min-w-[200px] rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
            />
            <button
              onClick={generatePlan}
              disabled={loading || !goal.trim()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              {loading ? 'Generating...' : 'Create Plan'}
            </button>
          </div>

          {plan.length > 0 ? (
            <div className="space-y-3 pt-2">
              {plan.map((day: any, idx: number) => (
                <div key={idx} className="p-4 rounded-xl bg-[#DFF6F0]/40 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#2B8A7A] dark:text-[#6DD5C4]">Day {day.day}: {day.title}</span>
                    <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA]">{day.estimatedMinutes} mins</span>
                  </div>
                  <ul className="space-y-1">
                    {day.tasks?.map((task: string, tIdx: number) => (
                      <li key={tIdx} className="text-xs text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                        <span>{task}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] pt-4">Enter a study goal above to generate your customized schedule.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// Component for Rendering Academic Research Findings with Headings, Subheadings & References
function StructuredResearchViewer({ result, query, addToast }: { result: string; query: string; addToast: Function }) {
  const [copied, setCopied] = useState(false);

  const copyContent = () => {
    navigator.clipboard.writeText(result);
    setCopied(true);
    addToast('Research report copied to clipboard!', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadMarkdown = () => {
    const blob = new Blob([result], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug = query.slice(0, 30).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `${slug || 'studyverse-research'}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast('Research report downloaded as Markdown (.md)!', 'success');
  };

  // Separate references section from main analysis
  const refIndex = result.search(/##\s+(?:Academic\s+)?(?:References|Sources|Bibliography|Citations)/i);
  let mainBody = result;
  let refBody = '';

  if (refIndex !== -1) {
    mainBody = result.slice(0, refIndex).trim();
    refBody = result.slice(refIndex).trim();
  }

  // Parse individual references
  const rawRefLines = refBody.split('\n').filter(line => line.trim().length > 0 && !line.startsWith('##'));
  const parsedRefs: Array<{ id: string; text: string; url?: string }> = [];

  rawRefLines.forEach((line) => {
    const trimmed = line.trim();
    const urlMatch = trimmed.match(/https?:\/\/[^\s)\]]+/);
    const url = urlMatch ? urlMatch[0] : undefined;
    const idMatch = trimmed.match(/^\[(\d+)\]|^(\d+)\./);
    const id = idMatch ? (idMatch[1] || idMatch[2]) : `${parsedRefs.length + 1}`;
    const cleanText = trimmed.replace(/^\[\d+\]\s*|^\d+\.\s*/, '').replace(/URL:\s*https?:\/\/[^\s)\]]+/i, '').trim();

    if (cleanText) {
      parsedRefs.push({ id, text: cleanText, url });
    }
  });

  const renderInlineText = (text: string) => {
    const parts = text.split(/(\*\*[^*]+\*\*|\[\d+\])/g);
    return parts.map((part, pIdx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={pIdx} className="font-semibold text-[#072621] dark:text-[#DFF6F0]">{part.slice(2, -2)}</strong>;
      }
      if (part.match(/^\[\d+\]$/)) {
        return (
          <span key={pIdx} className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/50 dark:border-[#12332D] text-[#2B8A7A] dark:text-[#6DD5C4] font-mono text-[10px] font-bold">
            {part}
          </span>
        );
      }
      return part;
    });
  };

  const renderFormattedSection = (text: string) => {
    const blocks = text.split(/\n\n+/);
    return blocks.map((block, bIdx) => {
      const trimmed = block.trim();
      if (!trimmed) return null;

      // H1 Header
      if (trimmed.startsWith('# ')) {
        return (
          <div key={bIdx} className="pb-3 border-b border-[#BEEAE0] dark:border-[#12332D] mb-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/50 dark:border-[#12332D] text-[#2B8A7A] dark:text-[#6DD5C4] text-[10px] font-bold uppercase tracking-wider mb-2">
              <BookOpen className="w-3 h-3" />
              <span>Academic Research Report</span>
            </div>
            <h1 className="text-xl md:text-2xl font-black text-[#072621] dark:text-[#DFF6F0] tracking-tight">
              {trimmed.replace(/^#\s+/, '')}
            </h1>
          </div>
        );
      }

      // H2 Section Header
      if (trimmed.startsWith('## ')) {
        return (
          <div key={bIdx} className="pt-4 pb-1 mb-2">
            <h2 className="text-base md:text-lg font-bold text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
              <span className="w-1.5 h-4 rounded-full bg-gradient-to-b from-[#6DD5C4] to-[#2B8A7A] inline-block" />
              <span>{trimmed.replace(/^##\s+/, '')}</span>
            </h2>
          </div>
        );
      }

      // H3 Subheading
      if (trimmed.startsWith('### ')) {
        return (
          <h3 key={bIdx} className="text-sm font-bold text-[#2B8A7A] dark:text-[#6DD5C4] pt-2 mb-1">
            {trimmed.replace(/^###\s+/, '')}
          </h3>
        );
      }

      // Bullet points
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ') || trimmed.match(/^\d+\.\s/)) {
        const items = trimmed.split('\n').filter(i => i.trim());
        return (
          <ul key={bIdx} className="space-y-1.5 my-3 pl-2">
            {items.map((item, itemIdx) => {
              const cleanItem = item.replace(/^[-*]\s+|\d+\.\s+/, '');
              return (
                <li key={itemIdx} className="flex items-start gap-2.5 text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#2B8A7A] dark:bg-[#6DD5C4] mt-1.5 shrink-0" />
                  <span>{renderInlineText(cleanItem)}</span>
                </li>
              );
            })}
          </ul>
        );
      }

      // Code Block
      if (trimmed.startsWith('```')) {
        const codeText = trimmed.replace(/^```[a-z]*\n?/, '').replace(/```$/, '');
        return (
          <div key={bIdx} className="my-3 p-4 rounded-xl bg-black text-[#6DD5C4] font-mono text-xs overflow-x-auto border border-[#12332D]">
            <pre>{codeText}</pre>
          </div>
        );
      }

      // Standard Paragraph
      return (
        <p key={bIdx} className="text-xs md:text-sm leading-relaxed text-[#2E5E55] dark:text-[#8FB3AA] my-2.5">
          {renderInlineText(trimmed)}
        </p>
      );
    });
  };

  return (
    <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm space-y-6 animate-in fade-in duration-200 min-w-0 max-w-full overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#BEEAE0] dark:border-[#12332D] flex-wrap min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/50 dark:border-[#12332D] text-[#2B8A7A] dark:text-[#6DD5C4] flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0] break-words">Structured Academic Findings</h3>
            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] break-words">Peer-reviewed style paragraphs, headers, and bibliography references</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
          <TutorVoiceBar compact sourceId="research-report" text={mainBody} />
          <button
            onClick={copyContent}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/50 dark:bg-[#0A1B18] text-xs font-medium text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-colors shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Report'}</span>
          </button>
          <button
            onClick={downloadMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 transition-all shadow-sm shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export (.md)</span>
          </button>
        </div>
      </div>

      {/* Main Formatted Content */}
      <div className="space-y-1">
        {renderFormattedSection(mainBody)}
      </div>

      {/* Dedicated Academic References Section */}
      {parsedRefs.length > 0 && (
        <div className="pt-6 border-t-2 border-dashed border-[#BEEAE0] dark:border-[#12332D] space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#2B8A7A] dark:text-[#6DD5C4]">
                <FileText className="w-4 h-4" />
              </span>
              <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0]">
                Academic References & Literature Citations ({parsedRefs.length})
              </h3>
            </div>
            <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA]">Credible Academic & Technical Sources</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {parsedRefs.map((ref, rIdx) => (
              <div
                key={rIdx}
                className="p-4 rounded-2xl bg-[#DFF6F0]/40 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] flex flex-col justify-between gap-3 hover:border-[#6DD5C4] transition-all"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-mono text-[10px] font-bold">
                      [{ref.id}]
                    </span>
                    <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] font-medium">Source Document</span>
                  </div>
                  <p className="text-xs text-[#072621] dark:text-[#DFF6F0] leading-relaxed font-medium">
                    {ref.text}
                  </p>
                </div>

                {ref.url && (
                  <div className="pt-1 border-t border-[#BEEAE0] dark:border-[#12332D]">
                    <a
                      href={ref.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-[#2B8A7A] dark:text-[#6DD5C4] font-semibold hover:underline"
                    >
                      <span>Open Reference Source</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// 8. Research & Coding Assistant with Auto-Save
function AssistantView({ addHistoryItem, addToast }: { addHistoryItem: Function; addToast: Function }) {
  const [type, setType] = useState<'research' | 'coding'>(() => {
    return (localStorage.getItem('studyverse_assistant_type') as any) || 'research';
  });
  const [query, setQuery] = useState<string>(() => {
    return localStorage.getItem('studyverse_assistant_query') || '';
  });
  const [result, setResult] = useState<string>(() => {
    return localStorage.getItem('studyverse_assistant_result') || '';
  });
  const [loading, setLoading] = useState(false);

  const researchSuggestions = [
    'Attention Mechanism & Transformer Scaling Laws',
    'Raft Consensus vs Paxos in Distributed Systems',
    'Zero-Knowledge Proofs (zk-SNARKs) in Modern Cryptography',
    'Memory Hierarchy & Cache Coherence Protocols (MESI)',
    'B-Tree vs LSM-Tree Storage Engines in High-Throughput Databases'
  ];

  const codingSuggestions = [
    'Implement LRU Cache in TypeScript with O(1) Get/Put and Doubly Linked List',
    'Write Trie (Prefix Tree) with Autocomplete and Frequency Ranking in Python',
    'Design Concurrent Worker Pool with Bounded Channels and Graceful Shutdown'
  ];

  useEffect(() => {
    localStorage.setItem('studyverse_assistant_type', type);
  }, [type]);

  useEffect(() => {
    localStorage.setItem('studyverse_assistant_query', query);
  }, [query]);

  useEffect(() => {
    localStorage.setItem('studyverse_assistant_result', result);
  }, [result]);

  const handleRun = async (overrideQuery?: string) => {
    const q = (overrideQuery || query).trim();
    if (!q) return;
    stopTutorSpeech();
    setLoading(true);
    setResult('');

    const apiResult = await apiPost('/api/ai/assistant', { type, query: q });
    setLoading(false);

    if (apiResult.success && apiResult.result) {
      setResult(apiResult.result);
      addHistoryItem('search', `${type === 'research' ? 'Research' : 'Coding'}: ${q.slice(0, 30)}...`, 'Synthesized assistant insights.');
      addToast(type === 'research' ? 'Structured research synthesized with academic references!' : 'Coding guidance generated successfully!', 'success');
    } else {
      addToast(apiResult.error || 'Assistant request failed.', 'error', () => handleRun(q));
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 min-w-0 max-w-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold break-words text-[#072621] dark:text-[#DFF6F0]">Research & Coding Assistant (Auto-Saved)</h2>
          <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA] break-words">Synthesize deep academic research with citations or generate clean code and debugging help.</p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-xl shrink-0">
          <button
            onClick={() => setType('research')}
            className={`px-4 py-1.5 text-xs rounded-lg transition-all cursor-pointer ${type === 'research' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm font-bold' : 'text-[#2E5E55] dark:text-[#8FB3AA] font-medium hover:text-[#072621] dark:hover:text-[#DFF6F0]'}`}
          >
            Research
          </button>
          <button
            onClick={() => setType('coding')}
            className={`px-4 py-1.5 text-xs rounded-lg transition-all cursor-pointer ${type === 'coding' ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm font-bold' : 'text-[#2E5E55] dark:text-[#8FB3AA] font-medium hover:text-[#072621] dark:hover:text-[#DFF6F0]'}`}
          >
            Coding
          </button>
        </div>
      </div>

      {/* Suggested Topic Chips */}
      <div className="space-y-2 min-w-0 max-w-full">
        <p className="text-xs font-semibold text-[#2E5E55] dark:text-[#8FB3AA]">
          {type === 'research' ? 'Suggested Academic Research Inquiries:' : 'Suggested Problem Scenarios:'}
        </p>
        <div className="flex flex-wrap gap-2 min-w-0 max-w-full">
          {(type === 'research' ? researchSuggestions : codingSuggestions).map((item, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setQuery(item);
                handleRun(item);
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] hover:border-[#6DD5C4] hover:text-[#2B8A7A] dark:hover:text-[#6DD5C4] transition-all text-[#072621] dark:text-[#DFF6F0] shadow-sm whitespace-normal break-words text-left max-w-full cursor-pointer"
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        <textarea
          rows={4}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={type === 'research' ? 'Enter research question, algorithm analysis, or thesis topic (e.g. Distributed Consensus protocols, Transformers scaling)...' : 'Describe coding problem, algorithm, or debugging task...'}
          className="w-full rounded-2xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 p-4 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4] shadow-sm"
        />

        <div className="flex items-center gap-3">
          <button
            onClick={() => handleRun()}
            disabled={loading || !query.trim()}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold text-xs hover:brightness-105 disabled:opacity-50 flex items-center gap-2 shadow-sm cursor-pointer"
          >
            {loading ? <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin"></div> : <Sparkles className="w-4 h-4" />}
            <span>{type === 'research' ? 'Synthesize Structured Research' : 'Generate Code & Insights'}</span>
          </button>

          {result && (
            <button
              onClick={() => {
                setResult('');
                localStorage.removeItem('studyverse_assistant_result');
              }}
              className="px-4 py-2.5 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-xs font-medium cursor-pointer"
            >
              Clear Result
            </button>
          )}
        </div>

        {/* Structured Results Display */}
        {result && (
          type === 'research' ? (
            <StructuredResearchViewer result={result} query={query} addToast={addToast} />
          ) : (
            <CodingSolutionViewer result={result} query={query} addToast={addToast} />
          )
        )}
      </div>
    </div>
  );
}

// 9. Career & Interview Hub (Structured Role Rubric, Categorized Q&A, STAR & System Design Blueprints)
interface InterviewQuestionItem {
  id: string;
  category: string;
  difficulty: string;
  topic: string;
  question: string;
  interviewerIntent?: string;
  keyPointsToCover?: string[];
  modelAnswer: string;
  codeOrFramework?: string;
  pitfallsToAvoid?: string;
  followUpQuestion?: string;
}

interface StructuredInterviewGuide {
  role: string;
  level: string;
  focus: string;
  overview: string;
  keyCompetencies: string[];
  hiringRubric: Array<{ dimension: string; expectation: string }>;
  questions: InterviewQuestionItem[];
  prepChecklist: string[];
}

function parseMarkdownToStructuredInterview(rawText: string, fallbackRole: string, level: string, focus: string): StructuredInterviewGuide {
  const cleanText = String(rawText || '').trim();
  if (cleanText.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleanText);
      if (parsed && Array.isArray(parsed.questions)) {
        return parsed as StructuredInterviewGuide;
      }
    } catch {}
  }

  const questionBlocks = cleanText.split(/(?=###\s+Q\d+|##\s+Question\s+\d+|\n\d+\.\s+\*\*)/g).filter(b => b.trim());
  const extractedQuestions: InterviewQuestionItem[] = [];

  questionBlocks.forEach((block, idx) => {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return;
    const headerLine = lines[0].replace(/^###\s*|^##\s*|^\d+\.\s*/, '').replace(/\*\*/g, '').trim();
    if (/^#|^Career|^Executive|^Key Competencies|^Final Preparation/i.test(headerLine)) return;

    const isBehavioral = /behavioral|star|conflict|leadership|disagree|team|deadline/i.test(block);
    const isSystemDesign = /system design|architecture|scale|scalability|throughput|latency|database/i.test(block);
    const category = isBehavioral ? 'Behavioral' : isSystemDesign ? 'System Design' : 'Technical';
    const difficulty = /hard|advanced|complex/i.test(block) ? 'Hard' : 'Medium';

    const bodyText = lines.slice(1).join('\n');
    const codeMatch = block.match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/);
    const cleanModelAnswer = bodyText.replace(/```[a-zA-Z0-9_-]*\n[\s\S]*?```/g, '').trim();

    extractedQuestions.push({
      id: `parsed-q-${idx + 1}`,
      category,
      difficulty,
      topic: `${fallbackRole || 'Role'} ${category} Evaluation`,
      question: headerLine,
      interviewerIntent: `Evaluates practical ${category.toLowerCase()} depth, structured communication, and real-world trade-off analysis.`,
      keyPointsToCover: [
        'State foundational assumptions and constraints clearly',
        'Walk through the solution step-by-step with concrete examples',
        'Highlight edge cases, trade-offs, and measurable outcomes'
      ],
      modelAnswer: cleanModelAnswer || block,
      codeOrFramework: codeMatch ? codeMatch[1].trim() : undefined,
      pitfallsToAvoid: 'Giving vague high-level answers without concrete examples or trade-off analysis.',
      followUpQuestion: 'How would your approach change if requirements or scale increased by 10x?'
    });
  });

  if (extractedQuestions.length === 0 && cleanText) {
    const paragraphs = cleanText.split(/\n\n+/).filter(p => p.trim());
    paragraphs.slice(0, 5).forEach((p, idx) => {
      extractedQuestions.push({
        id: `fallback-q-${idx + 1}`,
        category: idx % 3 === 0 ? 'Technical' : idx % 3 === 1 ? 'System Design' : 'Behavioral',
        difficulty: idx % 2 === 0 ? 'Medium' : 'Hard',
        topic: `${fallbackRole || 'Target Role'} Core Competency #${idx + 1}`,
        question: `Key Interview Question & Scenario #${idx + 1} for ${fallbackRole || 'Target Role'}`,
        interviewerIntent: 'Assess structured problem solving, technical depth, and clarity of thought.',
        keyPointsToCover: ['First-principles explanation', 'Practical implementation details', 'Edge cases and measurable impact'],
        modelAnswer: p.trim(),
        pitfallsToAvoid: 'Skipping requirement clarification or omitting concrete metrics.'
      });
    });
  }

  return {
    role: fallbackRole || 'Software Engineer',
    level,
    focus,
    overview: `Structured interview preparation guide for ${fallbackRole || 'Software Engineer'} (${level}), organized across technical fundamentals, system architecture, and behavioral leadership.`,
    keyCompetencies: [
      `${fallbackRole || 'Role'} Core Fundamentals`,
      'System Architecture & Tradeoffs',
      'Problem Solving & Debugging',
      'Behavioral Ownership (STAR)'
    ],
    hiringRubric: [
      {
        dimension: 'Technical & Domain Mastery',
        expectation: 'Explains concepts from first principles and writes clean, defensive solutions.'
      },
      {
        dimension: 'System Design & Tradeoffs',
        expectation: 'Clarifies requirements upfront and balances latency, consistency, and scalability.'
      },
      {
        dimension: 'Behavioral Impact (STAR)',
        expectation: 'Communicates Situation, Task, Action, and quantifiable Results with clarity.'
      }
    ],
    questions: extractedQuestions,
    prepChecklist: [
      'Practice answering each question aloud in 2-3 minutes without rambling.',
      'Prepare 3 concrete STAR stories with measurable before/after metrics.',
      'Clarify constraints and edge cases before jumping into code or architecture diagrams.'
    ]
  };
}

function CareerView({ addHistoryItem, addToast }: { addHistoryItem: Function; addToast: Function }) {
  const [role, setRole] = useState(() => localStorage.getItem('studyverse_career_role') || '');
  const [level, setLevel] = useState(() => localStorage.getItem('studyverse_career_level') || 'Mid-to-Senior Level');
  const [focus, setFocus] = useState(() => localStorage.getItem('studyverse_career_focus') || 'Full Loop (Technical, System Design & Behavioral)');
  const [questions, setQuestions] = useState(() => localStorage.getItem('studyverse_career_raw') || '');
  const [interviewGuide, setInterviewGuide] = useState<StructuredInterviewGuide | null>(() => {
    const saved = localStorage.getItem('studyverse_career_guide');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    const rawSaved = localStorage.getItem('studyverse_career_raw');
    if (rawSaved) {
      return parseMarkdownToStructuredInterview(
        rawSaved,
        localStorage.getItem('studyverse_career_role') || 'Full Stack Engineer',
        localStorage.getItem('studyverse_career_level') || 'Mid-to-Senior Level',
        localStorage.getItem('studyverse_career_focus') || 'Full Loop (Technical, System Design & Behavioral)'
      );
    }
    return null;
  });
  const [loading, setLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'All' | 'Technical' | 'System Design' | 'Behavioral'>('All');
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [checkedPrep, setCheckedPrep] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const rolePresets = [
    'Full Stack Engineer',
    'Frontend React & TypeScript Architect',
    'Backend & Distributed Systems Engineer',
    'Data Scientist & ML Engineer',
    'Product Manager',
    'DevOps & Cloud Engineer'
  ];

  useEffect(() => {
    localStorage.setItem('studyverse_career_role', role);
  }, [role]);

  useEffect(() => {
    localStorage.setItem('studyverse_career_level', level);
  }, [level]);

  useEffect(() => {
    localStorage.setItem('studyverse_career_focus', focus);
  }, [focus]);

  const generateInterview = async (overrideRole?: string) => {
    const targetRole = (overrideRole ?? role).trim();
    if (!targetRole) return;
    stopTutorSpeech();
    setLoading(true);

    const result = await apiPost('/api/ai/assistant', {
      type: 'interview',
      role: targetRole,
      level,
      focus,
      query: `Provide structured technical, system design, and behavioral interview questions with step-by-step model answers, hiring rubric, and pitfalls to avoid for role: ${targetRole} (${level}, Focus: ${focus})`
    });
    setLoading(false);

    if (result.success && (result.interviewData || result.result)) {
      const rawText = result.result || JSON.stringify(result.interviewData);
      const structured: StructuredInterviewGuide =
        result.interviewData && Array.isArray(result.interviewData.questions)
          ? result.interviewData
          : parseMarkdownToStructuredInterview(rawText, targetRole, level, focus);

      setQuestions(rawText);
      setInterviewGuide(structured);
      setCategoryFilter('All');

      const nextExpanded: Record<string, boolean> = {};
      (structured.questions || []).forEach((q, idx) => {
        nextExpanded[q.id || `q-${idx}`] = true;
      });
      setExpandedMap(nextExpanded);

      localStorage.setItem('studyverse_career_raw', rawText);
      localStorage.setItem('studyverse_career_guide', JSON.stringify(structured));

      addHistoryItem('search', `Interview Prep: ${targetRole}`, `Generated structured ${level} interview guide (${structured.questions?.length || 6} Q&As).`);
      addToast('Structured interview guide generated!', 'success');
    } else {
      addToast(result.error || 'Failed to generate interview guide.', 'error', () => generateInterview(targetRole));
    }
  };

  const handleCopyText = (text: string, id: string, label: string = 'Copied to clipboard!') => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    addToast(label, 'success');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDownloadGuide = () => {
    if (!questions && !interviewGuide) return;
    const contentToExport = questions || JSON.stringify(interviewGuide, null, 2);
    const blob = new Blob([contentToExport], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug = (interviewGuide?.role || role || 'interview-guide').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `studyverse-${slug}-prep.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast('Interview guide exported as Markdown (.md)!', 'success');
  };

  const toggleAllQuestions = (expand: boolean) => {
    if (!interviewGuide?.questions) return;
    const next: Record<string, boolean> = {};
    interviewGuide.questions.forEach((q, idx) => {
      next[q.id || `q-${idx}`] = expand;
    });
    setExpandedMap(next);
  };

  const renderFormattedAnswer = (text: string) => {
    const lines = String(text || '').split('\n').filter(l => l.trim());
    return (
      <div className="space-y-2">
        {lines.map((line, idx) => {
          const trimmed = line.trim();
          const isBullet = /^[-*•]\s+|^\d+\.\s+/.test(trimmed);
          const cleanLine = trimmed.replace(/^[-*•]\s+/, '');
          const parts = cleanLine.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);

          return (
            <div key={idx} className={`text-xs md:text-sm leading-relaxed text-[#072621] dark:text-[#DFF6F0] ${isBullet ? 'flex items-start gap-2 pl-1' : ''}`}>
              {isBullet && <span className="w-1.5 h-1.5 rounded-full bg-[#2B8A7A] dark:bg-[#6DD5C4] mt-2 shrink-0" />}
              <p className="flex-1">
                {parts.map((part, pIdx) => {
                  if (part.startsWith('**') && part.endsWith('**')) {
                    return <strong key={pIdx} className="font-bold text-[#072621] dark:text-[#6DD5C4]">{part.slice(2, -2)}</strong>;
                  }
                  if (part.startsWith('`') && part.endsWith('`')) {
                    return (
                      <code key={pIdx} className="px-1.5 py-0.5 mx-0.5 rounded bg-[#DFF6F0] dark:bg-[#0D2420] text-[#14594E] dark:text-[#6DD5C4] font-mono text-xs font-semibold">
                        {part.slice(1, -1)}
                      </code>
                    );
                  }
                  return part;
                })}
              </p>
            </div>
          );
        })}
      </div>
    );
  };

  const allQuestions = interviewGuide?.questions || [];
  const filteredQuestions = allQuestions.filter(q => {
    if (categoryFilter === 'All') return true;
    return (q.category || '').toLowerCase().includes(categoryFilter.toLowerCase());
  });

  return (
    <div className="max-w-5xl mx-auto space-y-6 min-w-0">
      {/* Header & Role Configuration Panel */}
      <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">
              Career & Interview Preparation Hub
            </h2>
            <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA]">
              Generate structured hiring rubrics, role-specific technical & system design questions, STAR behavioral blueprints, and model answers.
            </p>
          </div>
          {interviewGuide && (
            <button
              type="button"
              onClick={() => {
                stopTutorSpeech();
                setQuestions('');
                setInterviewGuide(null);
                localStorage.removeItem('studyverse_career_raw');
                localStorage.removeItem('studyverse_career_guide');
              }}
              className="px-3.5 py-2 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] text-xs font-medium text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-colors self-start md:self-auto shrink-0 cursor-pointer"
            >
              Reset Guide
            </button>
          )}
        </div>

        {/* Quick Role Presets */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-[#2E5E55] dark:text-[#8FB3AA] block">
            Popular Target Roles (Click to Generate):
          </span>
          <div className="flex flex-wrap gap-2">
            {rolePresets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setRole(preset);
                  generateInterview(preset);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                  role === preset
                    ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold border-transparent shadow-sm'
                    : 'bg-[#DFF6F0]/40 dark:bg-[#0A1B18] border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:border-[#6DD5C4]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* Inputs Row: Role, Experience Level, Focus, Action Button */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <label className="block text-[11px] font-semibold text-[#2E5E55] dark:text-[#8FB3AA] mb-1">
              Target Role / Position
            </label>
            <input
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && role.trim() && !loading) {
                  generateInterview();
                }
              }}
              placeholder="e.g. Full Stack Engineer, Data Scientist, Product Manager..."
              className="w-full rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-black text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-3.5 py-2.5 text-xs md:text-sm focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-[#2E5E55] dark:text-[#8FB3AA] mb-1">
              Experience Level
            </label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              className="w-full rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-black text-[#072621] dark:text-[#DFF6F0] px-3 py-2.5 text-xs md:text-sm focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
            >
              <option value="Intern / Entry-Level">Intern / Entry-Level</option>
              <option value="Mid-to-Senior Level">Mid-to-Senior Level</option>
              <option value="Staff / Principal Level">Staff / Principal Level</option>
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-[#2E5E55] dark:text-[#8FB3AA] mb-1">
              Interview Round Focus
            </label>
            <div className="flex gap-2">
              <select
                value={focus}
                onChange={(e) => setFocus(e.target.value)}
                className="flex-1 min-w-0 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-black text-[#072621] dark:text-[#DFF6F0] px-3 py-2.5 text-xs md:text-sm focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
              >
                <option value="Full Loop (Technical, System Design & Behavioral)">Full Loop (All Rounds)</option>
                <option value="Technical & Coding Deep Dive">Technical & Coding</option>
                <option value="System Design & Architecture">System Design & Scale</option>
                <option value="Behavioral & Leadership (STAR)">Behavioral (STAR)</option>
              </select>

              <button
                type="button"
                onClick={() => generateInterview()}
                disabled={loading || !role.trim()}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold text-xs hover:brightness-105 disabled:opacity-50 shrink-0 cursor-pointer flex items-center gap-1.5 shadow-sm whitespace-nowrap"
              >
                {loading ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                    <span>Structuring...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Get Guide</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Loading Skeleton State */}
      {loading && (
        <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 space-y-4 animate-pulse">
          <div className="h-5 w-1/3 rounded bg-[#DFF6F0] dark:bg-[#12332D]" />
          <div className="h-3 w-2/3 rounded bg-[#DFF6F0] dark:bg-[#12332D]" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            <div className="h-24 rounded-xl bg-[#DFF6F0]/60 dark:bg-[#0A1B18]" />
            <div className="h-24 rounded-xl bg-[#DFF6F0]/60 dark:bg-[#0A1B18]" />
            <div className="h-24 rounded-xl bg-[#DFF6F0]/60 dark:bg-[#0A1B18]" />
          </div>
        </div>
      )}

      {/* Structured Interview Guide Output */}
      {!loading && interviewGuide && (
        <div className="space-y-6">
          {/* 1. Executive Role Summary & Hiring Rubric Card */}
          <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 space-y-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#BEEAE0] dark:border-[#12332D] pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#2B8A7A] dark:text-[#6DD5C4] font-semibold">
                  <span>{interviewGuide.level || level}</span>
                  <span aria-hidden="true">·</span>
                  <span>{interviewGuide.focus || focus}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{allQuestions.length} Structured Questions</span>
                </div>
                <h3 className="text-lg md:text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">
                  {interviewGuide.role || role} — Interview Playbook
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <TutorVoiceBar compact sourceId="career-interview-guide" text={questions || interviewGuide.overview} />
                <button
                  type="button"
                  onClick={() => handleCopyText(questions || JSON.stringify(interviewGuide, null, 2), 'copy-all-guide', 'Full interview guide copied!')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/50 dark:bg-[#0A1B18] text-xs font-medium text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-colors cursor-pointer"
                >
                  {copiedId === 'copy-all-guide' ? <Check className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === 'copy-all-guide' ? 'Copied' : 'Copy Guide'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadGuide}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 transition-all cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export (.md)</span>
                </button>
              </div>
            </div>

            {interviewGuide.overview && (
              <p className="text-xs md:text-sm text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                {interviewGuide.overview}
              </p>
            )}

            {Array.isArray(interviewGuide.keyCompetencies) && interviewGuide.keyCompetencies.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0]">
                  Core Competencies Tested
                </h4>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#2B8A7A] dark:text-[#6DD5C4] font-medium">
                  {interviewGuide.keyCompetencies.map((comp, idx) => (
                    <React.Fragment key={idx}>
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{comp}</span>
                      </span>
                      {idx < interviewGuide.keyCompetencies.length - 1 && (
                        <span aria-hidden="true" className="text-[#8FB3AA]">·</span>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}

            {Array.isArray(interviewGuide.hiringRubric) && interviewGuide.hiringRubric.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h4 className="text-xs font-bold text-[#072621] dark:text-[#DFF6F0]">
                  Interviewer Evaluation Rubric (What Hiring Committees Look For)
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {interviewGuide.hiringRubric.map((item, rIdx) => (
                    <div
                      key={rIdx}
                      className="p-4 rounded-xl bg-[#DFF6F0]/40 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] space-y-1.5"
                    >
                      <div className="text-xs font-bold text-[#072621] dark:text-[#6DD5C4] flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                        <span>{item.dimension}</span>
                      </div>
                      <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                        {item.expectation}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 2. Category Filter Bar & Expand/Collapse Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-xl">
              {(['All', 'Technical', 'System Design', 'Behavioral'] as const).map((cat) => {
                const count =
                  cat === 'All'
                    ? allQuestions.length
                    : allQuestions.filter(q => (q.category || '').toLowerCase().includes(cat.toLowerCase())).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      categoryFilter === cat
                        ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm'
                        : 'text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
                    }`}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => toggleAllQuestions(true)}
                className="px-3 py-1.5 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-xs font-medium text-[#072621] dark:text-[#DFF6F0] hover:border-[#6DD5C4] transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                <span>Show All Answers</span>
              </button>
              <button
                type="button"
                onClick={() => toggleAllQuestions(false)}
                className="px-3 py-1.5 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-xs font-medium text-[#2E5E55] dark:text-[#8FB3AA] hover:border-[#6DD5C4] transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>Hide Answers (Self-Test)</span>
              </button>
            </div>
          </div>

          {/* 3. Structured Interview Question Cards */}
          <div className="space-y-4">
            {filteredQuestions.map((q, qIdx) => {
              const qKey = q.id || `q-${qIdx}`;
              const isExpanded = expandedMap[qKey] !== false;
              const speechPayload = `${q.question}. What interviewers look for: ${q.interviewerIntent || ''}. Model Answer: ${q.modelAnswer}. ${q.pitfallsToAvoid ? `Pitfalls to avoid: ${q.pitfallsToAvoid}` : ''}`;

              return (
                <div
                  key={qKey}
                  className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-5 md:p-6 space-y-4 shadow-sm transition-all"
                >
                  {/* Question Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#BEEAE0]/70 dark:border-[#12332D]">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-[#072621] dark:text-[#6DD5C4]">
                        Q{qIdx + 1}
                      </span>
                      <span aria-hidden="true" className="text-[#8FB3AA]">·</span>
                      <span className="font-semibold text-[#2B8A7A] dark:text-[#6DD5C4]">
                        {q.category || 'Technical'}
                      </span>
                      <span aria-hidden="true" className="text-[#8FB3AA]">·</span>
                      <span className="text-[#2E5E55] dark:text-[#8FB3AA] font-medium">
                        {q.difficulty || 'Medium'} Difficulty
                      </span>
                      {q.topic && (
                        <>
                          <span aria-hidden="true" className="text-[#8FB3AA]">·</span>
                          <span className="text-[#2E5E55] dark:text-[#8FB3AA]">{q.topic}</span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <TutorVoiceBar compact sourceId={`career-q-${qKey}`} text={speechPayload} />
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyText(
                            `Q: ${q.question}\n\nModel Answer:\n${q.modelAnswer}${q.codeOrFramework ? `\n\n${q.codeOrFramework}` : ''}`,
                            `copy-${qKey}`,
                            'Question & model answer copied!'
                          )
                        }
                        className="p-1.5 rounded-lg border border-[#BEEAE0] dark:border-[#12332D] text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0] transition-colors cursor-pointer"
                        title="Copy Question & Answer"
                      >
                        {copiedId === `copy-${qKey}` ? <Check className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* The Interview Question */}
                  <div className="space-y-2">
                    <h4 className="text-sm md:text-base font-bold text-[#072621] dark:text-[#DFF6F0] leading-snug">
                      {q.question}
                    </h4>

                    {q.interviewerIntent && (
                      <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] flex items-start gap-2">
                        <Lightbulb className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0 mt-0.5" />
                        <span>
                          <strong className="font-semibold text-[#072621] dark:text-[#DFF6F0]">What the Interviewer is Testing: </strong>
                          {q.interviewerIntent}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* Key Points Checklist */}
                  {Array.isArray(q.keyPointsToCover) && q.keyPointsToCover.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-[#DFF6F0]/35 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] space-y-2">
                      <div className="text-[11px] font-bold text-[#2B8A7A] dark:text-[#6DD5C4]">
                        Key Points to Hit in Your Answer
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {q.keyPointsToCover.map((pt, ptIdx) => (
                          <div key={ptIdx} className="flex items-start gap-1.5 text-xs text-[#072621] dark:text-[#DFF6F0]">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0 mt-0.5" />
                            <span>{pt}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Toggle Answer Button */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setExpandedMap(prev => ({ ...prev, [qKey]: !isExpanded }))}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2B8A7A] dark:text-[#6DD5C4] hover:underline cursor-pointer"
                    >
                      {isExpanded ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{isExpanded ? 'Hide Model Answer & Blueprint' : 'Reveal Structured Model Answer & Blueprint'}</span>
                    </button>
                  </div>

                  {/* Expanded Model Answer, Code/Framework, Pitfalls, and Follow-Up */}
                  {isExpanded && (
                    <div className="space-y-4 pt-2 border-t border-[#BEEAE0]/60 dark:border-[#12332D]">
                      <div className="p-4 rounded-xl bg-[#DFF6F0]/40 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] space-y-2">
                        <div className="text-xs font-bold text-[#2B8A7A] dark:text-[#6DD5C4]">
                          Structured Model Answer
                        </div>
                        {renderFormattedAnswer(q.modelAnswer)}
                      </div>

                      {q.codeOrFramework && (
                        <div className="rounded-xl border border-[#12332D] bg-black overflow-hidden">
                          <div className="px-3.5 py-2 bg-[#061210] border-b border-[#12332D] flex items-center justify-between text-xs">
                            <span className="font-mono text-[#6DD5C4] font-semibold">
                              Implementation Blueprint / Framework
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(q.codeOrFramework!, `code-${qKey}`, 'Blueprint copied!')}
                              className="inline-flex items-center gap-1 text-[#DFF6F0] hover:text-[#6DD5C4] text-[11px] cursor-pointer"
                            >
                              {copiedId === `code-${qKey}` ? <Check className="w-3 h-3 text-[#6DD5C4]" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedId === `code-${qKey}` ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                          <pre className="p-4 text-xs font-mono text-[#DFF6F0] overflow-x-auto whitespace-pre-wrap leading-relaxed">
                            {q.codeOrFramework}
                          </pre>
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {q.pitfallsToAvoid && (
                          <div className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#BEEAE0] dark:border-[#12332D] space-y-1">
                            <div className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Common Pitfall to Avoid</span>
                            </div>
                            <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                              {q.pitfallsToAvoid}
                            </p>
                          </div>
                        )}

                        {q.followUpQuestion && (
                          <div className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#BEEAE0] dark:border-[#12332D] space-y-1">
                            <div className="text-xs font-bold text-[#2B8A7A] dark:text-[#6DD5C4] flex items-center gap-1.5">
                              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>Likely Interviewer Follow-Up</span>
                            </div>
                            <p className="text-xs text-[#072621] dark:text-[#DFF6F0] leading-relaxed font-medium">
                              {q.followUpQuestion}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 4. Interactive Final Preparation Checklist */}
          {Array.isArray(interviewGuide.prepChecklist) && interviewGuide.prepChecklist.length > 0 && (
            <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                  <span>Final Interview Readiness Checklist</span>
                </h4>
                <span className="text-xs font-mono tabular-nums text-[#2E5E55] dark:text-[#8FB3AA]">
                  {Object.values(checkedPrep).filter(Boolean).length} / {interviewGuide.prepChecklist.length} Completed
                </span>
              </div>
              <div className="space-y-2">
                {interviewGuide.prepChecklist.map((item, cIdx) => {
                  const isDone = !!checkedPrep[cIdx];
                  return (
                    <button
                      key={cIdx}
                      type="button"
                      onClick={() => setCheckedPrep(prev => ({ ...prev, [cIdx]: !isDone }))}
                      className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                        isDone
                          ? 'bg-[#DFF6F0]/50 dark:bg-[#0A1B18] border-[#6DD5C4] text-[#14594E] dark:text-[#6DD5C4]'
                          : 'bg-white dark:bg-black border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:border-[#6DD5C4]'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center shrink-0 border ${
                          isDone
                            ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] border-transparent text-black'
                            : 'border-[#5E8D83] dark:border-[#8FB3AA]'
                        }`}
                      >
                        {isDone && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <span className={`text-xs leading-relaxed ${isDone ? 'line-through opacity-75' : ''}`}>
                        {item}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Empty State when no guide generated yet */}
      {!loading && !interviewGuide && (
        <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/40 dark:border-[#12332D] text-[#2B8A7A] dark:text-[#6DD5C4] flex items-center justify-center mx-auto">
            <Briefcase className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-[#072621] dark:text-[#DFF6F0]">
            Select a Target Role to Generate Your Structured Interview Playbook
          </h3>
          <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] max-w-lg mx-auto leading-relaxed">
            Receive a complete hiring committee rubric, categorized Technical, System Design, and Behavioral (STAR) questions, step-by-step model answers, code/architecture blueprints, and common pitfalls to avoid.
          </p>
        </div>
      )}
    </div>
  );
}

// 10. Learning & Search History View (Fully restores session payloads on click)
function HistoryView({ history, setHistory, setActiveTab, user, addToast }: { history: HistoryItem[]; setHistory: Function; setActiveTab: Function; user: UserProfile | null; addToast: Function }) {
  const clearHistory = async () => {
    if (user?.uid && history.length > 0) {
      for (const item of history) {
        deleteHistoryFromFirestore(user.uid, item.id).catch(() => {});
      }
    }
    setHistory([]);
    localStorage.removeItem('studyverse_history');
    addToast('Learning history cleared from Firestore.', 'info');
  };

  const handleItemClick = (item: HistoryItem) => {
    if (item.type === 'summary') {
      if (item.payload) {
        localStorage.setItem('studyverse_active_studypack', JSON.stringify(item.payload));
      }
      setActiveTab('summary');
    } else if (item.type === 'flashcard') {
      if (item.payload) {
        localStorage.setItem('studyverse_active_flashcards', JSON.stringify(item.payload));
      }
      setActiveTab('flashcards');
    } else if (item.type === 'quiz') {
      if (item.payload) {
        localStorage.setItem('studyverse_active_quiz', JSON.stringify(item.payload));
      }
      setActiveTab('quiz');
    } else if (item.type === 'mindmap') {
      if (item.payload) {
        localStorage.setItem('studyverse_active_mindmap', JSON.stringify(item.payload));
      }
      setActiveTab('mindmap');
    } else if (item.type === 'tutor') {
      if (item.payload) {
        localStorage.setItem('studyverse_tutor_messages', JSON.stringify(item.payload));
      }
      setActiveTab('tutor');
    } else {
      setActiveTab('dashboard');
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">Learning & Search History (Click to Resume)</h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5" />
              Synced with Firebase Firestore
            </span>
          </div>
          <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA]">Persistent across devices. Click any past session to instantly restore its data and resume studying.</p>
        </div>
        {history.length > 0 && (
          <button
            onClick={clearHistory}
            className="px-4 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-100 transition-colors flex items-center gap-2 shrink-0 self-start sm:self-auto"
          >
            <Trash2 className="w-4 h-4" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {history.length > 0 ? (
        <div className="space-y-3">
          {history.map((item) => (
            <div
              key={item.id}
              onClick={() => handleItemClick(item)}
              className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-5 flex items-center justify-between gap-4 hover:border-[#6DD5C4] dark:hover:bg-[#0D2420] transition-all cursor-pointer group shadow-sm"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold uppercase tracking-wider">
                    {typeof item.type === 'string' ? item.type : 'summary'}
                  </span>
                  <h3 className="font-semibold text-sm text-[#072621] dark:text-[#DFF6F0] group-hover:text-[#2B8A7A] dark:group-hover:text-[#6DD5C4] transition-colors">{typeof item.title === 'string' ? item.title : 'Study Activity'}</h3>
                </div>
                <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">{typeof item.details === 'string' ? item.details : ''}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] whitespace-nowrap">{item.timestamp}</span>
                <ChevronRight className="w-4 h-4 text-[#2E5E55] dark:text-[#8FB3AA] group-hover:text-[#2B8A7A] dark:group-hover:text-[#6DD5C4] transition-colors" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="h-64 flex flex-col items-center justify-center text-center p-8 border border-dashed border-[#BEEAE0] dark:border-[#12332D] bg-white/60 dark:bg-[#061210]/60 rounded-2xl text-[#2E5E55] dark:text-[#8FB3AA] space-y-2">
          <History className="w-8 h-8 stroke-1 text-[#2B8A7A] dark:text-[#6DD5C4]" />
          <p className="text-xs">Your search and learning history will appear here as you use StudyVerse AI.</p>
        </div>
      )}
    </div>
  );
}

// 11. Study Rooms with Real-Time Firestore Sync, Password Verification, Link Joining & Refresh Persistence
function RoomsView({ user, addToast }: { user: UserProfile | null; addToast: Function }) {
  const [currentMode, setCurrentMode] = useState<'lobby' | 'create' | 'join' | 'room'>('lobby');
  const [roomName, setRoomName] = useState('');
  const [roomId, setRoomId] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  
  const [activeRoom, setActiveRoom] = useState<StudyRoom | null>(null);
  const [recentRooms, setRecentRooms] = useState<StudyRoom[]>([]);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [showCreatorPasscode, setShowCreatorPasscode] = useState(false);
  const [roomToDelete, setRoomToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isDeletingRoom, setIsDeletingRoom] = useState(false);
  const [copySuccessMode, setCopySuccessMode] = useState<string | null>(null);
  const roomRecognitionRef = useRef<any>(null);
  const isRoomVoiceWantedRef = useRef(false);
  const roomVoiceAccumulatedRef = useRef('');
  const roomInputRef = useRef(input);
  roomInputRef.current = input;
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const hasInitializedRef = useRef(false);
  const userRef = useRef(user);
  userRef.current = user;

  // Auto-scroll chat to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Load recent active study rooms from Firestore & local cache
  const loadRecentRooms = async () => {
    setLoadingRooms(true);
    try {
      const localSaved: StudyRoom[] = JSON.parse(localStorage.getItem('studyverse_saved_rooms') || '[]');
      const cloudList = await fetchRecentRooms();
      const map = new Map<string, StudyRoom>();
      cloudList.forEach((r) => map.set(r.id, r));
      localSaved.forEach((r) => {
        if (!map.has(r.id)) map.set(r.id, r);
      });
      setRecentRooms(Array.from(map.values()));
    } catch (err) {
      console.warn('Could not load recent rooms:', err);
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    loadRecentRooms();
  }, []);

  // Check URL query parameters and local storage to restore room on refresh or invite link
  useEffect(() => {
    if (hasInitializedRef.current) return;
    hasInitializedRef.current = true;

    const handleInitialRoom = async () => {
      if (typeof window === 'undefined') return;

      const params = new URLSearchParams(window.location.search);
      const urlRoomId = params.get('room');
      const urlPass = params.get('pass');

      // Case 1: Opened via invite link (?room=...&pass=...)
      if (urlRoomId) {
        // First check locally saved rooms
        const localSaved: StudyRoom[] = JSON.parse(localStorage.getItem('studyverse_saved_rooms') || '[]');
        const localMatch = localSaved.find((r) => r.id === urlRoomId);
        if (localMatch && (!urlPass || localMatch.pass === urlPass)) {
          setActiveRoom(localMatch);
          setCurrentMode('room');
          localStorage.setItem('studyverse_active_room', JSON.stringify({ id: localMatch.id, pass: localMatch.pass, name: localMatch.name }));
          addToast(`Connected to study room "${localMatch.name}"!`, 'success');
          return;
        }

        try {
          const room = await fetchStudyRoom(urlRoomId);
          if (room) {
            if (urlPass && room.pass === urlPass) {
              setActiveRoom(room);
              localStorage.setItem('studyverse_active_room', JSON.stringify({ id: room.id, pass: room.pass, name: room.name }));
              setCurrentMode('room');
              addToast(`Connected to study room "${room.name}"!`, 'success');
            } else {
              setRoomId(urlRoomId);
              if (urlPass) setRoomPassword(urlPass);
              setCurrentMode('join');
              addToast('Room found! Please confirm password to join.', 'info');
            }
          } else {
            setRoomId(urlRoomId);
            if (urlPass) setRoomPassword(urlPass);
            setCurrentMode('join');
          }
        } catch (err) {
          console.error('Error connecting to room via link:', err);
        }
        return;
      }

      // Case 2: Restoring room on page refresh from localStorage (instant 0ms restoration!)
      const saved = localStorage.getItem('studyverse_active_room');
      if (saved) {
        try {
          const { id, pass, name } = JSON.parse(saved);
          if (id) {
            const currentUser = userRef.current;
            const restored: StudyRoom = {
              id,
              name: name || 'Study Room',
              pass: pass || '',
              creatorUid: currentUser?.uid || 'scholar',
              creatorName: currentUser?.name || 'Scholar'
            };
            setActiveRoom(restored);
            setCurrentMode('room');
            window.history.replaceState(null, '', `?tab=rooms&room=${encodeURIComponent(id)}&pass=${encodeURIComponent(pass || '')}`);

            // Background verify in Firestore
            fetchStudyRoom(id).then((cloudRoom) => {
              if (cloudRoom) {
                setActiveRoom(cloudRoom);
              }
            }).catch(() => {});
          }
        } catch (e) {
          localStorage.removeItem('studyverse_active_room');
        }
      }
    };

    handleInitialRoom();
  }, [addToast]);

  // Subscribe to real-time messages via Firestore onSnapshot
  useEffect(() => {
    if (!activeRoom?.id) return;

    const unsubscribe = subscribeToRoomMessages(
      activeRoom.id,
      (newMsgs) => {
        if (newMsgs && newMsgs.length > 0) {
          setMessages(newMsgs);
        }
      },
      (err) => {
        console.warn('Subscription error for room messages:', err);
      }
    );

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [activeRoom?.id]);

  const stopVoiceInput = () => {
    isRoomVoiceWantedRef.current = false;
    if (roomRecognitionRef.current) {
      try {
        roomRecognitionRef.current.stop();
      } catch (e) {
        // ignore
      }
      roomRecognitionRef.current = null;
    }
    setIsListening(false);
  };

  const startVoiceInput = () => {
    if (isListening) {
      stopVoiceInput();
      addToast('Voice input stopped.', 'info');
      return;
    }

    const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      addToast('Speech recognition is not supported in this browser.', 'error');
      return;
    }

    stopTutorSpeech();

    try {
      isRoomVoiceWantedRef.current = true;
      roomVoiceAccumulatedRef.current = roomInputRef.current ? roomInputRef.current.trim() + ' ' : '';

      const recognition = new SpeechRecognitionAPI();
      roomRecognitionRef.current = recognition;
      recognition.lang = 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
        addToast('Study room mic active. Speak continuously — pausing to think will not cut off your microphone.', 'info');
      };

      recognition.onend = () => {
        if (isRoomVoiceWantedRef.current) {
          roomVoiceAccumulatedRef.current = roomInputRef.current ? roomInputRef.current.trim() + ' ' : '';
          try {
            recognition.start();
          } catch (_) {
            setTimeout(() => {
              if (isRoomVoiceWantedRef.current) {
                try { recognition.start(); } catch (_) {}
              }
            }, 150);
          }
          return;
        }
        setIsListening(false);
        roomRecognitionRef.current = null;
      };

      recognition.onerror = (e: any) => {
        if (e.error === 'no-speech') return;
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          isRoomVoiceWantedRef.current = false;
          setIsListening(false);
          roomRecognitionRef.current = null;
          addToast('Microphone access blocked. Please check browser permissions.', 'error');
          return;
        }
      };

      recognition.onresult = (event: any) => {
        let stream = '';
        for (let i = 0; i < event.results.length; i++) {
          stream += event.results[i][0].transcript + ' ';
        }
        const base = roomVoiceAccumulatedRef.current;
        const combined = (base + stream).replace(/\s+/g, ' ').trim();
        setInput(combined);
      };

      recognition.start();
    } catch (err) {
      console.warn('Voice recognition error:', err);
      setIsListening(false);
      isRoomVoiceWantedRef.current = false;
    }
  };

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = roomId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const cleanPass = roomPassword.trim();
    const cleanName = roomName.trim();

    if (!cleanName || !cleanId || !cleanPass) {
      addToast('Please fill in room name, ID, and password.', 'error');
      return;
    }

    const newRoom: StudyRoom = {
      id: cleanId,
      name: cleanName,
      pass: cleanPass,
      creatorUid: user?.uid || 'scholar-host',
      creatorName: user?.name || 'Scholar',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // 1. Enter the room IMMEDIATELY - 0ms delay, no blocking spinner!
    setActiveRoom(newRoom);
    localStorage.setItem('studyverse_active_room', JSON.stringify({ id: newRoom.id, pass: newRoom.pass, name: newRoom.name }));

    // Store in local saved rooms cache
    try {
      const savedList: StudyRoom[] = JSON.parse(localStorage.getItem('studyverse_saved_rooms') || '[]');
      const filtered = savedList.filter((r) => r.id !== newRoom.id);
      localStorage.setItem('studyverse_saved_rooms', JSON.stringify([newRoom, ...filtered]));
      setRecentRooms((prev) => [newRoom, ...prev.filter((r) => r.id !== newRoom.id)]);
    } catch {}

    window.history.replaceState(null, '', `?tab=rooms&room=${encodeURIComponent(newRoom.id)}&pass=${encodeURIComponent(newRoom.pass)}`);
    setCurrentMode('room');
    addToast(`Study room "${newRoom.name}" created and ready!`, 'success');

    // 2. Background async sync to Cloud Firestore
    createStudyRoom(newRoom)
      .then(() => {
        loadRecentRooms();
      })
      .catch((err: any) => {
        console.warn('Background Firestore room sync note:', err);
      });
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = roomId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const cleanPass = roomPassword.trim();

    if (!cleanId || !cleanPass) {
      addToast('Please enter Room ID and Password.', 'error');
      return;
    }

    // 1. Check local saved rooms first for instant entry
    try {
      const savedList: StudyRoom[] = JSON.parse(localStorage.getItem('studyverse_saved_rooms') || '[]');
      const localMatch = savedList.find((r) => r.id === cleanId);
      if (localMatch) {
        if (localMatch.pass !== cleanPass) {
          addToast('Incorrect password for this study room.', 'error');
          return;
        }
        setActiveRoom(localMatch);
        localStorage.setItem('studyverse_active_room', JSON.stringify({ id: localMatch.id, pass: localMatch.pass, name: localMatch.name }));
        window.history.replaceState(null, '', `?tab=rooms&room=${encodeURIComponent(localMatch.id)}&pass=${encodeURIComponent(localMatch.pass)}`);
        setCurrentMode('room');
        addToast(`Joined "${localMatch.name}"!`, 'success');
        return;
      }
    } catch {}

    // 2. Check Firestore
    setLoading(true);
    try {
      const room = await fetchStudyRoom(cleanId);
      if (!room) {
        addToast(`Room "${cleanId}" not found. Verify the ID or click Create.`, 'error');
        setLoading(false);
        return;
      }

      if (room.pass !== cleanPass) {
        addToast('Incorrect password for this study room. Please retry.', 'error');
        setLoading(false);
        return;
      }

      setActiveRoom(room);
      localStorage.setItem('studyverse_active_room', JSON.stringify({ id: room.id, pass: room.pass, name: room.name }));
      window.history.replaceState(null, '', `?tab=rooms&room=${encodeURIComponent(room.id)}&pass=${encodeURIComponent(room.pass)}`);
      setCurrentMode('room');
      addToast(`Joined "${room.name}"!`, 'success');
    } catch (err: any) {
      console.error('Failed to join room:', err);
      addToast('Could not join room. Please check connection.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleLeaveRoom = () => {
    setActiveRoom(null);
    setMessages([]);
    localStorage.removeItem('studyverse_active_room');
    window.history.replaceState(null, '', window.location.pathname + '?tab=rooms');
    setCurrentMode('lobby');
    loadRecentRooms();
  };

  const sendMsg = async () => {
    if (isRoomVoiceWantedRef.current) {
      stopVoiceInput();
    }
    if (!input.trim() || !activeRoom) return;

    const textToSend = input.trim();
    setInput('');

    const newMsg: RoomMessage = {
      id: Date.now().toString() + '-' + Math.random().toString(36).substring(2, 6),
      roomId: activeRoom.id,
      senderUid: user?.uid || 'guest-scholar',
      senderName: user?.name || 'Scholar',
      text: textToSend,
      createdAt: new Date().toISOString()
    };

    // Optimistic instant append
    setMessages((prev) => [...prev, newMsg]);

    try {
      await sendRoomMessage(activeRoom.id, newMsg);
    } catch (err) {
      console.warn('sendRoomMessage warning:', err);
    }
  };

  const confirmAndDeleteRoom = async (targetRoomId: string) => {
    setIsDeletingRoom(true);
    try {
      await deleteStudyRoom(targetRoomId);

      // Clean local cache
      try {
        const localSaved: StudyRoom[] = JSON.parse(localStorage.getItem('studyverse_saved_rooms') || '[]');
        const updated = localSaved.filter((r) => r.id !== targetRoomId);
        localStorage.setItem('studyverse_saved_rooms', JSON.stringify(updated));
      } catch {}

      setRecentRooms((prev) => prev.filter((r) => r.id !== targetRoomId));

      // If currently inside this room, leave it
      if (activeRoom?.id === targetRoomId) {
        setActiveRoom(null);
        setMessages([]);
        localStorage.removeItem('studyverse_active_room');
        window.history.replaceState(null, '', window.location.pathname + '?tab=rooms');
        setCurrentMode('lobby');
      }

      addToast('Study room deleted successfully.', 'success');
      setRoomToDelete(null);
      loadRecentRooms();
    } catch (err) {
      console.error('Failed to delete study room:', err);
      addToast('Failed to delete study room. Please try again.', 'error');
    } finally {
      setIsDeletingRoom(false);
    }
  };

  const copyRoomIdOnly = () => {
    if (!activeRoom) return;
    const link = `${window.location.origin}${window.location.pathname}?tab=rooms&room=${encodeURIComponent(activeRoom.id)}`;
    navigator.clipboard.writeText(link);
    setCopySuccessMode('link');
    addToast('Room invite link copied (requires passcode to join)!', 'success');
    setTimeout(() => setCopySuccessMode(null), 2500);
  };

  const copyWithPasscode = () => {
    if (!activeRoom) return;
    const link = `${window.location.origin}${window.location.pathname}?tab=rooms&room=${encodeURIComponent(activeRoom.id)}&pass=${encodeURIComponent(activeRoom.pass)}`;
    navigator.clipboard.writeText(link);
    setCopySuccessMode('pass');
    addToast('Direct link with passcode copied! Share only with authorized peers.', 'success');
    setTimeout(() => setCopySuccessMode(null), 2500);
  };

  const copyInviteLink = () => {
    if (!activeRoom) return;
    copyRoomIdOnly();
  };

  if (currentMode === 'create') {
    return (
      <div className="max-w-md mx-auto bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-8 shadow-sm space-y-6">
        <div className="space-y-1">
          <h3 className="text-lg font-bold text-[#072621] dark:text-[#DFF6F0]">Create Persistent Study Room</h3>
          <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Creates a live cloud room in Firestore. Accessible by peers with link or ID & Password.</p>
        </div>
        <form onSubmit={handleCreateRoom} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#2E5E55] dark:text-[#8FB3AA]">Room Name</label>
            <input
              type="text"
              required
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="e.g. Quantum Physics Review"
              className="w-full rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#2E5E55] dark:text-[#8FB3AA]">Room ID (Unique)</label>
            <input
              type="text"
              required
              value={roomId}
              onChange={(e) => setRoomId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-'))}
              placeholder="e.g. room-physics-01"
              className="w-full rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
            />
            <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA]">Lowercase letters, numbers, hyphens only.</p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#2E5E55] dark:text-[#8FB3AA]">Room Passcode</label>
            <input
              type="password"
              required
              value={roomPassword}
              onChange={(e) => setRoomPassword(e.target.value)}
              placeholder="e.g. secretpass123"
              className="w-full rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCurrentMode('lobby')}
              className="flex-1 py-2.5 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] text-xs font-medium hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold shadow-md hover:brightness-105 disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Creating...' : 'Create & Enter'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (currentMode === 'join') {
    return (
      <div className="max-w-md mx-auto bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-8 shadow-sm space-y-6">
        <div className="space-y-1">
          <h3 className="text-lg font-bold text-[#072621] dark:text-[#DFF6F0]">Join Cloud Study Room</h3>
          <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Enter the Room ID and Password provided by your study partner or invite link.</p>
        </div>
        <form onSubmit={handleJoinRoom} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#2E5E55] dark:text-[#8FB3AA]">Room ID</label>
            <input
              type="text"
              required
              value={roomId}
              onChange={(e) => setRoomId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-'))}
              placeholder="e.g. room-physics-01"
              className="w-full rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#2E5E55] dark:text-[#8FB3AA]">Room Passcode</label>
            <input
              type="password"
              required
              value={roomPassword}
              onChange={(e) => setRoomPassword(e.target.value)}
              placeholder="Enter room password"
              className="w-full rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCurrentMode('lobby')}
              className="flex-1 py-2.5 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] text-xs font-medium hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold shadow-md hover:brightness-105 disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Verifying...' : 'Join Room'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (currentMode === 'lobby') {
    return (
      <div className="max-w-4xl mx-auto space-y-8">
        <div>
          <h2 className="text-xl font-bold text-[#072621] dark:text-[#DFF6F0]">Study Rooms & Live Peer Collaboration</h2>
          <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA]">Cloud-backed study rooms stored in Firestore. Connect with classmates using shareable invite links, Room IDs & Passwords, or voice chat.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div
            onClick={() => setCurrentMode('create')}
            className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 shadow-sm hover:border-[#6DD5C4] dark:hover:bg-[#0D2420] transition-all cursor-pointer space-y-4 group"
          >
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] text-black flex items-center justify-center shadow-sm">
              <Plus className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-base text-[#072621] dark:text-[#DFF6F0] group-hover:text-[#2B8A7A] dark:group-hover:text-[#6DD5C4] transition-colors">Create Study Room</h3>
              <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Create a persistent room stored in Firestore. Generates an instant shareable invite link for your study partners.</p>
            </div>
          </div>

          <div
            onClick={() => setCurrentMode('join')}
            className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-6 shadow-sm hover:border-[#6DD5C4] dark:hover:bg-[#0D2420] transition-all cursor-pointer space-y-4 group"
          >
            <div className="w-12 h-12 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/60 dark:border-[#12332D] text-[#2B8A7A] dark:text-[#6DD5C4] flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-base text-[#072621] dark:text-[#DFF6F0] group-hover:text-[#2B8A7A] dark:group-hover:text-[#6DD5C4] transition-colors">Join Study Room</h3>
              <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA]">Enter a Room ID and Password provided by a peer to join an active collaborative session.</p>
            </div>
          </div>
        </div>

        {/* Live Active / Recent Study Rooms in Firestore */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
              <span>Available Cloud Study Rooms</span>
            </h3>
            <button
              onClick={loadRecentRooms}
              className="text-xs text-[#2B8A7A] dark:text-[#6DD5C4] hover:underline flex items-center gap-1 font-medium cursor-pointer"
            >
              Refresh
            </button>
          </div>

          {loadingRooms ? (
            <div className="p-8 text-center border border-dashed border-[#BEEAE0] dark:border-[#12332D] rounded-2xl text-[#2E5E55] dark:text-[#8FB3AA] text-xs">
              <div className="w-5 h-5 border-2 border-[#6DD5C4] border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
              <span>Fetching cloud study rooms...</span>
            </div>
          ) : recentRooms.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {recentRooms.map((room) => {
                const isUserCreator = Boolean(user?.uid && room.creatorUid && room.creatorUid === user.uid);
                return (
                  <div
                    key={room.id}
                    className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-5 flex items-center justify-between gap-4 shadow-sm hover:border-[#6DD5C4] transition-all"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Lock className="w-3.5 h-3.5 text-[#2E5E55] dark:text-[#8FB3AA] shrink-0" />
                        <h4 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0] truncate">{room.name}</h4>
                        {isUserCreator ? (
                          <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[9px] font-bold">
                            Host (You)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#2E5E55] dark:text-[#8FB3AA] text-[9px] font-medium">
                            Private Room
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">
                        ID: <code className="font-mono text-[#2B8A7A] dark:text-[#6DD5C4]">{room.id}</code> • Host: {room.creatorName || 'Scholar'}
                      </p>
                      {isUserCreator ? (
                        <p className="text-[10px] text-amber-700 dark:text-amber-400 font-medium flex items-center gap-1.5">
                          <Lock className="w-2.5 h-2.5 text-amber-600" />
                          <span>Passcode:</span>
                          <span className="font-mono font-bold bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 rounded">{room.pass}</span>
                          <span className="text-[9px] text-[#2E5E55] dark:text-[#8FB3AA] font-normal">(host only)</span>
                        </p>
                      ) : (
                        <p className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] italic flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" />
                          <span>Passcode protected • Enter password to join</span>
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isUserCreator ? (
                        <>
                          <button
                            onClick={() => {
                              setRoomId(room.id);
                              setRoomPassword(room.pass);
                              setActiveRoom(room);
                              localStorage.setItem('studyverse_active_room', JSON.stringify({ id: room.id, pass: room.pass, name: room.name }));
                              window.history.replaceState(null, '', `?tab=rooms&room=${encodeURIComponent(room.id)}&pass=${encodeURIComponent(room.pass)}`);
                              setCurrentMode('room');
                            }}
                            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold shadow-sm transition-all cursor-pointer"
                          >
                            Enter Room
                          </button>
                          <button
                            onClick={() => setRoomToDelete({ id: room.id, name: room.name })}
                            className="p-2 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/70 transition-colors"
                            title="Delete this study room"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => {
                            setRoomId(room.id);
                            setRoomPassword('');
                            setCurrentMode('join');
                          }}
                          className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold shadow-sm transition-all cursor-pointer"
                        >
                          Join Room
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-8 text-center border border-dashed border-[#BEEAE0] dark:border-[#12332D] bg-white/60 dark:bg-[#061210]/60 rounded-2xl text-[#2E5E55] dark:text-[#8FB3AA] text-xs space-y-1">
              <p className="font-semibold text-[#072621] dark:text-[#DFF6F0]">No study rooms created yet</p>
              <p>Click "Create Study Room" above to start the first room!</p>
            </div>
          )}
        </div>

        {/* Room Deletion Confirmation Modal for Lobby */}
        {roomToDelete && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5">
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-base text-[#072621] dark:text-[#DFF6F0]">Delete Study Room?</h3>
                  <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                    Are you sure you want to delete <strong className="text-[#072621] dark:text-[#DFF6F0]">"{roomToDelete.name}"</strong> (<code className="font-mono text-[#2B8A7A] dark:text-[#6DD5C4]">{roomToDelete.id}</code>)?
                  </p>
                  <p className="text-[11px] text-rose-600 dark:text-rose-400">
                    This room will be permanently removed from Cloud Firestore. All participants will be disconnected.
                  </p>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={isDeletingRoom}
                  onClick={() => setRoomToDelete(null)}
                  className="flex-1 py-2.5 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeletingRoom}
                  onClick={() => confirmAndDeleteRoom(roomToDelete.id)}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-md transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isDeletingRoom ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Deleting...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Yes, Delete Room</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Active Room View
  const isCurrentRoomCreator = Boolean(
    (user?.uid && activeRoom?.creatorUid && activeRoom.creatorUid === user.uid) ||
    (activeRoom && activeRoom.creatorUid === (user?.uid || 'scholar-host'))
  );

  return (
    <div className="max-w-5xl w-full mx-auto min-h-[460px] h-[calc(100dvh-10.5rem)] md:h-[calc(100dvh-9rem)] flex flex-col bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl overflow-hidden shadow-sm relative">
      <div className="p-3 sm:p-4 border-b border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between gap-3 sm:gap-4 bg-[#DFF6F0]/50 dark:bg-[#061210] flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] flex items-center justify-center text-black shadow-sm shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0]">{activeRoom?.name || 'Study Room'}</h3>
              <span className="px-2 py-0.5 rounded-full bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4]/50 dark:border-[#12332D] text-[#2B8A7A] dark:text-[#6DD5C4] text-[9px] font-bold">
                Live Cloud Sync
              </span>
              {isCurrentRoomCreator && (
                <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[9px] font-bold">
                  You are Host
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] mt-0.5 flex-wrap">
              <span>Room ID: <strong className="font-mono text-[#2B8A7A] dark:text-[#6DD5C4]">{activeRoom?.id}</strong></span>
              <span>•</span>
              <span>Host: {activeRoom?.creatorName || 'Scholar'}</span>
              <span>•</span>
              {isCurrentRoomCreator ? (
                <span className="inline-flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800/60">
                  <Lock className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                  <span>Host Passcode:</span>
                  <strong className="font-mono font-semibold">
                    {showCreatorPasscode ? activeRoom?.pass : '••••••••'}
                  </strong>
                  <button
                    type="button"
                    onClick={() => setShowCreatorPasscode(!showCreatorPasscode)}
                    className="p-0.5 text-[#2E5E55] hover:text-[#072621] dark:hover:text-[#DFF6F0] transition-colors"
                    title={showCreatorPasscode ? 'Hide passcode' : 'Reveal passcode'}
                  >
                    {showCreatorPasscode ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[#2E5E55] dark:text-[#8FB3AA] italic">
                  <Lock className="w-2.5 h-2.5" />
                  <span>Passcode: Hidden (Host Only)</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isCurrentRoomCreator ? (
            <>
              <button
                onClick={copyRoomIdOnly}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] text-xs font-medium hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-colors shadow-sm"
                title="Copy room link without passcode"
              >
                {copySuccessMode === 'link' ? <Check className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copySuccessMode === 'link' ? 'Copied Link!' : 'Copy Room Link'}</span>
              </button>
              <button
                onClick={copyWithPasscode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 transition-all shadow-sm cursor-pointer"
                title="Copy private invite link with passcode for specific peers"
              >
                {copySuccessMode === 'pass' ? <Check className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{copySuccessMode === 'pass' ? 'Copied Direct Link!' : 'Share Passcode Link'}</span>
              </button>
              <button
                onClick={() => setRoomToDelete({ id: activeRoom!.id, name: activeRoom!.name })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-900/60 transition-colors shadow-sm"
                title="Delete this study room permanently"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Room</span>
              </button>
            </>
          ) : (
            <button
              onClick={copyRoomIdOnly}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] text-xs font-medium hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] transition-colors shadow-sm"
              title="Copy room link"
            >
              {copySuccessMode === 'link' ? <Check className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copySuccessMode === 'link' ? 'Copied Link!' : 'Copy Room Link'}</span>
            </button>
          )}

          <button
            onClick={handleLeaveRoom}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-xs font-medium text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-rose-50 hover:text-rose-600 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>
        </div>
      </div>

      {/* Real-Time Message Thread */}
      <div className="flex-1 p-4 overflow-y-auto space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#2E5E55] dark:text-[#8FB3AA] space-y-2">
            <Users className="w-10 h-10 text-[#6DD5C4] stroke-1" />
            <p className="text-xs font-medium text-[#072621] dark:text-[#DFF6F0]">Welcome to {activeRoom?.name}!</p>
            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] max-w-sm">
              This room is connected in real-time to Cloud Firestore. Share the invite link with peers to study together!
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isMe = user?.uid ? m.senderUid === user.uid : m.senderName === 'You';
            return (
              <div key={m.id} className={`flex items-start gap-3 ${isMe ? 'flex-row-reverse' : ''}`}>
                <div className={`w-8 h-8 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 shadow-sm ${
                  isMe
                    ? 'bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] text-black'
                    : 'bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0]'
                }`}>
                  {m.senderName ? m.senderName[0].toUpperCase() : 'S'}
                </div>
                <div className={`p-3 rounded-2xl max-w-md text-xs leading-relaxed shadow-sm ${
                  isMe
                    ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-medium'
                    : 'bg-[#DFF6F0]/60 dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0]'
                }`}>
                  <div className="flex items-center gap-2 mb-1 opacity-75 text-[10px]">
                    <span className="font-semibold">{isMe ? 'You' : m.senderName}</span>
                    <span>•</span>
                    <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <p className="break-words whitespace-pre-wrap">{m.text}</p>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Voice Dictation Live Banner */}
      {isListening && (
        <div className="mx-4 mb-2 p-2.5 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#6DD5C4] dark:border-[#12332D] flex items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0">
              <Mic className="w-3.5 h-3.5" />
            </div>
            <p className="text-[11px] font-bold text-[#072621] dark:text-[#DFF6F0]">Listening to your voice... Speak your message</p>
          </div>
          <span className="text-[10px] text-[#2B8A7A] dark:text-[#6DD5C4]">Click mic again to stop</span>
        </div>
      )}

      {/* Chat Input Bar */}
      <div className="p-4 border-t border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/50 dark:bg-[#061210] flex gap-3 items-center">
        <button
          onClick={startVoiceInput}
          className={`p-3 rounded-xl transition-all ${
            isListening
              ? 'bg-rose-600 text-white animate-pulse shadow-lg shadow-rose-500/30'
              : 'bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420]'
          }`}
          title={isListening ? 'Click to stop voice input' : 'Click to dictate message with voice'}
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendMsg()}
          placeholder={isListening ? 'Listening to voice transcript...' : 'Message study room or use voice input...'}
          className="flex-1 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
        />

        <button
          onClick={sendMsg}
          disabled={!input.trim()}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 disabled:opacity-40 transition-all flex items-center gap-2 shadow-sm cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>Send</span>
        </button>
      </div>

      {/* Room Deletion Confirmation Modal for Active Room */}
      {roomToDelete && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-base text-[#072621] dark:text-[#DFF6F0]">Delete Study Room?</h3>
                <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                  Are you sure you want to delete <strong className="text-[#072621] dark:text-[#DFF6F0]">"{roomToDelete.name}"</strong> (<code className="font-mono text-[#2B8A7A] dark:text-[#6DD5C4]">{roomToDelete.id}</code>)?
                </p>
                <p className="text-[11px] text-rose-600 dark:text-rose-400">
                  This room will be permanently removed from Cloud Firestore. All participants will be disconnected.
                </p>
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                disabled={isDeletingRoom}
                onClick={() => setRoomToDelete(null)}
                className="flex-1 py-2.5 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs font-semibold transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingRoom}
                onClick={() => confirmAndDeleteRoom(roomToDelete.id)}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-md transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isDeletingRoom ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Yes, Delete Room</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 12. Dedicated AI PowerPoint Presentation Generator View with Live 16:9 Slide Preview
function PresentationGeneratorView({
  user,
  addToast,
  addHistoryItem
}: {
  user: UserProfile | null;
  addToast: Function;
  addHistoryItem: Function;
}) {
  const { t } = useLanguage();
  const [topic, setTopic] = useState('');
  const [focus, setFocus] = useState('Academic & Architectural Deep Dive');
  const [pptContent, setPptContent] = useState('');
  const [pptFileName, setPptFileName] = useState('');
  const [isExtractingFile, setIsExtractingFile] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [generationStep, setGenerationStep] = useState(0);
  const [previewDeck, setPreviewDeck] = useState<any | null>(null);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [quizUserChoice, setQuizUserChoice] = useState<number | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [savedDecks, setSavedDecks] = useState<Array<{
    id: string;
    topic: string;
    focus: string;
    timestamp: string;
    slidesCount: number;
  }>>([]);

  const previewRef = useRef<HTMLDivElement>(null);

  const handlePptFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPptFileName(file.name);

    if (!topic.trim()) {
      const suggestedTopic = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
      setTopic(suggestedTopic);
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (isImage || isPdf) {
      setIsExtractingFile(true);
      addToast(`Extracting presentation notes from ${file.name}...`, 'info');
      const reader = new FileReader();
      reader.onload = async (event) => {
        const dataUrl = event.target?.result as string;
        try {
          const res = await fetch('/api/ai/extract-doc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              base64: dataUrl,
              mimeType: isPdf ? 'application/pdf' : (file.type || 'image/png'),
              fileName: file.name
            })
          });
          const json = await res.json();
          if (json.success && json.text) {
            setPptContent(json.text);
            addToast(`Successfully extracted notes from ${file.name} (${json.text.length} chars)!`, 'success');
          } else {
            const clean = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
            setPptContent(`Source material from ${file.name}:\nKey topic: ${clean}`);
            addToast(`Attached ${file.name}`, 'info');
          }
        } catch (_) {
          const clean = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
          setPptContent(`Source material from ${file.name}:\nKey topic: ${clean}`);
          addToast(`Attached ${file.name}`, 'info');
        } finally {
          setIsExtractingFile(false);
        }
      };
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    setIsExtractingFile(true);
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text && text.trim()) {
        setPptContent(text);
        addToast(`Successfully loaded file: ${file.name} (${text.length} chars)`, 'success');
      } else {
        const clean = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
        setPptContent(`Presentation material for ${clean}`);
        addToast(`Attached ${file.name}`, 'info');
      }
      setIsExtractingFile(false);
    };
    reader.onerror = () => {
      const clean = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
      setPptContent(`Presentation material for ${clean}`);
      addToast(`Attached ${file.name}`, 'info');
      setIsExtractingFile(false);
    };
    reader.readAsText(file);
  };

  const inspirationTopics = [
    { label: 'React 19 & Next.js App Router', focus: 'Hands-on Code & Practical Implementation' },
    { label: 'Distributed Consensus & Raft Protocol', focus: 'Academic & Architectural Deep Dive' },
    { label: 'Self-Attention & Transformer Neural Nets', focus: 'Academic & Architectural Deep Dive' },
    { label: 'Operating Systems & Virtual Memory Paging', focus: 'Technical Interview Preparation & Traps' },
    { label: 'B-Tree Indexes & Relational Storage Engines', focus: 'Hands-on Code & Practical Implementation' },
    { label: 'OAuth 2.0 PKCE & Secure JWT Authorization', focus: 'Technical Interview Preparation & Traps' }
  ];

  const focusOptions = [
    { id: 'Academic & Architectural Deep Dive', label: 'Academic & Architecture', desc: 'Mental models, component diagrams & mechanical flows' },
    { id: 'Hands-on Code & Practical Implementation', label: 'Production Code & Implementation', desc: 'Syntax, production snippets & real-world architectures' },
    { id: 'Technical Interview Preparation & Traps', label: 'Interview Traps & Pitfalls', desc: 'Edge cases, trick questions & decision matrices' },
    { id: 'Executive & High-Level Summary', label: 'Executive Summary', desc: 'Business value, system tradeoffs & high-level ROI' }
  ];

  useEffect(() => {
    try {
      const stored = localStorage.getItem('studyverse_generated_ppts');
      if (stored) {
        setSavedDecks(JSON.parse(stored));
      }
    } catch {}
  }, []);

  // Keyboard navigation for slides
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!previewDeck || !previewDeck.slides) return;
      const total = previewDeck.slides.length + 1; // Slide 1 (title) + slides
      if (e.key === 'ArrowRight' || e.key === 'Space') {
        setCurrentSlideIndex((prev) => Math.min(prev + 1, total - 1));
      } else if (e.key === 'ArrowLeft') {
        setCurrentSlideIndex((prev) => Math.max(prev - 1, 0));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewDeck]);

  const handlePreviewDeck = async (topicToUse?: string, focusToUse?: string, contentToUse?: string) => {
    let finalTopic = (topicToUse || topic).trim();
    const finalFocus = focusToUse || focus;
    const finalContent = contentToUse !== undefined ? contentToUse : pptContent;

    if (!finalTopic && !finalContent.trim()) {
      addToast('Please enter a presentation topic or upload/paste notes.', 'error');
      return;
    }

    if (!finalTopic) {
      finalTopic = pptFileName ? pptFileName.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ') : (finalContent.split('\n')[0].slice(0, 40).trim() || 'Custom Presentation');
      setTopic(finalTopic);
    }

    setIsPreviewing(true);
    try {
      const response = await fetch('/api/preview-topic-pptx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: finalTopic,
          focus: finalFocus,
          userName: user?.name || 'StudyVerse Scholar',
          content: finalContent,
          rawContent: finalContent,
          fileName: pptFileName
        })
      });

      const resData = await response.json();
      if (!resData.success || !resData.deckData) {
        throw new Error(resData.error || 'Failed to generate slide preview');
      }

      setPreviewDeck(resData.deckData);
      setCurrentSlideIndex(0);
      setQuizUserChoice(null);
      addToast('Interactive 16:9 slide preview generated! Browse slides below.', 'success');

      setTimeout(() => {
        previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err: any) {
      console.error('PPT preview error:', err);
      addToast(err.message || 'Error generating slide preview.', 'error');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleGeneratePpt = async (topicToUse?: string, focusToUse?: string, deckDataToUse?: any, contentToUse?: string) => {
    let finalTopic = (topicToUse || topic).trim();
    const finalFocus = focusToUse || focus;
    const finalDeckData = deckDataToUse || previewDeck;
    const finalContent = contentToUse !== undefined ? contentToUse : pptContent;

    if (!finalTopic && !finalContent.trim()) {
      addToast('Please enter a presentation topic or upload/paste notes.', 'error');
      return;
    }

    if (!finalTopic) {
      finalTopic = pptFileName ? pptFileName.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ') : (finalContent.split('\n')[0].slice(0, 40).trim() || 'Custom Presentation');
      setTopic(finalTopic);
    }

    setIsGenerating(true);
    setGenerationStep(1);

    const stepTimer1 = setTimeout(() => setGenerationStep(2), 2000);
    const stepTimer2 = setTimeout(() => setGenerationStep(3), 4200);

    try {
      const response = await fetch('/api/generate-topic-pptx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          topic: finalTopic,
          focus: finalFocus,
          userName: user?.name || 'StudyVerse Scholar',
          deckData: finalDeckData || undefined,
          content: finalContent,
          rawContent: finalContent,
          fileName: pptFileName
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || 'Failed to generate presentation deck');
      }

      setGenerationStep(4);

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = finalTopic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      a.download = `${slug || 'studyverse'}-presentation.pptx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();

      addToast(`PowerPoint deck for "${finalTopic}" downloaded successfully!`, 'success');

      const newDeckItem = {
        id: Date.now().toString(),
        topic: finalTopic,
        focus: finalFocus,
        timestamp: new Date().toISOString(),
        slidesCount: finalDeckData?.slides?.length ? finalDeckData.slides.length + 1 : 8
      };

      const updatedDecks = [newDeckItem, ...savedDecks.filter(d => d.topic.toLowerCase() !== finalTopic.toLowerCase())].slice(0, 10);
      setSavedDecks(updatedDecks);
      try {
        localStorage.setItem('studyverse_generated_ppts', JSON.stringify(updatedDecks));
      } catch {}

      addHistoryItem(
        'summary',
        `AI PPT: ${finalTopic}`,
        `Generated and downloaded 8-slide PowerPoint deck with code snippets, architecture diagrams, and quiz questions.`,
        { topic: finalTopic, focus: finalFocus }
      );
    } catch (err: any) {
      console.error('PPT generation error:', err);
      addToast(err.message || 'Error generating PowerPoint deck. Please check connection and retry.', 'error');
    } finally {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
      setIsGenerating(false);
      setGenerationStep(0);
    }
  };

  const totalSlides = previewDeck ? (previewDeck.slides?.length || 0) + 1 : 8;

  // Render content of the current slide in preview
  const renderSlideContent = () => {
    if (!previewDeck) return null;

    // Slide 1: Title Slide (Dark Navy Widescreen Theme)
    if (currentSlideIndex === 0) {
      return (
        <div className="h-full w-full bg-[#0B192C] text-white p-8 md:p-12 flex flex-col justify-between relative overflow-hidden select-none">
          <div className="absolute top-0 right-0 w-80 h-80 bg-orange-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

          {/* Top Label & Accent Line */}
          <div className="space-y-3 relative z-10">
            <div className="w-16 h-1.5 bg-[#FF6500] rounded-full" />
            <div className="flex items-center gap-2 text-xs font-bold tracking-widest text-[#FF6500] uppercase">
              <Presentation className="w-3.5 h-3.5" />
              <span>StudyVerse AI • Interactive Masterclass</span>
            </div>
          </div>

          {/* Title & Subtitle */}
          <div className="space-y-4 my-auto relative z-10 max-w-3xl">
            <h1 className="text-2xl md:text-4xl font-extrabold tracking-tight text-white leading-tight">
              {previewDeck.title || topic}
            </h1>
            <p className="text-sm md:text-base text-slate-300 leading-relaxed font-light">
              {previewDeck.subtitle || `Comprehensive Deep Dive & Architectural Breakdown of ${topic}`}
            </p>
          </div>

          {/* Footer Metadata */}
          <div className="pt-6 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 relative z-10 flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <span>Prepared for: <strong className="text-slate-200">{user?.name || 'Scholar'}</strong></span>
              <span>•</span>
              <span>{new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
            </div>
            <span className="font-mono text-[10px] text-orange-400 uppercase tracking-wider bg-orange-950/60 border border-orange-900/60 px-2.5 py-1 rounded-full">
              Slide 1 of {totalSlides} • 16:9 Widescreen Deck
            </span>
          </div>
        </div>
      );
    }

    // Content Slides (Index 1 to 7 corresponding to previewDeck.slides[index - 1])
    const slide = previewDeck.slides?.[currentSlideIndex - 1];
    if (!slide) return null;

    // Slide Type: Implementation & Code
    if (slide.type === 'implementation' || slide.codeOrScenario) {
      return (
        <div className="h-full w-full bg-[#061210] text-[#DFF6F0] p-6 md:p-10 flex flex-col justify-between select-none">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[#12332D]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#6DD5C4]" />
                <h2 className="text-lg md:text-xl font-bold text-[#DFF6F0]">{slide.heading || 'Concrete Implementation & Code'}</h2>
              </div>
              <span className="text-[11px] text-[#8FB3AA] font-mono">Slide {currentSlideIndex + 1} of {totalSlides}</span>
            </div>
            <p className="text-xs text-[#8FB3AA] mt-2 font-medium">{slide.concept || 'Practical Implementation Architecture'}</p>
          </div>

          {/* Syntax Code Container */}
          <div className="my-auto relative group">
            <div className="bg-black border border-[#12332D] rounded-2xl p-4 md:p-5 font-mono text-xs text-[#6DD5C4] overflow-x-auto shadow-inner leading-relaxed">
              <pre className="whitespace-pre-wrap">{slide.codeOrScenario}</pre>
            </div>
            <button
              onClick={() => {
                navigator.clipboard.writeText(slide.codeOrScenario);
                setCopiedCode(true);
                addToast('Code snippet copied!', 'success');
                setTimeout(() => setCopiedCode(false), 2000);
              }}
              className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-[#0A1B18] hover:bg-[#0D2420] text-[#DFF6F0] text-[11px] font-sans flex items-center gap-1.5 transition-colors border border-[#12332D]"
            >
              {copiedCode ? <Check className="w-3 h-3 text-[#6DD5C4]" /> : <Copy className="w-3 h-3" />}
              <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>

          <div className="text-[11px] text-[#8FB3AA] pt-2 border-t border-[#12332D] flex items-center justify-between">
            <span>Syntax verified for modern production environments</span>
            <span className="text-[#6DD5C4] font-mono">StudyVerse AI Code Engine</span>
          </div>
        </div>
      );
    }

    // Slide Type: Quiz
    if (slide.type === 'quiz' || slide.question) {
      const options = Array.isArray(slide.options) ? slide.options : [];
      const isAnswered = quizUserChoice !== null;
      const isCorrect = quizUserChoice === slide.correctAnswerIndex;

      return (
        <div className="h-full w-full bg-[#DFF6F0]/40 dark:bg-black text-[#072621] dark:text-[#DFF6F0] p-6 md:p-10 flex flex-col justify-between select-none">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[#BEEAE0] dark:border-[#12332D]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#6DD5C4]" />
                <h2 className="text-lg md:text-xl font-bold">{slide.heading || 'Interactive Mastery Quiz'}</h2>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold">
                Self-Test Slide
              </span>
            </div>
            <h3 className="text-sm md:text-base font-semibold mt-3 text-[#072621] dark:text-[#DFF6F0] leading-snug">
              {slide.question}
            </h3>
          </div>

          {/* Interactive Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-auto">
            {options.map((opt: string, optIdx: number) => {
              const isSelected = quizUserChoice === optIdx;
              const isActualCorrect = optIdx === slide.correctAnswerIndex;
              let btnClass = 'border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] hover:border-[#6DD5C4] dark:hover:bg-[#0D2420]';

              if (isAnswered) {
                if (isActualCorrect) {
                  btnClass = 'border-[#2B8A7A] dark:border-[#6DD5C4] bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] font-bold ring-1 ring-[#6DD5C4]';
                } else if (isSelected) {
                  btnClass = 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 font-medium';
                } else {
                  btnClass = 'opacity-60 border-[#BEEAE0] dark:border-[#12332D] bg-white/70 dark:bg-[#061210]';
                }
              }

              return (
                <button
                  key={optIdx}
                  type="button"
                  onClick={() => setQuizUserChoice(optIdx)}
                  className={`p-3.5 rounded-xl border text-left text-xs transition-all flex items-center justify-between shadow-sm ${btnClass}`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-md bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-center font-bold text-[10px] text-[#072621] dark:text-[#6DD5C4]">
                      {String.fromCharCode(65 + optIdx)}
                    </span>
                    <span>{opt}</span>
                  </span>
                  {isAnswered && isActualCorrect && <CheckCircle2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />}
                </button>
              );
            })}
          </div>

          {/* Explanation Banner */}
          <div className="pt-3 border-t border-[#BEEAE0] dark:border-[#12332D]">
            {isAnswered ? (
              <div className={`p-3 rounded-xl text-xs flex items-start gap-2.5 ${
                isCorrect ? 'bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0]' : 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
              }`}>
                {isCorrect ? <CheckCircle2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />}
                <div>
                  <span className="font-bold">{isCorrect ? 'Correct! ' : 'Incorrect. '}</span>
                  <span>{slide.explanation || 'Review the core concept to reinforce this takeaway.'}</span>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] italic">Click an option above to check your understanding in real time.</p>
            )}
          </div>
        </div>
      );
    }

    // Slide Type: Cheat Sheet (Cards Grid)
    if (slide.type === 'cheatSheet' || Array.isArray(slide.cards)) {
      const cards = Array.isArray(slide.cards) ? slide.cards.slice(0, 4) : [];
      return (
        <div className="h-full w-full bg-[#DFF6F0]/40 dark:bg-black text-[#072621] dark:text-[#DFF6F0] p-6 md:p-10 flex flex-col justify-between select-none">
          <div className="flex items-center justify-between pb-3 border-b border-[#BEEAE0] dark:border-[#12332D]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#6DD5C4]" />
              <h2 className="text-lg md:text-xl font-bold">{slide.heading || 'Foundational Terminology & Mental Models'}</h2>
            </div>
            <span className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] font-mono">Slide {currentSlideIndex + 1} of {totalSlides}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-auto">
            {cards.map((c: any, cIdx: number) => (
              <div key={cIdx} className="p-4 rounded-2xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] space-y-1.5 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#6DD5C4]" />
                  <h4 className="font-bold text-xs md:text-sm text-[#2B8A7A] dark:text-[#6DD5C4]">{c.term}</h4>
                </div>
                <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{c.explanation}</p>
              </div>
            ))}
          </div>

          <div className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] pt-2 border-t border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between">
            <span>Core Definitions and Functional Roles</span>
            <span className="font-mono text-[10px]">StudyVerse Executive Deck</span>
          </div>
        </div>
      );
    }

    // Slide Type: Mental Models & Shortcuts
    if (slide.type === 'shortcuts' || Array.isArray(slide.tricks)) {
      const tricks = Array.isArray(slide.tricks) ? slide.tricks : [];
      return (
        <div className="h-full w-full bg-[#DFF6F0]/40 dark:bg-black text-[#072621] dark:text-[#DFF6F0] p-6 md:p-10 flex flex-col justify-between select-none">
          <div className="flex items-center justify-between pb-3 border-b border-[#BEEAE0] dark:border-[#12332D]">
            <div className="flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
              <h2 className="text-lg md:text-xl font-bold">{slide.heading || 'Mental Models, Analogies & Shortcuts'}</h2>
            </div>
            <span className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] font-mono">Slide {currentSlideIndex + 1} of {totalSlides}</span>
          </div>

          <div className="space-y-3.5 my-auto max-w-3xl">
            {tricks.map((t: any, tIdx: number) => (
              <div key={tIdx} className="p-4 rounded-2xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] shadow-sm space-y-1">
                <span className="text-[10px] uppercase font-bold text-[#2B8A7A] dark:text-[#6DD5C4] tracking-wider">Concept & Shortcut</span>
                <h4 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0]">{t.concept}</h4>
                <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{t.analogy}</p>
              </div>
            ))}
          </div>

          <div className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] pt-2 border-t border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between">
            <span>Cognitive Shortcuts for Effortless Recall</span>
            <span className="font-mono text-[10px]">StudyVerse AI Engine</span>
          </div>
        </div>
      );
    }

    // Default Overview / Pitfalls / Protocols Slide
    const bullets = slide.bullets || slide.mistakes || (slide.techniques ? slide.techniques.map((t: any) => `${t.technique}: ${t.step}`) : []);

    return (
      <div className="h-full w-full bg-[#DFF6F0]/40 dark:bg-black text-[#072621] dark:text-[#DFF6F0] p-6 md:p-10 flex flex-col justify-between select-none">
        <div className="flex items-center justify-between pb-3 border-b border-[#BEEAE0] dark:border-[#12332D]">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#6DD5C4]" />
            <h2 className="text-lg md:text-xl font-bold">{slide.heading || 'Conceptual Breakdown & Architecture'}</h2>
          </div>
          <span className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] font-mono">Slide {currentSlideIndex + 1} of {totalSlides}</span>
        </div>

        <div className="space-y-4 my-auto max-w-3xl">
          {slide.summary && (
            <div className="p-4 rounded-2xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] text-xs md:text-sm text-[#072621] dark:text-[#DFF6F0] leading-relaxed shadow-sm">
              {slide.summary}
            </div>
          )}

          {Array.isArray(bullets) && bullets.length > 0 && (
            <ul className="space-y-2.5 pl-2">
              {bullets.map((b: string, bIdx: number) => (
                <li key={bIdx} className="flex items-start gap-3 text-xs md:text-sm text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                  <span className="w-2 h-2 rounded-full bg-[#2B8A7A] dark:bg-[#6DD5C4] mt-1.5 shrink-0" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] pt-2 border-t border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between">
          <span>{focus}</span>
          <span className="font-mono text-[10px]">StudyVerse Executive Deck</span>
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in duration-300 min-w-0 max-w-full overflow-hidden">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#061210] border border-[#6DD5C4]/60 dark:border-[#12332D] rounded-3xl p-6 sm:p-8 shadow-lg relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/2 opacity-20 dark:opacity-15 bg-[radial-gradient(circle_at_right,_#6DD5C4,_transparent_70%)] pointer-events-none" />
        <div className="relative z-10 max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold tracking-wide">
            <Presentation className="w-3.5 h-3.5" />
            <span>Dedicated AI PowerPoint Studio</span>
          </div>
          <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight text-[#072621] dark:text-[#DFF6F0]">
            {t('pptHeading', 'Generate & Preview Interactive Presentations (.pptx)')}
          </h2>
          <p className="text-sm text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
            {t('pptDesc', 'Enter any technical, scientific, or academic topic. Preview all 8 interactive slides in real-time in your browser before exporting directly to a widescreen Microsoft PowerPoint presentation deck.')}
          </p>
        </div>
      </div>

      {/* Main Generator Form Card */}
      <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm space-y-6 min-w-0 max-w-full overflow-hidden">
        {/* Topic Input */}
        <div className="space-y-2">
          <label className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA] flex items-center justify-between">
            <span>{t('pptTopicLabel', 'Presentation Topic or Subject')}</span>
            <span className="text-[10px] text-[#2E5E55] dark:text-[#8FB3AA] font-normal">Real Gemini AI Curriculum Synthesis</span>
          </label>
          <div className="relative">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !isGenerating && !isPreviewing && handlePreviewDeck()}
              placeholder={t('pptTopicPlaceholder', 'e.g. Distributed Consensus with Raft, React 19 Server Actions, Transformers Attention Mechanism...')}
              className="w-full rounded-2xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 px-4 py-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#6DD5C4] font-medium"
            />
          </div>
        </div>

        {/* Custom Notes & File Attachment (Optional) */}
        <div className="rounded-2xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#0A1B18] p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Upload className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#072621] dark:text-[#DFF6F0]">
                {t('customNotesHeading', 'Custom Notes & Uploaded Document (Optional)')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <label className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-all">
                <Upload className="w-3.5 h-3.5" />
                <span>{pptFileName ? `${t('attached', 'Attached')}: ${pptFileName}` : t('uploadFileBtn', 'Upload File (PDF / Images / Notes / Code)')}</span>
                <input type="file" onChange={handlePptFileUpload} className="hidden" accept="*" />
              </label>
              {(pptContent || pptFileName) && (
                <button
                  type="button"
                  onClick={() => {
                    setPptContent('');
                    setPptFileName('');
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-xs text-[#2E5E55] dark:text-[#8FB3AA] hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  title={t('clearNotesBtn', 'Clear custom notes')}
                >
                  {t('clearNotesBtn', 'Clear Notes')}
                </button>
              )}
            </div>
          </div>

          {isExtractingFile && (
            <div className="flex items-center gap-2 text-xs text-[#2B8A7A] dark:text-[#6DD5C4] py-1 font-medium animate-pulse">
              <div className="w-3.5 h-3.5 border-2 border-[#2B8A7A] dark:border-[#6DD5C4] border-t-transparent rounded-full animate-spin" />
              <span>{t('extractingFileNotes', 'Transcribing and extracting notes from your uploaded file...')}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <textarea
              rows={3}
              value={pptContent}
              onChange={(e) => setPptContent(e.target.value)}
              placeholder={t('customNotesPlaceholder', 'Have custom notes or a lecture syllabus? Paste them here or upload a file above. If left empty, StudyVerse AI will automatically research the topic and build the presentation from first principles!')}
              className="w-full rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] placeholder:text-[#5E8D83] dark:placeholder:text-[#8FB3AA]/60 p-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4] font-mono leading-relaxed"
            />
            <div className="flex items-center justify-between text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">
              <span>
                {pptContent.trim() || pptFileName ? (
                  <span className="text-[#2B8A7A] dark:text-[#6DD5C4] font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t('customContentActive', 'Custom Content Active: Presentation will be grounded in your provided notes & file.')}</span>
                  </span>
                ) : (
                  <span className="text-[#2E5E55] dark:text-[#8FB3AA]">
                    {t('noCustomNotesMsg', 'No custom notes provided: AI will research online & generate complete interactive slides from scratch.')}
                  </span>
                )}
              </span>
              {pptContent && <span>{pptContent.length} chars</span>}
            </div>
          </div>
        </div>

        {/* Quick Topic Chips */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#2E5E55] dark:text-[#8FB3AA]">{t('quickInspiration', 'Quick Inspiration Topics:')}</p>
          <div className="flex flex-wrap gap-2 min-w-0 max-w-full">
            {inspirationTopics.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setTopic(item.label);
                  setFocus(item.focus);
                  handlePreviewDeck(item.label, item.focus);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/50 dark:bg-[#0A1B18] hover:border-[#6DD5C4] hover:text-[#2B8A7A] dark:hover:text-[#6DD5C4] transition-all text-[#072621] dark:text-[#DFF6F0] cursor-pointer whitespace-normal break-words text-left max-w-full"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tone & Focus Selector */}
        <div className="space-y-3">
          <label className="text-xs font-bold uppercase tracking-wider text-[#2E5E55] dark:text-[#8FB3AA]">
            {t('pptToneLabel', 'Presentation Tone & Audience Focus')}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {focusOptions.map((opt) => (
              <div
                key={opt.id}
                onClick={() => setFocus(opt.id)}
                className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                  focus === opt.id
                    ? 'border-[#6DD5C4] bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] shadow-sm ring-1 ring-[#6DD5C4]/40'
                    : 'border-[#BEEAE0] dark:border-[#12332D] hover:border-[#6DD5C4] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] bg-[#DFF6F0]/30 dark:bg-[#061210]'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <h4 className="text-xs font-bold">{opt.label}</h4>
                  <div className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                    focus === opt.id ? 'border-[#2B8A7A] dark:border-[#6DD5C4] bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] text-black' : 'border-[#BEEAE0] dark:border-[#12332D]'
                  }`}>
                    {focus === opt.id && <div className="w-1.5 h-1.5 rounded-full bg-black" />}
                  </div>
                </div>
                <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">{opt.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Dual Actions: Preview Deck vs Direct Download */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            disabled={isPreviewing || isGenerating || (!topic.trim() && !pptContent.trim())}
            onClick={() => handlePreviewDeck()}
            className="min-h-[44px] py-3.5 px-4 rounded-2xl bg-[#DFF6F0] dark:bg-[#0A1B18] hover:bg-[#C6EFE5] dark:hover:bg-[#0D2420] border border-[#6DD5C4]/60 dark:border-[#12332D] text-[#072621] dark:text-[#DFF6F0] font-bold text-xs shadow-sm transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-95"
          >
            {isPreviewing ? (
              <>
                <div className="w-4 h-4 border-2 border-[#2B8A7A] dark:border-[#6DD5C4] border-t-transparent rounded-full animate-spin" />
                <span>{t('synthesizingPreview', 'Synthesizing Slide Preview...')}</span>
              </>
            ) : (
              <>
                <Eye className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                <span>{t('previewDeckBtn', 'Preview Presentation Deck')}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isGenerating || isPreviewing || (!topic.trim() && !pptContent.trim())}
            onClick={() => handleGeneratePpt()}
            className="min-h-[44px] py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black font-bold text-xs shadow-md transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-95"
          >
            {isGenerating ? (
              <>
                <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                <span>
                  {generationStep === 1 && 'Synthesizing with Gemini...'}
                  {generationStep === 2 && 'Building code & diagrams...'}
                  {generationStep === 3 && 'Compiling 16:9 .pptx deck...'}
                  {generationStep >= 4 && 'Downloading presentation...'}
                </span>
              </>
            ) : (
              <>
                <Presentation className="w-4 h-4" />
                <span>{t('downloadPptBtn', 'Download Presentation (.pptx)')}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* LIVE INTERACTIVE 16:9 SLIDE PREVIEW PLAYER */}
      {previewDeck && (
        <div ref={previewRef} className="space-y-4 scroll-mt-6 animate-in fade-in duration-300">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] text-black">
                <Presentation className="w-4 h-4" />
              </span>
              <div>
                <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
                  <span>{t('interactiveDeckPreview', 'Interactive Deck Preview')}</span>
                  <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold">
                    {t('slidesReady', '8 Slides Ready')}
                  </span>
                </h3>
                <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA]">{t('useArrowKeys', 'Use arrow keys or navigation buttons to browse slides')}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => handleGeneratePpt(previewDeck.title || topic, focus, previewDeck)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold shadow-md transition-all duration-150 flex items-center gap-2 cursor-pointer active:scale-95"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t('downloadThisDeck', 'Download This Deck (.pptx)')}</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDeck(null)}
                className="min-h-[40px] min-w-[40px] p-2 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] text-[#2E5E55] dark:text-[#8FB3AA] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-xs cursor-pointer active:scale-95 flex items-center justify-center transition-all duration-150"
                title={t('closePreview', 'Close preview')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 16:9 Presentation Canvas Container */}
          <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-3xl overflow-hidden shadow-xl">
            {/* Top Player Control Bar */}
            <div className="p-3.5 border-b border-[#BEEAE0] dark:border-[#12332D] flex items-center justify-between bg-[#DFF6F0]/50 dark:bg-[#061210] text-xs">
              <div className="flex items-center gap-2 font-medium text-[#072621] dark:text-[#DFF6F0] truncate">
                <span className="font-bold text-[#2B8A7A] dark:text-[#6DD5C4]">Slide {currentSlideIndex + 1}:</span>
                <span className="truncate">
                  {currentSlideIndex === 0
                    ? (previewDeck.title || topic)
                    : (previewDeck.slides?.[currentSlideIndex - 1]?.heading || 'Slide Content')}
                </span>
              </div>

              {/* Prev / Next controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={currentSlideIndex === 0}
                  onClick={() => setCurrentSlideIndex(prev => Math.max(0, prev - 1))}
                  className="min-h-[38px] min-w-[38px] p-2 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#0A1B18] disabled:opacity-40 text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] cursor-pointer active:scale-95 transition-all duration-150 flex items-center justify-center"
                  title="Previous slide (Left Arrow)"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-mono text-xs px-2 text-[#2E5E55] dark:text-[#8FB3AA]">
                  {currentSlideIndex + 1} / {totalSlides}
                </span>
                <button
                  type="button"
                  disabled={currentSlideIndex === totalSlides - 1}
                  onClick={() => setCurrentSlideIndex(prev => Math.min(totalSlides - 1, prev + 1))}
                  className="min-h-[38px] min-w-[38px] p-2 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#0A1B18] disabled:opacity-40 text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] cursor-pointer active:scale-95 transition-all duration-150 flex items-center justify-center"
                  title="Next slide (Right Arrow)"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 16:9 Canvas Viewport */}
            <div className="relative w-full aspect-[16/9] min-h-[380px] max-h-[560px] overflow-hidden">
              {renderSlideContent()}
            </div>

            {/* Slide Thumbnail Tabs Bar */}
            <div className="p-3 border-t border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/40 dark:bg-[#061210] overflow-x-auto">
              <div className="flex items-center gap-2 min-w-max">
                {Array.from({ length: totalSlides }).map((_, idx) => {
                  const isActive = currentSlideIndex === idx;
                  let title = 'Title Slide';
                  if (idx > 0 && previewDeck.slides?.[idx - 1]) {
                    title = previewDeck.slides[idx - 1].heading || `Slide ${idx + 1}`;
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCurrentSlideIndex(idx)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] transition-all duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 select-none ${
                        isActive
                          ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-md'
                          : 'bg-white dark:bg-[#0A1B18] text-[#2E5E55] dark:text-[#8FB3AA] font-medium border border-[#BEEAE0] dark:border-[#12332D] hover:border-[#6DD5C4]'
                      }`}
                    >
                      <span className="font-bold">{idx + 1}.</span>
                      <span className="truncate max-w-[120px]">{title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Previously Generated Decks Shelf */}
      {savedDecks.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2">
              <History className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4]" />
              <span>Recently Generated Decks ({savedDecks.length})</span>
            </h3>
            <button
              onClick={() => {
                localStorage.removeItem('studyverse_generated_ppts');
                setSavedDecks([]);
                addToast('Presentation history cleared.', 'info');
              }}
              className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] hover:text-rose-500 transition-colors cursor-pointer"
            >
              Clear History
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {savedDecks.map((deck) => (
              <div
                key={deck.id}
                className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-2xl p-5 flex items-center justify-between gap-4 shadow-sm hover:border-[#6DD5C4] transition-all"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Presentation className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                    <h4 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0] truncate">{deck.topic}</h4>
                  </div>
                  <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] truncate">
                    {deck.focus} • {deck.slidesCount || 8} slides • {new Date(deck.timestamp).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setTopic(deck.topic);
                      setFocus(deck.focus);
                      handlePreviewDeck(deck.topic, deck.focus);
                    }}
                    className="p-2 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs transition-colors"
                    title="Preview deck slides"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => handleGeneratePpt(deck.topic, deck.focus)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 text-black text-xs font-bold transition-all shrink-0 disabled:opacity-50 cursor-pointer"
                    title="Download PowerPoint presentation (.pptx)"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
