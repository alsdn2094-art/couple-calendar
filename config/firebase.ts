import { initializeApp } from "firebase/app";
import { initializeFirestore } from "firebase/firestore";
import { initializeAuth, browserLocalPersistence } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

// 아래 설정값을 본인의 Firebase 프로젝트 설정값으로 교체해주세요.
const firebaseConfig = {
  apiKey: "AIzaSyAE74fiCAgewtie7_H536ALyMmrKm-ePpk",
  authDomain: "couplecalendar-8b261.firebaseapp.com",
  projectId: "couplecalendar-8b261",
  storageBucket: "couplecalendar-8b261.firebasestorage.app",
  messagingSenderId: "628288281886",
  appId: "1:628288281886:web:bee0952192926280f5bd0f",
  measurementId: "G-0RLJEGQQNF"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

let auth;

// 웹 환경과 모바일(앱) 환경을 구분해서 Auth(로그인) 세션을 유지합니다.
if (Platform.OS === 'web') {
  auth = initializeAuth(app, { persistence: browserLocalPersistence });
} else {
  // 모바일 환경
  const { getReactNativePersistence } = require('firebase/auth');
  auth = initializeAuth(app, {
    persistence: getReactNativePersistence(AsyncStorage),
  });
}

// Initialize Firestore (Expo 모바일 무한 로딩 해결을 위해 롱폴링 강제 옵션 추가)
const db = initializeFirestore(app, {
  experimentalForceLongPolling: Platform.OS !== 'web'
});

export { app, auth, db };
