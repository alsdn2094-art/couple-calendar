import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

// 🔴 Expo Go (Android) SDK 53 푸시 완전 삭제 대응: 필요할 때만 동적 import
const isAndroidExpoGo = Constants.appOwnership === 'expo' && Platform.OS === 'android';

let Notifications: any = null;

if (!isAndroidExpoGo) {
  // 안드로이드 엑스포 고가 아닐 때만(즉, 에러가 안 날 때만) 라이브러리를 동적 로드!
  Notifications = require('expo-notifications');
  
  // 화면 최상단에 푸시 알림이 오면 애니메이션, 소리, 배지를 설정합니다.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

// 권한을 요청하고 푸시 토큰을 반환합니다.
export async function registerForPushNotificationsAsync() {
  // 엑스포 고 (Android) SDK 53 푸시 알림 에러 완벽 차단! (권한 요청조차 하면 안 됨)
  if (isAndroidExpoGo || !Notifications) {
    console.log('🚨 Expo Go (Android) SDK 53에서는 푸시 알림 기능이 완전 제거되었습니다. 에러 방지를 위해 차단합니다.');
    return undefined;
  }

  let token;

  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }

  if (Device.isDevice) {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    const projectId = Constants?.expoConfig?.extra?.eas?.projectId 
                   ?? Constants?.easConfig?.projectId;

    if (projectId === '8b2610d8-5ecb-43ad-a0eb-48b59820f171') {
      console.log('임시 더미 projectId를 사용 중이므로 Expo 서버 통신을 방지합니다. (정상)');
      return undefined;
    }
                   
    try {
      token = (await Notifications.getExpoPushTokenAsync({
        projectId: projectId || 'vibecoding',
      })).data;
    } catch (e) {
      console.log('푸시 토큰 발급 에러 (SDK 53 projectId 확인 필요):', e);
      return undefined;
    }
    
  } else {
    console.log('에뮬레이터에서는 푸시 알림을 지원하지 않습니다.');
  }

  return token;
}

// 엑스포 서버를 통해 실시간 알람 전송
export async function sendPushNotification(expoPushToken: string, title: string, body: string) {
  const message = {
    to: expoPushToken,
    sound: 'default',
    title: title,
    body: body,
    data: { someData: 'goes here' },
  };

  await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Accept-encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(message),
  });
}
