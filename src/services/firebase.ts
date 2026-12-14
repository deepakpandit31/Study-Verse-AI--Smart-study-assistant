import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged,
  type User as FirebaseUser
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  deleteDoc, 
  collection, 
  getDocFromServer,
  query,
  orderBy,
  onSnapshot,
  limit
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase App
const app = initializeApp(firebaseConfig);

// Initialize Firestore with explicit database ID
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Initialize Authentication
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  picture: string;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Test initial connection to Firestore
export async function testFirestoreConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase Firestore is offline. Check network and rules.');
    }
  }
}

// Sign in with Google Popup
export async function loginWithGoogle(): Promise<UserProfile> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const fbUser = result.user;
    const profile: UserProfile = {
      uid: fbUser.uid,
      name: fbUser.displayName || 'Google Scholar',
      email: fbUser.email || 'scholar@studyverse.ai',
      picture: fbUser.photoURL || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'
    };

    // Upsert user profile to Firestore
    const userDocPath = `users/${profile.uid}`;
    try {
      await setDoc(doc(db, 'users', profile.uid), {
        uid: profile.uid,
        name: profile.name,
        email: profile.email,
        picture: profile.picture,
        createdAt: new Date().toISOString()
      }, { merge: true });
    } catch (err) {
      console.warn('Note: Could not upsert user doc directly:', err);
    }

    return profile;
  } catch (error: any) {
    console.error('Google Sign-in failed:', error);
    throw error;
  }
}

// Sign out
export async function logoutUser() {
  await signOut(auth);
}

// Firestore History CRUD
export async function saveHistoryToFirestore(userId: string, item: any) {
  if (!userId) return;
  const path = `users/${userId}/history/${item.id}`;
  try {
    const cleanItem = {
      id: String(item.id),
      userId: userId,
      type: String(item.type || 'summary'),
      title: String(item.title || 'Untitled Activity'),
      timestamp: String(item.timestamp || new Date().toLocaleString()),
      details: String(item.details || ''),
      createdAt: item.createdAt || new Date().toISOString(),
      payload: item.payload ? JSON.stringify(item.payload) : ''
    };
    await setDoc(doc(db, 'users', userId, 'history', item.id), cleanItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchHistoryFromFirestore(userId: string): Promise<any[]> {
  if (!userId) return [];
  const path = `users/${userId}/history`;
  try {
    const historyCol = collection(db, 'users', userId, 'history');
    const q = query(historyCol, orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    const items: any[] = [];
    snapshot.forEach((d) => {
      const data = d.data();
      let payload = data.payload;
      if (typeof payload === 'string' && payload) {
        try {
          payload = JSON.parse(payload);
        } catch {
          // keep as string
        }
      }
      items.push({
        id: data.id || d.id,
        type: data.type,
        title: data.title,
        timestamp: data.timestamp,
        details: data.details,
        payload: payload,
        createdAt: data.createdAt
      });
    });
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function deleteHistoryFromFirestore(userId: string, itemId: string) {
  if (!userId || !itemId) return;
  const path = `users/${userId}/history/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'history', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface UserStats {
  totalStudyMinutes: number;
  dailyStudyMinutes: Record<string, number>;
  quizzesCompleted: number;
  totalQuizScore: number;
  totalQuizQuestions: number;
  flashcardsMastered: number;
  streakDays: number;
  lastActiveDate: string;
}

export const defaultUserStats: UserStats = {
  totalStudyMinutes: 0,
  dailyStudyMinutes: {},
  quizzesCompleted: 0,
  totalQuizScore: 0,
  totalQuizQuestions: 0,
  flashcardsMastered: 0,
  streakDays: 0,
  lastActiveDate: ''
};

export async function saveUserStatsToFirestore(userId: string, stats: UserStats) {
  if (!userId) return;
  const path = `users/${userId}/stats/current`;
  try {
    await setDoc(doc(db, 'users', userId, 'stats', 'current'), {
      totalStudyMinutes: stats.totalStudyMinutes,
      dailyStudyMinutes: stats.dailyStudyMinutes,
      quizzesCompleted: stats.quizzesCompleted,
      totalQuizScore: stats.totalQuizScore,
      totalQuizQuestions: stats.totalQuizQuestions,
      flashcardsMastered: stats.flashcardsMastered,
      streakDays: stats.streakDays,
      lastActiveDate: stats.lastActiveDate,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserStatsFromFirestore(userId: string): Promise<UserStats | null> {
  if (!userId) return null;
  const path = `users/${userId}/stats/current`;
  try {
    const docSnap = await getDoc(doc(db, 'users', userId, 'stats', 'current'));
    if (docSnap.exists()) {
      const data = docSnap.data();
      return {
        totalStudyMinutes: Number(data.totalStudyMinutes || 0),
        dailyStudyMinutes: data.dailyStudyMinutes || {},
        quizzesCompleted: Number(data.quizzesCompleted || 0),
        totalQuizScore: Number(data.totalQuizScore || 0),
        totalQuizQuestions: Number(data.totalQuizQuestions || 0),
        flashcardsMastered: Number(data.flashcardsMastered || 0),
        streakDays: Number(data.streakDays || 0),
        lastActiveDate: data.lastActiveDate || ''
      };
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

// ----------------- Study Rooms & Real-Time Messages -----------------

export interface StudyRoom {
  id: string;
  name: string;
  pass: string;
  creatorUid: string;
  creatorName: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  senderUid: string;
  senderName: string;
  text: string;
  createdAt: string;
}

export async function createStudyRoom(room: StudyRoom) {
  const path = `rooms/${room.id}`;
  try {
    const writePromise = setDoc(doc(db, 'rooms', room.id), {
      id: room.id,
      name: room.name,
      pass: room.pass,
      creatorUid: room.creatorUid,
      creatorName: room.creatorName,
      createdAt: room.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    // Don't hang indefinitely if network is sluggish
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Write timed out')), 5000)
    );
    await Promise.race([writePromise, timeoutPromise]);
  } catch (err) {
    console.warn('createStudyRoom notice:', err);
    throw err;
  }
}

export async function fetchStudyRoom(roomId: string): Promise<StudyRoom | null> {
  const path = `rooms/${roomId}`;
  try {
    const fetchPromise = getDoc(doc(db, 'rooms', roomId));
    const timeoutPromise = new Promise<null>((resolve) => 
      setTimeout(() => resolve(null), 4000)
    );
    const snap: any = await Promise.race([fetchPromise, timeoutPromise]);
    if (snap && snap.exists && snap.exists()) {
      return snap.data() as StudyRoom;
    }
    return null;
  } catch (err) {
    console.warn(`fetchStudyRoom for ${roomId} caught:`, err);
    return null;
  }
}

export async function fetchRecentRooms(): Promise<StudyRoom[]> {
  const path = 'rooms';
  try {
    let snap: any;
    try {
      const q = query(collection(db, 'rooms'), orderBy('updatedAt', 'desc'), limit(15));
      snap = await getDocs(q);
    } catch {
      snap = await getDocs(query(collection(db, 'rooms'), limit(15)));
    }
    const rooms: StudyRoom[] = [];
    if (snap && snap.forEach) {
      snap.forEach((d: any) => {
        rooms.push(d.data() as StudyRoom);
      });
    }
    return rooms;
  } catch (err) {
    console.warn('fetchRecentRooms caught:', err);
    return [];
  }
}

export async function deleteStudyRoom(roomId: string): Promise<boolean> {
  const path = `rooms/${roomId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId));
    return true;
  } catch (err) {
    console.warn(`deleteStudyRoom for ${roomId} caught:`, err);
    return false;
  }
}

export async function sendRoomMessage(roomId: string, message: RoomMessage) {
  const path = `rooms/${roomId}/messages/${message.id}`;
  try {
    await setDoc(doc(db, 'rooms', roomId, 'messages', message.id), {
      id: message.id,
      roomId: message.roomId,
      senderUid: message.senderUid,
      senderName: message.senderName,
      text: message.text,
      createdAt: message.createdAt
    });
    // Also update parent room updatedAt timestamp
    setDoc(doc(db, 'rooms', roomId), { updatedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

export function subscribeToRoomMessages(
  roomId: string,
  callback: (msgs: RoomMessage[]) => void,
  onError?: (err: any) => void
): () => void {
  const path = `rooms/${roomId}/messages`;
  const q = query(
    collection(db, 'rooms', roomId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(150)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const msgs: RoomMessage[] = [];
      snapshot.forEach((docItem) => {
        msgs.push(docItem.data() as RoomMessage);
      });
      callback(msgs);
    },
    (err) => {
      console.error('Error listening to room messages:', err);
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

