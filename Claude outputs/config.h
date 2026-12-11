// =====================================================================
//  CARO v9 실전 펌웨어 설정 — 기존 관제(admin-control.html, Firebase caro-mobility-prod)에 직접 연결
//  단말기마다 이 파일만 바꾼다
// =====================================================================
#pragma once

// ---- 단말 식별 (Firestore devices/<DEV_ID>) — 기존 규칙: "CARO-001" 처럼 숫자가 차량번호/차량ID 와 매칭됨 ----
#define DEV_ID        "CARO-010"
#define CAR_ID        "10"                // Firestore cars 문서 id (예 "3"). 비우면 DEV_ID 의 숫자로 자동 매칭(관제 matchCar)
#define CAR_NAME      ""                  // 또는 차량 이름으로 매칭

// ---- Firebase (firebase-config.js 와 동일) ----
#define FB_API_KEY    "AIzaSyBSFjVMeA0-7Y5OvITqIRtLpho-wH_YqTk"
#define FB_PROJECT    "caro-mobility-prod"
// 단말 로그인 계정 (Firebase Authentication 에 이메일/비밀번호로 만들어 둔 기기 계정). 기존 v20 단말과 같은 방식.
#define DEV_EMAIL     "device-caro001@caro.local"
#define DEV_PASSWORD  "CaroDevice2026!1"

// ---- 통신망 (SKT Cat.M1 유심 기본값) ----
#define APN           ""   // 비우면 유심 기본 APN 사용(보다폰 IoT 로밍 유심). SKT: "lte-internet.sktelecom.com" /   // KT: "lte-internet.kt.com" / LGU+: "internet.lguplus.co.kr"

// ---- 보고 주기 (초) ----
#define TEL_PERIOD_MOVING   10     // 주행 중 : devices 문서 갱신 + telemetry 기록
#define TEL_PERIOD_LOWBAT   600    // 배터리 11.6V 미만(시동 꺼짐)에서는 보고 주기를 10분으로 늘려 방전을 늦춤
#define TEL_PERIOD_PARKED   60     // 주차 중 : devices 문서 갱신(lastSeen) — 관제는 60초 무소식이면 오프라인 표시
#define TEL_LOG_PARKED_EVERY 10    // 주차 중엔 N번에 1번만 telemetry 문서 기록 (문서 수 절약)
#define CMD_MAX_AGE_SEC     60     // 이보다 오래된 명령(서버 기록 시각 기준)은 실행하지 않고 status=failed, error='expired: …' 로 기록. ★실제 만료 = 이 값 + 지금의 명령 확인 주기(3/60초, 절전 80초) — 확인 주기 때문에 늦게 본 정상 명령을 버리지 않게
#define CMD_POLL_SEC        3      // 명령(commands) 폴링 주기 — 관제 '문 열기' 눌러서 실행까지 3~6초
#define CMD_POLL_IDLE_SEC   60     // 시동 꺼진 채 오래 조용하면 이 주기로 늘림 (통신량·대기전류 절감, 명령 반응은 최대 60~63초. 예약이 없는 주차 상태에서만 적용되며, 명령이 한 번 오면 CMD_IDLE_AFTER_SEC 동안 다시 3초 주기로 돌아온다)
#define CMD_IDLE_AFTER_SEC  600    // 마지막 명령 후 이 시간이 지나면 '한가함' 으로 봄
#define MODEM_EDRX        0      // 1 = 모뎀 eDRX(수신 대기 절전) 사용 시도. 망이 지원하지 않으면 무시됨
// ---- ★v9.7 주차 절전 (차량 배터리 방전 방지) ----
//   시동 꺼진 채 움직임·명령이 없으면 GPS 를 백업모드로 재우고 ESP32 는 PARK_NAP_SEC 씩 얕은 잠(타이머로 깸)을 반복한다.
//   깰 때마다 전압·가속도를 읽어 ACC 켜짐·움직임이면 즉시 깨어나고, PARK_CMD_SEC 마다 명령을 확인, PARK_REPORT_SEC 마다 lastSeen 을 보고한다.
//   ★관제(admin-control.html)는 park=true 인 단말의 오프라인 판정을 PARK_REPORT_SEC×2+30초 로 늘려 둔다 (같이 바꿀 것).
//   추정 대기전류: 절전 없음 약 100mA(2.4Ah/일) → 절전 약 30~40mA(0.8~1Ah/일). 60Ah 배터리 2주 주차 시 33Ah → 12Ah.
#define PARK_ENABLE       0     // ★시험 중 : 주차 절전 끔 (절전에 들어간 직후 통신이 끊기는 원인을 찾을 때까지). 원인 해결 후 1 로
#define PARK_AFTER_SEC    300    // ACC OFF·무진동·명령 없음이 이 시간 이어지면 주차 절전
#define PARK_NAP_SEC      20     // 한 번에 자는 시간(초). 문 열기 명령 반응은 최대 PARK_CMD_SEC+PARK_NAP_SEC
#define PARK_CMD_SEC      60     // 주차 절전 중 명령 확인 주기
#define PARK_REPORT_SEC   300    // 주차 절전 중 상태 보고 주기
#define OVERTEMP_C        75.0f  // 기판(기압센서) 온도가 이보다 높으면 overtemp 사건 (릴레이 SRD 는 70℃, 케이스 PETG 는 그 근처가 한계)
#define SSL_KEEP_SEC     80     // TLS 소켓 재사용 시간(초). 모뎀 SSL 비활성 타임아웃 90초보다 짧게 — 요청마다 손잡기를 다시 하지 않아 통신량이 1/5 이하로 줄어든다
#define WDT_SEC             60     // 감시 타이머(워치독) 60초. 통신이 오래 걸리는 구간에서도 at()·수신 루프가 주기적으로 워치독을 먹이므로(최장 무급유 구간 약 11초: 모뎀 응답 대기 8초 + 수신 3초) 60초로 충분

// ---- 판정 기준 ----
#define VBAT_LOW_V      11.6f
#define VBAT_CUT_V      11.2f   // 시동 꺼진 채 이 전압 아래가 계속되면 모뎀을 끄고 절전 (차가 안 걸리는 사태 방지)
#define VBAT_CUT_SEC    600     // 그 상태가 이 시간(초) 이어질 때
#define ACC_ON_V        6.0f
#define IN_ON_V         6.0f
#define SHOCK_G         1.8f       // 주차 중 충격 문턱 (g) — 문콕·접촉 사고
#define SHOCK_G_DRIVE   3.0f       // 주행 중 충격 문턱 — 과속방지턱·요철로 오보되지 않게 높게
#define OVERSPEED_KMH   110.0f     // overspeed 이벤트
#define MOVING_KMH      2.0f
#define ACC_OFF_MIN_SEC 60     // 시동(ACC) 꺼진 뒤 이 시간이 지나야 시동차단 명령을 받는다 (주행 중 오판 방지)
#define FLOOR_HEIGHT_M  3.0f       // 층 표가 없을 때 쓰는 층고(m). 주차장에서 층마다 서면 기기가 스스로 학습해 고친다
// ---- ★v9.9 정밀 측정 ----
#define FLOOR_STEP        1.0f     // 층 단위 : 1.0 = 정수층 / 0.5 = 반층까지 (엇갈린 반층 주차장이 많은 지역이면 0.5)
#define BOARD_SELF_HEAT_C 4.0f     // 기판 자기발열(℃) : 센서 온도 − 이 값 = 바깥 공기 온도로 보고 고도를 환산한다
#define TEL_PERIOD_GARAGE 3        // 주차장 안에서 움직이는 동안의 보고 주기(초) — 층·궤적을 촘촘히
#define RELAY_PULSE_MS  400
#define HAZARD_ON_SEC   30
#define HAZARD_MOMENTARY 1     // 1 = 비상등 스위치가 누름식(최신 차량 대부분: 누를 때마다 켜짐/꺼짐) → 0.4초 눌러 켜고 30초 뒤 다시 눌러 끔
                               // 0 = 고정식(누르면 걸리는 옛 방식) → 30초 동안 접점 유지. 설치 차종 스위치를 보고 정할 것
#define HORN_PULSE_MS   500    // 클락션(K5) 기본 접점 시간
#define HORN_MAX_MS     2000   // 관제에서 value 로 준 값의 상한

// ---- CAN (OBD-II) ----
#ifndef OBD_ENABLE
#define OBD_ENABLE      0      // 차량 CAN(OBD) 읽기 — ★실전 펌웨어에는 아직 구현하지 않음(하드웨어만 준비). MQTT 판에 시험 구현이 있음
#endif

// ---- 서버 인증서 검증 (상용화 전 필수) ----------------------------------------
// ★지금까지 SSL 프로필을 authmode 0(= 서버 인증서를 검사하지 않음)으로 열어 왔다.
//   통신은 되지만, 중간자가 관제 서버 행세를 하면 **문 열기·시동차단 명령을 위조**할 수 있다.
//   파일럿(사내 실증)에서는 0 으로 두어도 되지만, 고객 차량에 다는 순간부터는 1 이어야 한다.
//
//   1 로 켜는 절차 (단말 1대당 한 번, 공장/프로비저닝 때):
//     ① 루트 인증서를 내려받는다 —  https://pki.goog/repo/certs/gtsr1.pem
//        (Firestore·identitytoolkit 는 Google Trust Services 체인을 쓴다. 2036년까지 유효)
//     ② 그 PEM 전문을 아래 ROOT_CA_PEM 에 그대로 붙인다 (줄바꿈 포함, 한 줄씩 "..." \n).
//     ③ TLS_VERIFY 를 1 로 바꾸고 구운 뒤, 시리얼 로그에 [SSL] 인증서 저장 OK 와
//        서버 응답 200 이 뜨는지 확인한다. (인증서가 틀리면 아예 접속이 안 되므로 바로 드러난다)
//     ④ 인증서는 모뎀 비휘발성 영역에 남으므로 매 부팅마다 다시 쓰지 않는다.
//   단말은 이 설정을 관제에 tlsVerify 로 보고한다 — 관제 화면에서 대수별로 확인할 것.
#ifndef TLS_VERIFY
#define TLS_VERIFY      0      // 0 = 검증 안 함(파일럿 전용) / 1 = 검증 (상용 필수)
#endif
#define ROOT_CA_PEM     ""     // TLS_VERIFY 1 이면 반드시 채울 것 (비어 있으면 부팅 시 경고하고 0 으로 내려간다)
