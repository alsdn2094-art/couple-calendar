// 웹 플랫폼 전용 Mock 파일 (에러 방지용)
// PC 브라우저(Web)에서는 expo-notifications 네이티브 모듈을 로드하지 않도록 빈 함수만 반환합니다.

export async function registerForPushNotificationsAsync() {
  console.log("웹 환경에서는 푸시 알림 권한을 요청하지 않습니다.");
  return undefined;
}

export async function sendPushNotification(expoPushToken: string, title: string, body: string) {
  console.log("웹 환경: 푸시 알림 발송 생략", { title, body });
  return;
}
