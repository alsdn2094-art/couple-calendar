import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, TouchableWithoutFeedback, Keyboard, KeyboardAvoidingView, Platform } from 'react-native';
import { useAuthStore } from '../stores/authStore';
import { SafeAreaView } from 'react-native-safe-area-context';
import CoupleCalendar from '../components/CoupleCalendar';

export default function HomeScreen() {
  const { isLoading, partnerId, pairingCode, generatePairingCode, linkPartner, debugText } = useAuthStore();
  const [inputCode, setInputCode] = useState('');
  const [error, setError] = useState('');

  // 1. 로딩 상태
  if (isLoading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#FFFFFF" />
        <Text style={styles.loadingText}>초기 로딩 중...</Text>
        <Text style={{color: '#888', marginTop: 20, textAlign: 'center'}}>{debugText}</Text>
      </View>
    );
  }

  // 2. 파트너와 연결된 상태 (캘린더 화면 표출 예약 구역)
  if (partnerId) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.calendarContainer}>
          <CoupleCalendar />
        </View>
      </SafeAreaView>
    );
  }

  // 3. 파트너 미연결 상태 (페어링 화면)
  return (
    <SafeAreaView style={styles.safeArea}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.centerContainer}
        >
          <Text style={styles.titleText}>연결하기</Text>
          <Text style={styles.subtitleText}>커플 캘린더를 시작하기 위해 동기화하세요.</Text>

          {/* 내 코드 생성 및 표시 영역 */}
          <View style={styles.card}>
            <Text style={styles.cardHeader}>내 연결 코드</Text>
            {pairingCode ? (
               <Text style={styles.codeText}>{pairingCode}</Text>
            ) : (
              <TouchableOpacity 
                style={styles.primaryButton}
                onPress={() => generatePairingCode()}
              >
                <Text style={styles.buttonText}>내 코드 생성하기</Text>
              </TouchableOpacity>
            )}
            <Text style={styles.hintText}>상대방에게 이 코드를 알려주세요.</Text>
          </View>

          <Text style={styles.orText}>- 또는 -</Text>

          {/* 상대방 코드 입력 영역 */}
          <View style={styles.card}>
            <Text style={styles.cardHeader}>상대방 코드 입력</Text>
            <TextInput
              style={styles.input}
              placeholder="6자리 코드 입력"
              placeholderTextColor="#888"
              keyboardType="number-pad"
              maxLength={6}
              value={inputCode}
              onChangeText={setInputCode}
            />
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            <TouchableOpacity 
              style={[styles.primaryButton, { marginTop: 15 }]}
              onPress={async () => {
                Keyboard.dismiss(); // 버튼 누를 때도 키보드 내리기
                if (inputCode.length !== 6) {
                  setError("6자리 코드를 입력해주세요.");
                  return;
                }
                const success = await linkPartner(inputCode);
                if (!success) setError("유효하지 않은 코드이거나 연결에 실패했습니다.");
              }}
            >
              <Text style={styles.buttonText}>연결하기</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </TouchableWithoutFeedback>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#121212', // 다크모드 배경
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#121212',
    padding: 20,
  },
  calendarContainer: {
    flex: 1,
    paddingTop: 0,
    paddingHorizontal: 0,
  },
  loadingText: {
    marginTop: 10,
    color: '#E0E0E0',
    fontSize: 16,
  },
  titleText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#FFFFFF',
    marginBottom: 8,
  },
  subtitleText: {
    fontSize: 14,
    color: '#A0A0A0',
    marginBottom: 40,
    textAlign: 'center',
  },
  card: {
    width: '100%',
    backgroundColor: '#1E1E1E',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderColor: '#333',
    borderWidth: 1,
  },
  cardHeader: {
    fontSize: 16,
    color: '#E0E0E0',
    marginBottom: 16,
  },
  codeText: {
    fontSize: 40,
    fontWeight: 'bold',
    color: '#FFFFFF',
    letterSpacing: 8,
  },
  hintText: {
    marginTop: 16,
    fontSize: 12,
    color: '#777',
  },
  orText: {
    color: '#555',
    marginVertical: 24,
    fontSize: 14,
  },
  input: {
    width: '100%',
    backgroundColor: '#2C2C2C',
    color: '#FFF',
    borderRadius: 8,
    padding: 16,
    fontSize: 24,
    textAlign: 'center',
    letterSpacing: 4,
  },
  primaryButton: {
    backgroundColor: '#333333',
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 8,
    width: '100%',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#555',
  },
  buttonText: {
    color: '#E0E0E0',
    fontSize: 16,
    fontWeight: '600',
  },
  errorText: {
    color: '#FF6B6B',
    fontSize: 12,
    marginTop: 8,
  }
});
