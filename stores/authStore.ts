import { create } from 'zustand';
import { auth, db } from '../config/firebase';
import { signInAnonymously, onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { registerForPushNotificationsAsync } from '../utils/pushNotifications';

interface AuthState {
  user: User | null;
  partnerId: string | null;
  pairingCode: string | null;
  anniversaryDate: string | null;
  isLoading: boolean;
  debugText: string;
  initialize: () => void;
  generatePairingCode: () => Promise<string>;
  linkPartner: (code: string) => Promise<boolean>;
  updateAnniversary: (date: string) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  partnerId: null,
  pairingCode: null,
  anniversaryDate: null,
  isLoading: true,
  debugText: 'Starting...',

  initialize: () => {
    set({ debugText: 'Waiting for Auth state...' });
    // 1. Firebase Auth Listener
    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        set({ debugText: 'No user. Signing in anonymously...' });
        // 익명 로그인 자동 진행 (가입/로그인 화면 불필요)
        try {
          await signInAnonymously(auth);
          set({ debugText: 'Signed in successfully.' });
        } catch (error) {
           set({ debugText: 'SignIn Error: ' + error.message, isLoading: false });
        }
      } else {
        set({ debugText: 'User found. Fetching DB...' });
        // 사용자 접속 성공 시 Firestore users 컬렉션 감지
        set({ user: firebaseUser });
        
        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          
          // 실시간으로 내 정보(특히 partnerId) 감지
          const unsubscribeUser = onSnapshot(userRef, (docSnap) => {
            if (docSnap.exists()) {
              const data = docSnap.data();
              set({ 
                partnerId: data.partnerId || null, 
                anniversaryDate: data.anniversaryDate || null,
                isLoading: false,
                debugText: 'Loaded successfully.'
              });
            } else {
              set({ debugText: 'Creating new user DB...' });
              // 새 유저일 경우 DB 생성
              setDoc(userRef, {
                createdAt: new Date().toISOString(),
                partnerId: null
              }).then(() => {
                set({ isLoading: false, debugText: 'Created user DB.' });
              }).catch((e: any) => {
                set({ debugText: 'setDoc Error: ' + e.message, isLoading: false });
              });
            }

            // 푸시 토큰 생성 및 갱신 (비동기)
            registerForPushNotificationsAsync().then((token) => {
              if (token) {
                 updateDoc(userRef, { pushToken: token });
              }
            }).catch(err => {
               // 콘솔 에뮬레이터에서 실패할 수 있으므로 무시
               console.log('Token generation skipped', err);
            });

          }, (err: any) => {
             set({ debugText: 'Snapshot Error: ' + err.message, isLoading: false });
          });

          // 6자리 코드가 이미 생성되어 있다면 가져오기 (초기 세팅)
          const codeQuery = await getDoc(userRef);
          if(codeQuery.exists() && codeQuery.data().pairingCode) {
             set({ pairingCode: codeQuery.data().pairingCode });
          }
        } catch (e) {
          set({ debugText: 'Firestore Error: ' + e.message, isLoading: false });
        }
      }
    });

    return () => unsubscribeAuth();
  },

  generatePairingCode: async () => {
    const { user } = get();
    if (!user) return "";

    // 6자리 랜덤 생성
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    
    // DB 저장 (코드를 키로 사용하여 찾기 쉽게 생성)
    const codeRef = doc(db, 'pairingCodes', code);
    await setDoc(codeRef, {
      creatorId: user.uid,
      createdAt: new Date().toISOString()
    });

    // 내문서에도 코드 저장
    const userRef = doc(db, 'users', user.uid);
    await updateDoc(userRef, { pairingCode: code });

    set({ pairingCode: code });
    return code;
  },

  linkPartner: async (code: string) => {
    const { user } = get();
    if (!user) return false;

    try {
      // 해당 코드가 존재하는지 확인
      const codeRef = doc(db, 'pairingCodes', code);
      const codeSnap = await getDoc(codeRef);

      if (codeSnap.exists()) {
        const partnerId = codeSnap.data().creatorId;
        if(partnerId === user.uid) return false; // 내 코드 입력 방지

        // 나에게 파트너 연결
        await updateDoc(doc(db, 'users', user.uid), {
          partnerId: partnerId
        });
        
        // 파트너에게 나를 연결
        await updateDoc(doc(db, 'users', partnerId), {
          partnerId: user.uid
        });

        set({ partnerId });
        return true;
      }
      return false;
    } catch (error) {
      console.error(error);
      return false;
    }
  },
  
  updateAnniversary: async (date: string) => {
    const { user } = get();
    if (!user) return;
    await updateDoc(doc(db, 'users', user.uid), { anniversaryDate: date });
    set({ anniversaryDate: date });
  }
}));
