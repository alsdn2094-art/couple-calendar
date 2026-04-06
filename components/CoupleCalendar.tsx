import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, TextInput, ScrollView, Alert, Switch, TouchableWithoutFeedback, Keyboard, PanResponder, UIManager, Platform, Animated, Easing, Dimensions, LayoutAnimation } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Calendar, CalendarList, LocaleConfig } from 'react-native-calendars';
import { addWeeks, addMonths } from 'date-fns';
const SCREEN_WIDTH = Dimensions.get('window').width;
const SCREEN_HEIGHT = Dimensions.get('window').height;

// 캘린더 전체가 화면의 60%를 차지하도록 동적 셀 높이 계산 (하단 40% 패널과 겹침 방지)
const CALENDAR_HEIGHT = SCREEN_HEIGHT * 0.60;
const CUSTOM_CELL_HEIGHT = (CALENDAR_HEIGHT - 100) / 6; // 헤더와 상하단 여백 제외 6단 분할

import { db } from '../config/firebase';
import { collection, addDoc, query, onSnapshot, doc, updateDoc, deleteDoc, getDoc } from 'firebase/firestore';
import { useAuthStore } from '../stores/authStore';
import { sendPushNotification } from '../utils/pushNotifications';

// 한국어 설정
LocaleConfig.locales['ko'] = {
  monthNames: ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'],
  monthNamesShort: ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'],
  dayNames: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
  dayNamesShort: ['일', '월', '화', '수', '목', '금', '토'],
  today: '오늘'
};
LocaleConfig.defaultLocale = 'ko';

interface CalendarEvent {
  id: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  authorId: string;
  isShared: boolean;
  color: string;
  recurrence?: 'none' | 'weekly' | 'monthly';
}

const COLOR_PALETTE = [
  '#FF6B6B', '#FFA06B', '#FFD166', '#06D6A0', '#118AB2', '#073B4C', 
  '#A06CD5', '#E5989B', '#5FA8D3', '#84A59D', '#F28482', '#4A4E69'
];

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// 완전히 분리하여 재렌더링 시마다 새로운 객체가 생성되지 않도록 캐싱 처리하여 버벅임(Swipe Lag) 원천 차단
const system7Theme = {
  backgroundColor: '#FFFFFF',
  calendarBackground: '#FFFFFF',
  textSectionTitleColor: '#000000',
  selectedDayBackgroundColor: '#000',
  selectedDayTextColor: '#FFF',
  todayTextColor: '#000',
  dayTextColor: '#000',
  textDisabledColor: '#999',
  arrowColor: '#000',
  monthTextColor: 'transparent',
  textMonthFontSize: 0,
  indicatorColor: '#000',
  textDayFontFamily: 'DotGothic16_400Regular',
  textMonthFontFamily: 'DotGothic16_400Regular',
  textDayHeaderFontFamily: 'DotGothic16_400Regular',
  textDayFontWeight: 'bold',
  textMonthFontWeight: '900',
  textDayHeaderFontWeight: '900',
  'stylesheet.calendar.header': {
    dayTextAtIndex0: { color: '#9d4d4d', fontWeight: '900', textTransform: 'uppercase' }, // 일요일 검정 -> retro-red
    dayTextAtIndex6: { color: '#4d6a9d', fontWeight: '900', textTransform: 'uppercase' }, // 토요일 검정 -> retro-blue
    dayHeader: { marginTop: 2, marginBottom: 7, width: 32, textAlign: 'center', color: '#000', fontWeight: '900', textTransform: 'uppercase' },
    header: { flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 10, paddingRight: 10, marginTop: 0, alignItems: 'center', display: 'none' }
  },
  'stylesheet.calendar.main': {
    week: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: 0 },
    container: { paddingLeft: 0, paddingRight: 0, backgroundColor: '#FFF' },
    monthView: { backgroundColor: '#FFF' }
  }
} as any;

const modernTheme = {
  backgroundColor: '#121212',
  calendarBackground: '#121212',
  textSectionTitleColor: '#888888',
  selectedDayBackgroundColor: '#333333',
  selectedDayTextColor: '#FFFFFF',
  todayTextColor: '#FFFFFF',
  dayTextColor: '#E0E0E0',
  textDisabledColor: '#333333',
  arrowColor: '#FFFFFF',
  monthTextColor: '#FFFFFF',
  indicatorColor: '#FFFFFF',
  textDayFontWeight: '400',
  textMonthFontWeight: 'bold',
  textDayHeaderFontWeight: '600',
  'stylesheet.calendar.header': {
    dayTextAtIndex0: { color: '#FF6B6B' }, // 일요일
    dayTextAtIndex6: { color: '#5FA8D3' }  // 토요일
  },
  'stylesheet.calendar.main': {
    week: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      marginBottom: 2, // 고정 여백 처리 (JS 재계산 방지)
    }
  }
} as any;

export default function CoupleCalendar() {
  const { user, partnerId, pairingCode, generatePairingCode, anniversaryDate, updateAnniversary } = useAuthStore();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [currentMonth, setCurrentMonth] = useState(new Date().toISOString().slice(0, 7));
  
  // 뷰 상태
  const [viewMode, setViewMode] = useState<'calendarOnly' | 'withAgenda'>('calendarOnly');
  const viewModeRef = useRef(viewMode);

  // 필터 상태 ('all': 모든 일정, 'mine': 내 일정만)
  const [filterMode, setFilterMode] = useState<'all' | 'mine'>('all');

  // 테마 상태 (System 7)
  const [isSystem7, setIsSystem7] = useState(false);

  // 로컬 기기에 테마 설정 동기화
  useEffect(() => {
    AsyncStorage.getItem('theme_is_system7').then(v => {
       if (v === 'true') setIsSystem7(true);
    });
  }, []);

  const toggleTheme = (val: boolean) => {
    setIsSystem7(val);
    AsyncStorage.setItem('theme_is_system7', val ? 'true' : 'false');
  };

  // 모드가 변경될 때마다 ref 업데이트 (콜백 및 PanResponder용)
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);
  
  // 네이티브 가속(60FPS)을 지원하는 Y축 이동 애니메이션 엔진! JS 스레드 차단에 구애받지 않음
  const agendaTranslateY = useRef(new Animated.Value(900)).current; // 900이면 긴 화면에서도 완벽히 그림자까지 안 보이게 바닥 아래로 완전히 숨음
  const calendarTranslateY = useRef(new Animated.Value(0)).current; // 캘린더 전체 네이티브 이동치 (끊김 방지용)

  // 모달 상태
  const [isModalVisible, setModalVisible] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  
  // 상태: 기념일 설정 관련
  const [showAnniversaryPrompt, setShowAnniversaryPrompt] = useState(false);
  const [tempAnniversary, setTempAnniversary] = useState('');

  // 상태: 종료일 캘린더 피커
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);

  // 설정 모달
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  
  // 폼 상태
  const [eventTitle, setEventTitle] = useState('');
  const [eventEndDate, setEventEndDate] = useState('');
  const [eventColor, setEventColor] = useState(COLOR_PALETTE[0]);
  const [isShared, setIsShared] = useState(true);
  const [recurrence, setRecurrence] = useState<'none' | 'weekly' | 'monthly'>('none');

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'events'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedEvents: CalendarEvent[] = [];
      snapshot.forEach((docSnap) => {
        const rawData = docSnap.data();
        const data = {
          ...rawData,
          startDate: rawData.startDate || rawData.date || new Date().toISOString().split('T')[0],
          endDate: rawData.endDate || rawData.startDate || rawData.date || new Date().toISOString().split('T')[0],
          color: rawData.color || '#E0E0E0',
          recurrence: rawData.recurrence || 'none'
        } as Omit<CalendarEvent, 'id'>;

        if (data.authorId === user.uid) {
           fetchedEvents.push({ id: docSnap.id, ...data });
        } else if (data.authorId === partnerId && data.isShared) {
           fetchedEvents.push({ id: docSnap.id, ...data });
        }
      });
      setEvents(fetchedEvents);
    });
    return () => unsubscribe();
  }, [user, partnerId]);

  // 필터가 적용된 이벤트 리스트 (달력과 일정 목록에 공통으로 쓰임)
  const filteredEvents = useMemo(() => {
    if (filterMode === 'mine') {
      return events.filter(e => e.authorId === user?.uid);
    }
    return events;
  }, [events, filterMode, user]);

  // 반복 일정을 메모리 상에서 가상으로 팽창(expand)시킴 (최대 2년 또는 100회)
  const expandedEvents = useMemo(() => {
    const result: CalendarEvent[] = [];
    const limitDate = new Date();
    limitDate.setFullYear(limitDate.getFullYear() + 2); // 2년 제한

    filteredEvents.forEach(ev => {
      if (!ev.recurrence || ev.recurrence === 'none') {
        result.push(ev);
      } else {
        const MAX_INSTANCES = 100;
        let instances = 0;
        
        let currentStart = new Date(ev.startDate);
        let currentEnd = new Date(ev.endDate);

        while (currentStart <= limitDate && instances < MAX_INSTANCES) {
          result.push({
            ...ev,
            id: `${ev.id}-recur-${instances}`,
            startDate: currentStart.toISOString().split('T')[0],
            endDate: currentEnd.toISOString().split('T')[0]
          });

          if (ev.recurrence === 'weekly') {
            currentStart = addWeeks(currentStart, 1);
            currentEnd = addWeeks(currentEnd, 1);
          } else if (ev.recurrence === 'monthly') {
            currentStart = addMonths(currentStart, 1);
            currentEnd = addMonths(currentEnd, 1);
          }
          instances++;
        }
      }
    });

    return result;
  }, [filteredEvents]);

  // 다중일 연속 띠를 위한 Layer 알고리즘
  const dayLayers = useMemo(() => {
    const layers: Record<string, string[]> = {};
    const sortedEvents = [...expandedEvents].sort((a, b) => {
      const startDiff = new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
      if (startDiff !== 0) return startDiff;
      const aSpan = new Date(a.endDate).getTime() - new Date(a.startDate).getTime();
      const bSpan = new Date(b.endDate).getTime() - new Date(b.startDate).getTime();
      return bSpan - aSpan; // 긴 일정이 먼저 베이스에 깔리도록
    });

    sortedEvents.forEach(ev => {
      let current = new Date(ev.startDate);
      let end = new Date(ev.endDate);
      
      let layerIndex = 0;
      let conflict = true;
      while (conflict) {
        conflict = false;
        let pDate = new Date(current);
        while (pDate <= end) {
          const dStr = pDate.toISOString().split('T')[0];
          if (layers[dStr] && layers[dStr][layerIndex] && layers[dStr][layerIndex] !== 'empty') {
             conflict = true;
             layerIndex++;
             break;
          }
          pDate.setDate(pDate.getDate() + 1);
        }
      }

      current = new Date(ev.startDate);
      while (current <= end) {
        const dateString = current.toISOString().split('T')[0];
        if (!layers[dateString]) layers[dateString] = [];
        while(layers[dateString].length <= layerIndex) {
           layers[dateString].push('empty');
        }
        layers[dateString][layerIndex] = ev.id;
        current.setDate(current.getDate() + 1);
      }
    });

    return layers;
  }, [filteredEvents]);

  // markedDates 계산 (filteredEvents 기준)
  const markedDatesForUpdate = useMemo(() => {
    const marks: { [key: string]: any } = {};

    // 1. 선택된 날짜 마킹
    marks[selectedDate] = {
      selected: true,
      selectedColor: '#333333',
      customStyles: {
        container: {
          backgroundColor: '#2A2A2A',
        },
        text: {
          color: '#FFFFFF',
        },
      },
    };

    // 2. 이벤트 마킹 (점 또는 커스텀 스타일)
    expandedEvents.forEach(ev => {
      let current = new Date(ev.startDate);
      let end = new Date(ev.endDate);

      while (current <= end) {
        const dateString = current.toISOString().split('T')[0];
        if (!marks[dateString]) {
          marks[dateString] = { dots: [] };
        }
        if (!marks[dateString].dots) {
          marks[dateString].dots = [];
        }
        // 중복 방지
        if (!marks[dateString].dots.some((dot: any) => dot.key === ev.id)) {
          marks[dateString].dots.push({
            key: ev.id,
            color: ev.color,
            selectedDotColor: ev.color,
          });
        }
        current.setDate(current.getDate() + 1);
      }
    });

    return marks;
  }, [expandedEvents, selectedDate]);

  // 선택된 날짜의 이벤트 필터링
  const dailyEvents = useMemo(() => {
    return expandedEvents.filter(ev => {
      const matchStart = ev.startDate <= selectedDate;
      const matchEnd = (ev.endDate || ev.startDate) >= selectedDate;
      return matchStart && matchEnd;
    });
  }, [expandedEvents, selectedDate]);

  const toggleViewMode = (targetMode: 'calendarOnly' | 'withAgenda') => {
    // 최신 상태를 참조하도록 수정 (클로저 트랩 방지)
    console.log(`[디버깅-애니메이션] 🔄 토글 요청! 현재상태: ${viewModeRef.current} -> 목표상태: ${targetMode}`);
    if (viewModeRef.current === targetMode) {
       console.log(`[디버깅-애니메이션] ❌ 화면이 이미 ${targetMode} 상태여서 애니메이션을 스킵합니다.`);
       return;
    }
    console.log(`[디버깅-애니메이션] 🚀 하드웨어 가속 애니메이션 시작! (BottomSheet 슬라이드 업다운)`);

    // 캘린더 크기를 줄이는 무거운 Layout JS 연산 완전 삭제 (프레임 끊김 원인 제거)
    // 대신 캘린더 '전체 뷰' 자체를 바텀시트가 밀어올리듯 순수 네이티브(GPU)로 위로 당겨버립니다!
    setViewMode(targetMode);

    // 180프레임(초고주사율)의 감각을 물리적으로 속여서 만들어내는 하이퍼-스프링 엔진 투입!
    Animated.parallel([
      Animated.spring(agendaTranslateY, {
        toValue: targetMode === 'withAgenda' ? 0 : 900,
        stiffness: 450, // 빛의 속도 출발
        damping: 32,    // 부드럽게 멈추는 완벽 제동
        mass: 0.5,      // 질량을 극도로 낮춰 즉각 반응
        restSpeedThreshold: 0.1, // ★핵심: 눈에 안보이는 서브픽셀 단위까지 끝까지 물리 계산을 돌려 180Hz의 질감을 구현
        restDisplacementThreshold: 0.1,
        useNativeDriver: true,
      }),
      Animated.spring(calendarTranslateY, {
        toValue: targetMode === 'withAgenda' ? -65 : 0, // 상단 헤더를 가리면서 위젯 여백을 살려두는 정도 (-65px)
        stiffness: 450,
        damping: 32,
        mass: 0.5,
        restSpeedThreshold: 0.1,
        restDisplacementThreshold: 0.1,
        useNativeDriver: true,
      })
    ]).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponderCapture: (evt, gestureState) => {
         // 치명적 조율: 안드로이드 FlatList(달력 좌우 넘기기)가 너무 예민해서 위아래 위로 당기는 제스처를 뺏어가는 현상 방지.
         // 위아래로 고작 "5 픽셀"만 움직여도, 그것이 좌우 움직임보다 크기만 하면 좌우 넘기기를 무시하고 즉시 상하 권한을 강제로 가져옵니다!
         return Math.abs(gestureState.dy) > 5 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx) * 1.1;
      },
      onPanResponderRelease: (evt, gestureState) => {
        const { dy, vy } = gestureState;
        
        // 수직(상하) 스와이프 (어젠다 바텀시트 열기/닫기)
        if (dy < -30 || vy < -0.5) {
           console.log(`[디버깅-제스처] ⬆️ 리스트 열기`);
           toggleViewMode('withAgenda');
        } else if (dy > 30 || vy > 0.5) {
           console.log(`[디버깅-제스처] ⬇️ 리스트 닫기`);
           toggleViewMode('calendarOnly');
        }
      }
    })
  ).current;

  const getEmojiForTitle = (title: string) => {
    if (title.includes('생일')) return '🎂 ';
    if (title.includes('데이트')) return '👩‍❤️‍👨 ';
    if (title.includes('여행')) return '✈️ ';
    if (title.includes('기념일') || title.includes('결혼')) return '🎊 ';
    if (title.includes('회의') || title.includes('미팅')) return '💼 ';
    if (title.includes('운동') || title.includes('헬스')) return '🏋️‍♂️ ';
    return '';
  };

  const getDDayText = () => {
    if (!anniversaryDate) return "만난 날을 설정해주세요";
    
    const today = new Date();
    today.setHours(0,0,0,0);
    const anniv = new Date(anniversaryDate);
    anniv.setHours(0,0,0,0);
    
    const diffTime = today.getTime() - anniv.getTime();
    const daysSince = Math.floor(diffTime / (1000 * 60 * 60 * 24)) + 1;
    
    const nextAnniv = new Date(anniv);
    nextAnniv.setFullYear(today.getFullYear());
    if (nextAnniv < today) {
      nextAnniv.setFullYear(today.getFullYear() + 1);
    }
    const years = nextAnniv.getFullYear() - anniv.getFullYear();
    const diffToNext = Math.ceil((nextAnniv.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    
    if (diffToNext === 0) return `D+${daysSince} (${years}주년 D-Day)`;
    return `D+${daysSince} (${years}주년 D-${diffToNext})`;
  };

  const openAnniversaryModal = () => {
    setTempAnniversary(anniversaryDate || new Date().toISOString().split('T')[0]);
    setShowAnniversaryPrompt(true);
  };

  const saveAnniversaryModal = () => {
    if (tempAnniversary.length === 10) {
      updateAnniversary(tempAnniversary);
    }
    setShowAnniversaryPrompt(false);
  };

  const openAddModal = () => {
    setEditingEventId(null);
    setEventTitle('');
    setEventEndDate(selectedDate);
    setEventColor(COLOR_PALETTE[0]);
    setIsShared(true);
    setRecurrence('none');
    setModalVisible(true);
  };

  const openEditModal = (ev: CalendarEvent) => {
    if (ev.authorId !== user?.uid) {
      Alert.alert('권한 없음', '파트너의 일정은 수정할 수 없습니다.');
      return;
    }
    const originalId = ev.id.split('-recur-')[0];
    setEditingEventId(originalId);
    setEventTitle(ev.title);
    setEventEndDate(ev.endDate);
    setEventColor(ev.color || COLOR_PALETTE[0]);
    setIsShared(ev.isShared);
    setRecurrence(ev.recurrence || 'none');
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!eventTitle.trim() || !user) return;
    
    let finalEndDate = eventEndDate;
    if (new Date(finalEndDate) < new Date(selectedDate)) {
      finalEndDate = selectedDate;
    }

    const eventData = {
      title: eventTitle,
      startDate: selectedDate,
      endDate: finalEndDate,
      authorId: user.uid,
      isShared,
      color: eventColor,
      recurrence,
      updatedAt: new Date().toISOString()
    };

    if (editingEventId) {
      await updateDoc(doc(db, 'events', editingEventId), eventData);
    } else {
      await addDoc(collection(db, 'events'), { ...eventData, createdAt: new Date().toISOString() });
    }
    
    setModalVisible(false);

    if (isShared && partnerId) {
      try {
        const partnerDoc = await getDoc(doc(db, 'users', partnerId));
        if (partnerDoc.exists()) {
          const pData = partnerDoc.data();
          if (pData.pushToken) {
            const bodyTxt = editingEventId ? `'${eventTitle}' 일정이 수정되었어요.` : `새 일정 '${eventTitle}'이(가) 등록되었어요.`;
            await sendPushNotification(pData.pushToken, '📅 캘린더 업데이트', bodyTxt);
          }
        }
      } catch (e) {
        console.log("Push failed", e);
      }
    }
  };

  const handleDelete = async () => {
    if (!editingEventId || !user) return;
    Alert.alert('삭제 확인', '정말 이 일정을 삭제하시겠습니까?', [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: async () => {
        await deleteDoc(doc(db, 'events', editingEventId));
        setModalVisible(false);
        
        if (isShared && partnerId) {
          try {
            const partnerDoc = await getDoc(doc(db, 'users', partnerId));
            if (partnerDoc.exists() && partnerDoc.data().pushToken) {
              await sendPushNotification(partnerDoc.data().pushToken, '🗑️ 캘린더 업데이트', `'${eventTitle}' 일정이 삭제되었어요.`);
            }
          } catch(e) {}
        }
      }}
    ]);
  };

  // 커스텀 달력 렌더러 (상세 뷰 모드일 때 텍스트 표시)
  const renderCustomDay = ({ date, state }: any) => {
    const dStr = date.dateString;
    const isSelected = dStr === selectedDate;
    const dayOfWeek = new Date(dStr).getDay();
    
    let dayEvents: CalendarEvent[] = [];
    if (dayLayers[dStr]) {
      const activeIds = dayLayers[dStr].filter(id => id !== 'empty');
      dayEvents = activeIds.map(id => expandedEvents.find(e => e.id === id)!).filter(Boolean);
    }

    return (
      <TouchableOpacity 
        style={[
          styles.customDayCell, 
          isSelected && styles.customDaySelected,
          isSystem7 && { borderRightWidth: 2, borderBottomWidth: 2, borderColor: '#000', padding: 0, justifyContent: 'flex-start', alignItems: 'stretch' }
        ]}
        onPress={() => {
           if (isSelected) {
             openAddModal();
           } else {
             setSelectedDate(dStr);
             toggleViewMode('withAgenda');
           }
        }}
      >
        <Text style={[
          styles.customDayText, 
          state === 'disabled' && {color: '#555'}, 
          state === 'today' && {color: '#FFF', fontWeight: 'bold'},
          dayOfWeek === 0 && state !== 'disabled' && {color: '#FF6B6B'}, // 일요일 빨강
          dayOfWeek === 6 && state !== 'disabled' && {color: '#5FA8D3'},  // 토요일 파랑
          isSystem7 && { position: 'absolute', top: 2, left: 4, zIndex: 10, color: state === 'disabled' ? '#CCC' : '#000', fontFamily: 'DotGothic16_400Regular', fontWeight: 'bold' },
          isSystem7 && dayOfWeek === 0 && state !== 'disabled' && {color: '#9d4d4d'},
          isSystem7 && dayOfWeek === 6 && state !== 'disabled' && {color: '#4d6a9d'},
          isSystem7 && isSelected && { color: '#FFF', backgroundColor: '#000' },
          isSystem7 && state === 'today' && !isSelected && { color: '#FFF', backgroundColor: '#000' }
        ]}>
          {date.day}
        </Text>
        <ScrollView style={[styles.customDayEvents, isSystem7 && { marginTop: 20, width: '100%', paddingHorizontal: 0 }]} showsVerticalScrollIndicator={false} scrollEnabled={false}>
          {dayEvents.slice(0, 4).map((ev, i) => {
            const isStart = ev.startDate === dStr;
            const isEnd = ev.endDate === dStr;
            const isAgendaMode = viewMode === 'withAgenda';
            return (
              <View 
                key={ev.id + i} 
                style={[
                  styles.miniEventBadge, 
                  isAgendaMode && { height: 4, marginBottom: 2, borderRadius: 0 }, // 요약모드일 땐 얇은 줄
                  { backgroundColor: ev.color, marginBottom: isAgendaMode ? 2 : 2 },
                  isStart && { borderTopLeftRadius: 4, borderBottomLeftRadius: 4, marginLeft: 2 },
                  isEnd && { borderTopRightRadius: 4, borderBottomRightRadius: 4, marginRight: 2 },
                  (!isStart && !isEnd) && { borderRadius: 0 },
                  isSystem7 && { height: isAgendaMode ? 6 : 14, marginLeft: 0, marginRight: 0, paddingLeft: 4, borderColor: '#000', borderWidth: 1, borderRadius: 0, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderTopRightRadius: 0, borderBottomRightRadius: 0, borderRightWidth: 0, borderLeftWidth: 0 }
                ]}
              >
                {!isAgendaMode && (
                  <Text style={[styles.miniEventText, isSystem7 && {color: '#FFF', fontFamily: 'DotGothic16_400Regular', fontWeight: 'bold', fontSize: 8}]} numberOfLines={1}>
                    {/* 달이 바뀌어도(1일) 중복 출력 금지! 오직 '시작일'과 새로운 줄(일요일) 시작에만 출력하여 깔끔함 유지 */}
                    {isStart || dayOfWeek === 0 ? ev.title : ''} 
                  </Text>
                )}
              </View>
            );
          })}
          {dayEvents.length > 4 && viewMode !== 'withAgenda' && (
            <Text style={{fontSize: 9, color: '#888', textAlign: 'center'}}>+{dayEvents.length - 4}</Text>
          )}
        </ScrollView>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      {/* 전체 제스처 감지 래퍼: 달력 포함 화면 어디서나 위아래 스와이프가 먹힙니다! */}
      <View style={{flex: 1, backgroundColor: isSystem7 ? '#F9F9F9' : '#121212'}} {...panResponder.panHandlers}>
        {/* 상단바(Status Bar) 영역으로 글자가 침범하지 않게 클리핑 마스크 역할을 하는 컨테이너 */}
        <View style={{ flex: 1, overflow: 'hidden' }}>
          {/* 60프레임 방어벽: 달력 레이아웃을 쪼그라트리지 않고, GPU 가속으로 통째로 위로 부드럽게 밀어줍니다 */}
          <Animated.View style={[{ flex: 1, backgroundColor: isSystem7 ? '#FFFFFF' : '#121212', transform: [{ translateY: calendarTranslateY }] }, isSystem7 && { borderWidth: 4, borderColor: '#000', shadowColor: '#000', shadowOffset: { width: 4, height: 4 }, shadowOpacity: 1, shadowRadius: 0, margin: 8 }]}>
          
          {isSystem7 ? (
            <View style={{height: 48, borderBottomWidth: 4, borderBottomColor: '#000', flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF'}}>
               <View style={{...StyleSheet.absoluteFillObject, flexDirection: 'column', justifyContent: 'space-evenly', paddingVertical: 2}}>
                  {[1,2,3,4,5,6,7,8].map(i => <View key={i} style={{height: 2, backgroundColor: '#000'}}/>)}
               </View>
               <View style={{flex: 1, alignItems: 'center', justifyContent: 'center'}}>
                 <View style={{backgroundColor: '#FFF', paddingHorizontal: 20, borderLeftWidth: 4, borderRightWidth: 4, borderColor: '#000', height: '100%', justifyContent: 'center'}}>
                   <Text style={{fontFamily: 'DotGothic16_400Regular', fontWeight: 'bold', fontSize: 20, color: '#000', textTransform: 'uppercase'}}>{new Date(currentMonth + '-01').toLocaleString('en-US', {month: 'long', year: 'numeric'})}</Text>
                 </View>
               </View>
               <TouchableOpacity onPress={() => setShowSettingsModal(true)} style={{position: 'absolute', right: 0, top: 0, bottom: 0, width: 48, backgroundColor: '#FFF', borderLeftWidth: 4, borderColor: '#000', alignItems: 'center', justifyContent: 'center'}}>
                 <Text style={{ fontSize: 24, color: '#000' }}>⚙️</Text>
               </TouchableOpacity>
            </View>
          ) : (
            <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 20, marginVertical: 12}}>
               {/* 왼쪽 D-Day */}
               <Text style={[styles.anniversaryText, { color: '#E0E0E0', fontSize: 16, backgroundColor: 'transparent', paddingHorizontal: 0, borderWidth: 0 }]}>{getDDayText()}</Text>

               <View style={{flexDirection: 'row', gap: 10}}>
                 <View style={[styles.filterToggleContainer]}>
                   <TouchableOpacity onPress={() => setFilterMode('all')} style={[styles.filterBtn, filterMode === 'all' && styles.filterBtnActive]}>
                     <Text style={[styles.filterBtnText, filterMode === 'all' && styles.filterBtnTextActive]}>모든 일정</Text>
                   </TouchableOpacity>
                   <TouchableOpacity onPress={() => setFilterMode('mine')} style={[styles.filterBtn, filterMode === 'mine' && styles.filterBtnActive]}>
                     <Text style={[styles.filterBtnText, filterMode === 'mine' && styles.filterBtnTextActive]}>개인만</Text>
                   </TouchableOpacity>
                 </View>
                 <TouchableOpacity onPress={() => setShowSettingsModal(true)} style={[styles.filterBtn, { backgroundColor: '#333', borderWidth: 1, borderColor: '#555', paddingHorizontal: 10, justifyContent: 'center' }]}>
                   <Text style={{ fontSize: 16, color: '#FFF' }}>⚙️</Text>
                 </TouchableOpacity>
               </View>
            </View>
          )}

          <CalendarList
          key={isSystem7 ? 'sys7' : 'modern'} // 테마 변경 시 강제 리마운트하여 딜레이 렌더링 버그 수정
          showSixWeeks={true} // 항상 6줄을 그려 5주인 달의 텅 빈 검정화면 여백 버그 해결
          horizontal={true}
          pagingEnabled={true} // 치명적 버그수정: 안드로이드 커스텀 페이징 엔진 원복 (안정성 최우선)
          calendarWidth={SCREEN_WIDTH}
          pastScrollRange={24}
          futureScrollRange={24}
          monthFormat={'yyyy년 MM월'}
          current={currentMonth + '-01'}
          hideExtraDays={false} // 달과 달 사이 빈 공간에 (이전/다음 달) 날짜를 표시하여 긴 일정이 끊기지 않도록!
          onDayPress={(day: any) => {
             if (selectedDate === day.dateString) {
                openAddModal();
             } else {
                setSelectedDate(day.dateString);
                toggleViewMode('withAgenda');
             }
          }}
          onVisibleMonthsChange={(months: any) => {
             // 화면에 진짜로 표시되는 달이 바뀔 때 업데이트! (부드러운 스크롤 동안 다음 달 정보가 완벽히 보임)
             if (months && months.length > 0) {
                setCurrentMonth(months[0].dateString.slice(0, 7));
             }
          }}
          markingType={'custom'}
          markedDates={markedDatesForUpdate}
            dayComponent={renderCustomDay}
            theme={isSystem7 ? system7Theme : modernTheme}
            style={styles.calendarCard}
          />
        </Animated.View>
        </View>

        {/* 리스트 영역: 안드로이드에서도 끊김 없이 60프레임으로 동작하는 네이티브 드라이버 BottomSheet */}
        <Animated.View style={[{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: SCREEN_HEIGHT * 0.40, // 전체 화면의 40% (캘린더 60%와 완벽히 맞아떨어짐)
          transform: [{ translateY: agendaTranslateY }],
          backgroundColor: isSystem7 ? '#FFFFFF' : '#1E1E1E',
          shadowColor: '#000',
          shadowOffset: isSystem7 ? { width: 4, height: 4 } : { width: 0, height: -4 },
          shadowOpacity: isSystem7 ? 1 : 0.5,
          shadowRadius: isSystem7 ? 0 : 10,
          borderWidth: isSystem7 ? 4 : 0,
          borderColor: '#000',
          elevation: 10,
          borderRadius: 0, // 둥근 영역 모두 삭제 (각진 디자인)
        }, isSystem7 && { marginHorizontal: 8, marginBottom: 8 }]}>
          <ScrollView style={styles.agendaContainer}>
            <View style={[styles.agendaHeader, isSystem7 && {marginBottom: 12}]}>
               {isSystem7 ? (
                 <View style={{flexDirection: 'row', alignItems: 'center', flex: 1, borderBottomWidth: 4, borderBottomColor: '#000', paddingBottom: 10}}>
                   <Text style={{fontSize: 16, marginRight: 8, color: '#000'}}>📅</Text>
                   <Text style={{color: '#000', fontFamily: 'DotGothic16_400Regular', fontWeight: 'bold', fontSize: 20}}>Up Next</Text>
                   <View style={{position: 'absolute', left: '50%', transform: [{translateX: -20}], gap: 4}}>
                      <View style={{width: 40, height: 2, backgroundColor: '#000'}}/>
                      <View style={{width: 40, height: 2, backgroundColor: '#000'}}/>
                   </View>
                 </View>
               ) : (
                 <Text style={styles.agendaTitle}>{selectedDate} 일정</Text>
               )}
              {!isSystem7 && (
                <TouchableOpacity onPress={openAddModal} style={[styles.addButton, isSystem7 && {backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0, shadowColor: '#000', shadowOffset: {width: 2, height: 2}, shadowOpacity: 1, shadowRadius: 0}]}>
                  <Text style={[styles.addButtonText, isSystem7 && {color: '#000', fontFamily: 'DotGothic16_400Regular', fontWeight: 'bold'}]}>+ 추가</Text>
                </TouchableOpacity>
              )}
            </View>

            {dailyEvents.length === 0 ? (
              <Text style={styles.emptyText}>일정이 없습니다.</Text>
            ) : (
              dailyEvents.map(ev => (
                <TouchableOpacity 
                  key={ev.id} 
                  style={[styles.eventCard, { borderLeftColor: ev.color || '#555' }, isSystem7 && {backgroundColor: '#FFF', borderWidth: 0, paddingVertical: 8, paddingHorizontal: 0, borderBottomWidth: 1, borderBottomColor: '#CCC', borderLeftWidth: 0, borderRadius: 0}]}
                  onPress={() => openEditModal(ev)}
                >
                  {isSystem7 ? (
                    <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%'}}>
                       <View style={{flexDirection: 'row', alignItems: 'center', gap: 12}}>
                         <View style={{width: 48, height: 48, borderWidth: 2, borderColor: '#000', alignItems: 'center', justifyContent: 'center'}}>
                           <Text style={{fontSize: 10, fontFamily: 'DotGothic16_400Regular', color: '#000', marginBottom: 2}}>{ev.startDate.slice(5, 7)}월</Text>
                           <Text style={{fontSize: 20, fontFamily: 'DotGothic16_400Regular', color: '#000', fontWeight: 'bold'}}>{ev.startDate.slice(8, 10)}</Text>
                         </View>
                         <View>
                           <Text style={{color: '#000', fontFamily: 'DotGothic16_400Regular', fontWeight: 'bold', fontSize: 16}}>{getEmojiForTitle(ev.title)}{ev.title}</Text>
                           <Text style={{color: '#555', fontFamily: 'DotGothic16_400Regular', fontSize: 11, marginTop: 2}}>{ev.startDate !== ev.endDate ? `${ev.startDate} ~ ${ev.endDate}` : ev.startDate}</Text>
                         </View>
                       </View>
                       <View style={{borderWidth: 2, borderColor: '#000', paddingHorizontal: 16, paddingVertical: 6, backgroundColor: '#FFF'}}>
                         <Text style={{color: '#000', fontFamily: 'DotGothic16_400Regular', fontSize: 10, fontWeight: 'bold'}}>VIEW</Text>
                       </View>
                    </View>
                  ) : (
                    <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}>
                      <View>
                        <Text style={[styles.eventTitle]}>{getEmojiForTitle(ev.title)}{ev.title}</Text>
                        <Text style={[styles.eventBadge]}>
                          {ev.authorId === user?.uid 
                            ? (ev.isShared ? '내가 공유함' : '비공개(개인)') 
                            : '파트너가 공유함'}
                        </Text>
                      </View>
                      {ev.startDate !== ev.endDate && (
                         <Text style={{color: '#888', fontSize: 11}}>{ev.startDate.slice(5)} ~ {ev.endDate.slice(5)}</Text>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
        </Animated.View>
      </View>

      {/* 기념일 모달 위치를 맨 아래로 이동 */}
      <Modal visible={showAnniversaryPrompt} animationType="fade" transparent={true}>
        <TouchableWithoutFeedback onPress={() => setShowAnniversaryPrompt(false)}>
          <View style={styles.modalOverlay}>
            <TouchableWithoutFeedback>
              <View style={[styles.modalContent, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]}>
                {isSystem7 && (
                  <View style={{position: 'absolute', top: 0, left: 0, right: 0, height: 26, borderWidth: 2, borderColor: '#000', backgroundColor: '#FFF', flexDirection: 'column', justifyContent: 'space-evenly', paddingVertical: 2}}>
                    {[1,2,3,4,5,6].map(i => <View key={i} style={{height: 1, backgroundColor: '#000'}}/>)}
                  </View>
                )}
                <Text style={[styles.modalTitle, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular', marginTop: 10 }]}>우리가 만난 날 💖</Text>
                <Text style={[{color: '#888', marginBottom: 15, textAlign: 'center'}, isSystem7 && { color: '#555', fontFamily: 'DotGothic16_400Regular' }]}>날짜 형식: YYYY-MM-DD</Text>
                <TextInput
                  style={[styles.input, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, color: '#000', borderRadius: 0, fontFamily: 'DotGothic16_400Regular' }]}
                  value={tempAnniversary}
                  onChangeText={setTempAnniversary}
                  keyboardType="numeric"
                />
                <View style={{flexDirection: 'row', marginTop: 20, gap: 10}}>
                  <TouchableOpacity style={[styles.cancelBtn, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]} onPress={() => setShowAnniversaryPrompt(false)}>
                    <Text style={[styles.cancelBtnText, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>취소</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.saveBtn, isSystem7 && { backgroundColor: '#000', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]} onPress={saveAnniversaryModal}>
                    <Text style={[styles.btnText, isSystem7 && { color: '#FFF', fontFamily: 'DotGothic16_400Regular' }]}>저장</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* Settings Modal */}
      <Modal visible={showSettingsModal} animationType="fade" transparent={true}>
        <TouchableWithoutFeedback onPress={() => setShowSettingsModal(false)}>
          <View style={styles.modalOverlay}>
            <TouchableWithoutFeedback>
              <View style={[styles.modalContent, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]}>
                {isSystem7 && (
                  <View style={{position: 'absolute', top: 0, left: 0, right: 0, height: 26, borderWidth: 2, borderColor: '#000', backgroundColor: '#FFF', flexDirection: 'column', justifyContent: 'space-evenly', paddingVertical: 2}}>
                    {[1,2,3,4,5,6].map(i => <View key={i} style={{height: 1, backgroundColor: '#000'}}/>)}
                    <View style={{position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'center', alignItems: 'center'}}>
                      <Text style={{backgroundColor: '#FFF', paddingHorizontal: 10, color: '#000', fontFamily: 'DotGothic16_400Regular', fontWeight: 'bold'}}>Settings</Text>
                    </View>
                  </View>
                )}
                <Text style={[styles.modalTitle, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular', marginTop: 15 }]}>⚙️ 앱 설정</Text>
                
                <View style={[styles.inputGroup, { marginTop: 10 }]}>
                  <View style={[styles.switchRow, { marginBottom: 10 }]}>
                    <Text style={[styles.switchLabel, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>테마: {isSystem7 ? '1991 O.S.' : '모던 다크'}</Text>
                    <Switch
                      trackColor={{ false: '#333333', true: '#000' }}
                      thumbColor={isSystem7 ? '#FFF' : '#888'}
                      onValueChange={toggleTheme}
                      value={isSystem7}
                    />
                  </View>
                </View>

                <View style={styles.inputGroup}>
                  <Text style={[styles.label, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>기념일 변경하기</Text>
                  <TouchableOpacity onPress={() => { setShowSettingsModal(false); openAnniversaryModal(); }} style={[styles.cancelBtn, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]}>
                    <Text style={[styles.cancelBtnText, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>D-Day 설정 열기</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.inputGroup}>
                  <Text style={[styles.label, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>계정 연동 상태</Text>
                  
                  {/* 내 코드 확인/생성 영역 */}
                  <View style={{ backgroundColor: isSystem7 ? '#FFF' : '#2A2A2A', padding: 10, borderRadius: isSystem7 ? 0 : 8, borderWidth: isSystem7 ? 2 : 1, borderColor: isSystem7 ? '#000' : '#444', marginBottom: 10 }}>
                    <Text style={[styles.label, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>내 연결 코드</Text>
                    {pairingCode ? (
                      <Text style={[{ fontSize: 28, fontWeight: 'bold', color: isSystem7 ? '#000' : '#FFF', letterSpacing: 5, textAlign: 'center' }, isSystem7 && { fontFamily: 'DotGothic16_400Regular' }]}>{pairingCode}</Text>
                    ) : (
                      <TouchableOpacity onPress={generatePairingCode} style={[styles.cancelBtn, isSystem7 && { backgroundColor: '#000', borderColor: '#000', borderWidth: 2, borderRadius: 0, paddingVertical: 10 }]}>
                        <Text style={[styles.cancelBtnText, isSystem7 && { color: '#FFF', fontFamily: 'DotGothic16_400Regular' }]}>코드 생성하기</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <Text style={[styles.switchLabel, { fontSize: 13, color: '#888' }, isSystem7 && { color: '#555', fontFamily: 'DotGothic16_400Regular' }]}>
                    {partnerId ? `연동된 파트너: ${partnerId}` : '현재 연동된 파트너가 없습니다.'}
                  </Text>
                </View>

                <TouchableOpacity style={[styles.saveBtn, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0, marginTop: 10 }]} onPress={() => setShowSettingsModal(false)}>
                  <Text style={[styles.btnText, isSystem7 && { fontFamily: 'DotGothic16_400Regular' }]}>닫기</Text>
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* 모달 */}
      <Modal visible={isModalVisible} animationType="fade" transparent={true}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <View style={styles.modalOverlay}>
            <TouchableWithoutFeedback>
              <View style={[styles.modalContent, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]}>
                {isSystem7 && (
                  <View style={{position: 'absolute', top: 0, left: 0, right: 0, height: 26, borderWidth: 2, borderColor: '#000', backgroundColor: '#FFF', flexDirection: 'column', justifyContent: 'space-evenly', paddingVertical: 2}}>
                    {[1,2,3,4,5,6].map(i => <View key={i} style={{height: 1, backgroundColor: '#000'}}/>)}
                  </View>
                )}
                <Text style={[styles.modalTitle, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular', marginTop: 10 }]}>{editingEventId ? '일정 수정' : '새 일정'}</Text>
                
                <View style={styles.inputGroup}>
                  <Text style={[styles.label, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>제목</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="일정 이름"
                    placeholderTextColor="#666"
                    value={eventTitle}
                    onChangeText={setEventTitle}
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>종료 날짜</Text>
                  <TouchableOpacity onPress={() => setShowEndDatePicker(!showEndDatePicker)}>
                    <View style={styles.input}>
                      <Text style={{color: '#FFF', fontSize: 16}}>{eventEndDate}</Text>
                    </View>
                  </TouchableOpacity>
                  
                  {showEndDatePicker && (
                    <View style={{marginTop: 10, borderRadius: 10, overflow: 'hidden'}}>
                      <Calendar
                        monthFormat={'yyyy년 MM월'}
                        current={eventEndDate}
                        minDate={selectedDate}
                        onDayPress={(day: any) => {
                          setEventEndDate(day.dateString);
                          setShowEndDatePicker(false);
                        }}
                        theme={{
                          backgroundColor: '#2A2A2A',
                          calendarBackground: '#2A2A2A',
                          textSectionTitleColor: '#888888',
                          selectedDayBackgroundColor: '#E0E0E0',
                          selectedDayTextColor: '#111',
                          todayTextColor: '#FFFFFF',
                          dayTextColor: '#E0E0E0',
                          textDisabledColor: '#333333',
                          arrowColor: '#FFFFFF',
                          monthTextColor: '#FFFFFF',
                        }}
                      />
                    </View>
                  )}
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>반복 설정</Text>
                  <View style={styles.recurrenceRow}>
                    <TouchableOpacity style={[styles.recurrenceBtn, recurrence === 'none' && styles.recurrenceBtnActive]} onPress={() => setRecurrence('none')}>
                      <Text style={[styles.recurrenceText, recurrence === 'none' && styles.recurrenceTextActive]}>반복 안함</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.recurrenceBtn, recurrence === 'weekly' && styles.recurrenceBtnActive]} onPress={() => setRecurrence('weekly')}>
                      <Text style={[styles.recurrenceText, recurrence === 'weekly' && styles.recurrenceTextActive]}>매주</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.recurrenceBtn, recurrence === 'monthly' && styles.recurrenceBtnActive]} onPress={() => setRecurrence('monthly')}>
                      <Text style={[styles.recurrenceText, recurrence === 'monthly' && styles.recurrenceTextActive]}>매월</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>색상 선택</Text>
                  <View style={styles.colorGrid}>
                    {COLOR_PALETTE.map((c) => (
                      <TouchableOpacity 
                        key={c}
                        style={[styles.colorCircle, { backgroundColor: c }, eventColor === c && styles.selectedColor]}
                        onPress={() => setEventColor(c)}
                      />
                    ))}
                  </View>
                </View>

                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>공유하기 (파트너에게 표시)</Text>
                  <Switch
                    trackColor={{ false: '#333333', true: '#E0E0E0' }}
                    thumbColor={isShared ? '#FFFFFF' : '#888888'}
                    onValueChange={(val) => setIsShared(val)}
                    value={isShared}
                  />
                </View>

                <View style={styles.modalButtons}>
                  {editingEventId && (
                    <TouchableOpacity style={[styles.deleteBtn, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]} onPress={handleDelete}>
                      <Text style={[styles.cancelBtnText, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>삭제</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={[styles.cancelBtn, isSystem7 && { backgroundColor: '#FFF', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]} onPress={() => setModalVisible(false)}>
                    <Text style={[styles.cancelBtnText, isSystem7 && { color: '#000', fontFamily: 'DotGothic16_400Regular' }]}>취소</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.saveBtn, isSystem7 && { backgroundColor: '#000', borderColor: '#000', borderWidth: 2, borderRadius: 0 }]} onPress={handleSave}>
                    <Text style={[styles.btnText, isSystem7 && { color: '#FFF', fontFamily: 'DotGothic16_400Regular' }]}>저장</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? 30 : 50, // 화면 최상단(상태바)과 여유 공간 확보!
    backgroundColor: '#121212',
  },
  headerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    marginTop: 10,
    gap: 10,
  },
  ddayWidgetHeader: {
    flex: 1,
    paddingVertical: 14,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  ddayText: {
    color: '#E0E0E0',
    fontSize: 14,
    fontWeight: 'bold',
  },
  anniversaryButton: {
    backgroundColor: '#333',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 0, // 둥근 영역 없앰
    borderWidth: 1,
    borderColor: '#444',
  },
  anniversaryText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  filterToggleContainer: {
    flexDirection: 'row',
    backgroundColor: '#333',
    borderRadius: 0, // 둥근 영역 없앰
    padding: 3,
  },
  filterBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 0, // 둥근 영역 없앰
  },
  filterBtnActive: {
    backgroundColor: '#555',
  },
  filterBtnText: {
    color: '#888',
    fontSize: 12,
    fontWeight: '600',
  },
  filterBtnTextActive: {
    color: '#FFF',
  },
  calendarCard: {
    overflow: 'hidden',
    borderWidth: 0,
    marginBottom: 0,
  },
  customDayCell: {
    width: '100%',
    height: CUSTOM_CELL_HEIGHT, // 하드코딩된 80 여백을 빼고 화면의 70% 비율을 갖도록 동적 설정!
    alignItems: 'center',
    paddingTop: 4,
  },
  customDaySelected: {
    backgroundColor: '#2A2A2A',
  },
  customDayText: {
    color: '#E0E0E0',
    fontSize: 12,
    marginBottom: 2,
    textAlign: 'center',
  },
  customDayEvents: {
    width: '100%',
  },
  miniEventBadge: {
    marginBottom: 1,
    height: 14,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  miniEventText: {
    color: '#FFF',
    fontSize: 8,
    fontWeight: 'bold',
    textAlign: 'left',
  },
  agendaContainer: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  agendaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  agendaTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#E0E0E0',
  },
  addButton: {
    backgroundColor: '#333333',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#555',
  },
  addButtonText: {
    color: '#E0E0E0',
    fontWeight: '600',
  },
  emptyText: {
    color: '#666',
    textAlign: 'center',
    marginTop: 30,
    fontSize: 14,
  },
  eventCard: {
    backgroundColor: '#1E1E1E',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#333',
  },
  eventTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    marginBottom: 4,
    fontWeight: '500',
  },
  eventBadge: {
    color: '#888',
    fontSize: 12,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(0,0,0,0.85)',
  },
  modalContent: {
    backgroundColor: '#1A1A1A',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: '#333',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFF',
    marginBottom: 24,
    textAlign: 'center',
  },
  inputGroup: {
    marginBottom: 20,
  },
  label: {
    color: '#AAA',
    marginBottom: 8,
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#2A2A2A',
    color: '#FFF',
    borderRadius: 8,
    padding: 14,
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#3A3A3A',
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'flex-start',
  },
  colorCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'transparent',
    marginBottom: 4,
  },
  selectedColor: {
    borderColor: '#FFF',
  },
  recurrenceRow: {
    flexDirection: 'row',
    gap: 8,
  },
  recurrenceBtn: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: '#2A2A2A',
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#3A3A3A',
  },
  recurrenceBtnActive: {
    backgroundColor: '#4A4A4A',
    borderColor: '#FFF',
  },
  recurrenceText: {
    color: '#888',
    fontSize: 14,
    fontWeight: '600',
  },
  recurrenceTextActive: {
    color: '#FFF',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 30,
    marginTop: 10,
  },
  switchLabel: {
    color: '#E0E0E0',
    fontSize: 16,
    fontWeight: '500',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  deleteBtn: {
    backgroundColor: '#3A1A1A',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#5A2A2A',
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: '#4A4A4A',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#666',
  },
  saveBtn: {
    flex: 2,
    backgroundColor: '#E0E0E0',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: '#E0E0E0',
    fontWeight: 'bold',
    fontSize: 16,
  },
  btnText: {
    color: '#111',
    fontWeight: 'bold',
    fontSize: 16,
  }
});
