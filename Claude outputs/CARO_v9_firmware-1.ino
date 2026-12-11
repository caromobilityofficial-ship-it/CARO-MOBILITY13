// =====================================================================
//  ★★ v9.9-precise1 (정밀 측정판) — v9.8-fin1 에서 바뀐 것 ★★
//    1. 층은 주차장 안에서만 센다. 실외 언덕·고가·지하차도·날씨는 층이 되지 않는다 (caro_measure.h)
//    2. 기압을 250ms 마다 읽고(예전 5초), 온도 보정 고도식 + 정지 중 기압 흐름 제거 → 주차장 안 고도 오차 ±0.3m 급
//    3. 층 번호를 관제 규약(0=B1, -1=B2)으로 통일. 층 보정 "B2" 같은 값도 그대로 받는다
//    4. 가속도·자이로를 100Hz 로 읽어 짧은 충격을 놓치지 않고, 센서가 세워져 있어도 회전(방위)을 잰다
//    5. GPS : 차량용 모델·고도각 10° 마스크, 위성 상태(실외/실내)와 위치 정확도를 따로 판단
//    5-1. 주행 중 언덕은 층이 아니라 '주행 고도(roadAlt)·경사(grade)' 로 따로 보고
//    6. 주차장 안에서는 3초마다 보고 + 1초 간격 궤적(ptrk) → 관제 '주차장 원기둥'
//    7. 주차장 상태를 플래시에 보관 → 재부팅해도 같은 층에서 이어 감
//  ---------------------------------------------------------------------
//  CARO v9 실전 펌웨어 (Firestore 직결판) — 기존 관제센터(admin-control.html) / 고객앱과 그대로 연동
//   보드: ESP32 Dev Module / 시리얼 모니터 115200
//   통신: CZ-ME310G1(Telit) SSL 소켓(AT#SSLD) 로 Firestore REST 직접 호출 — 별도 서버 없음 (기존 v20 단말과 같은 구조)
//   Firestore 구조 (기존 그대로):
//     devices/<ID>                     status lastSeen lat lng sats gsrc alt floor env groundSet heading yaw speed shock impact over moving fw ota
//                                      + 추가: vbat acc in1 in2 temp csq immob accOffSec doorOpen (관제 진단표·경보에 사용)
//     devices/<ID>/commands/<cmdId>    {type, status:pending→acked→done|failed, value, url, error}
//     devices/<ID>/telemetry/<auto>    {ts, lat,lng,speed,heading,alt,floor,shock,vbat}
//     devices/<ID>/events/<auto>       {ts, event:impact|overspeed|floor|acc_on|acc_off|lowbat|boot|door|door_sw|in2|hazard|immob|horn|reconnect, shock, moving, speed, floor, alt, heading, lat, lng}
// =====================================================================
#include <Arduino.h>
#include <Wire.h>
#include <esp_task_wdt.h>
#include <esp_system.h>
#include <esp_sleep.h>
#include "driver/gpio.h"   // gpio_hold_en (깊은 절전 중 핀 레벨 유지)
#include <Preferences.h>
#include "driver/twai.h"
#include "config.h"
#include <Update.h>
#include <esp_ota_ops.h>
#include <WiFi.h>
#include "caro_wifi.h"      // ★v9.9-30 위성이 안 잡히는 곳의 위치 측량 (주변 공유기를 스스로 배워서) — 이 폴더에 같이
#include "caro_ota.h"       // ★v9.9-23 원격 펌웨어 업데이트 (받기·풀기·검증) — 이 폴더에 같이
#include "caro_measure.h"   // ★v9.9 정밀 측정 코어 (기압 고도·층 / 주차장 판별 / 주차장 안 궤적) — 이 폴더에 같이 있어야 한다

#define FW_VER "v9.9-precise31"
const int PIN_LED = 2, PIN_LED2 = 12, PIN_SDA = 21, PIN_SCL = 22;
const int PIN_CAN_RX = 18, PIN_CAN_TX = 19;
// ★v9.7: 모뎀이 '모듈 단품'에서 **아두이노 쉴드**로 바뀌었다.
//   쉴드가 내주는 선은 D0=모뎀TX, D1=모뎀RX, D2=ON_OFF(PWRKEY), D3=DTR, D4=RI 다섯 개다.
//   ★D2 는 '리셋' 이 아니라 **켜고 끄는 키(ON_OFF)** 다 — 코드주 공식 아두이노 라이브러리(arduino-ME310G1-library)의
//     UNO_R4 예제가 `#define ON_OFF 2`, powerOn() = AT 무응답이면 HIGH 5초 → LOW, powerOff() = HIGH 3초 → LOW 로 쓴다.
//     v9.7-shield 판은 간이 회로도의 "MDM_RESET" 이름만 보고 250ms LOW 리셋으로 잡았었다 — 자동 부팅하지 않는
//     개체면 모뎀이 영영 안 켜지는 치명 결함이었다 (재검수에서 발견).
const int PIN_M_RX = 16, PIN_M_TX = 17, PIN_M_ONOFF = 4, PIN_M_DTR = 32, PIN_M_RI = 23;
int PIN_G_RX = 14, PIN_G_TX = 27;   // 기판 넷 G_RX(GPIO14) = ESP32 가 받는 선 ← GPS TX(J7 6번) / G_TX(GPIO27) = ESP32 가 보내는 선 → GPS RX(J7 5번).
                                     // ★v9.9 : 부팅 때 gpsWireCheck() 가 "듣기만" 해서 실제 데이터가 오는 쪽을 수신으로 잡는다(모듈 핀 순서가 달라도 동작)
const int PIN_OPEN = 25, PIN_LOCK = 26, PIN_EMER = 33, PIN_BUZZ = 15, PIN_IMMOB = 5, PIN_HORN = 13;   // K4 시동차단(ULN IN5, R14), K5 클락션(ULN IN6, R15). ★v9.7 재검수: 부팅 스트래핑 핀 GPIO15 에는 클락션 대신 부저를 물린다(리셋 순간 글리치가 나도 삑 소리로 끝), 클락션은 GPIO13
const int PIN_VBAT = 34, PIN_ACC = 35, PIN_IN1 = 39, PIN_IN2 = 36;
const float DIV = 115.0f / 15.0f;
HardwareSerial GPS(1);
HardwareSerial MODEM(2);
Preferences prefs;   // 시동차단 상태를 플래시에 보관 → 재부팅해도 유지

// ---------------- 상태 ----------------
struct { double lat = 0, lon = 0; float spd = 0, hdg = 0; int sat = 0; bool fix = false; uint32_t t_fix = 0; } gps;   // ★v9.9-6 : 좌표는 double (float 은 경도 127° 에서 0.7m 단위로 뭉개진다)
struct { float vbat = 0, vacc = 0, vin1 = 0, vin2 = 0; bool acc = false, in1 = false, in2 = false; } pw;
uint32_t acc_seen = 0;   // ACC 가 마지막으로 켜진 것을 본 시각(0 = 부팅 뒤 한 번도 못 봄 → 배선 누락 의심)
struct { float t = 0, h = 0, p = 0, p0 = 0, alt = 0; int floor = 2, lastFloor = 2;   /* ★v9.9 : 층×2 (1F=2) — 반층 변화도 사건으로 잡는다 */ bool ok = false, groundSet = false; uint8_t kind = 0;
         uint32_t t_p = 0; } env;   // t_p = 마지막으로 정상 기압을 받은 시각 (센서가 조용히 멈춘 것을 알아채기 위함)
// ★층 판정 : 건물마다 층 바닥 높이가 제각각이다.
//   서울에는 지상 출입구에서 두세 개 층 높이를 내려가야 비로소 '지하 1층' 인 건물이 흔하다
//   (경사지에 앉은 건물, 층고가 높은 상가 지하, 중2층이 낀 주차장). 그래서 '높이 나누기 층고' 로는 절대 못 맞춘다.
//   그 건물 설계도면의 층별 바닥 레벨을 표로 받아 두고, 잰 높이에 가장 가까운 층을 고른다. 표가 없으면 층고로 나눈다.
#define FLRMAP_N 14
// ★v9.9 : 층·고도 계산은 전부 정밀 측정 코어(meas)가 한다. 층은 '주차장 안' 에서만 센다 (언덕·고가·지하차도는 층이 아니다).
//   층 번호는 관제 규약 : 1=1F, 2=2F … / 0=B1, -1=B2 …  (예전 v9.8 은 -1 을 지하1층으로 보내 관제에 B2 로 떴다)
caro::Measure      meas;
caro::YawEstimator yawEst;              // 수직축 회전 — 센서가 세워져 있어도 맞게(중력 방향 기준)
float yawF = 0;                         // 수직축 회전속도(°/s, 0.2초 평활)
bool  carStill = true;                  // 완전 정지(가속도·회전·속도 모두 조용)
float imuG0 = 1.0f, g0Min = 9.0f, g0Max = 0, g0Sum = 0; int g0N = 0; uint32_t t_g0 = 0; bool g0_set = false;   // ★v9.9-5 : 가만히 있을 때의 가속도 크기(센서 개체 오차 보정). 값은 모두 이 크기로 나눠 '정지 = 1.00g' 로 맞춘다
// ★v9.9-10 : '진짜로 안 움직이는가' 를 가속도 3축·회전 3축의 흔들림 폭으로 본다 (GPS 가 서 있는데도 속도를 몇 km/h 로 내는 것을 걸러내는 근거)
float shAmin[3] = {9, 9, 9}, shAmax[3] = {-9, -9, -9}, shGmin[3] = {9999, 9999, 9999}, shGmax[3] = {-9999, -9999, -9999}; int shN = 0;
float shLp[3] = {0, 0, 0}; bool shLpOk = false; float imuWinDyn = 0;   // ★v9.9-13 : 0.5초 평균 대비 '순간 변화' (g) — 기울기·센서 오프셋과 무관한 충격 세기
uint32_t t_quiet_true = 0; bool shock_drive = true;   // 마지막으로 '전혀 안 흔들림' 이던 시각 / 지금 충격을 주행 기준으로 볼 것인가
uint32_t t_last_shake = 0; bool imuQuiet = false, shBig = true, shMid = true;   // imuQuiet = 3초 넘게 흔들림이 전혀 없음(책상 위·주차·정차)
float imuWinPeak = 0, imuWinDev = 0;    // 250ms 창 안에서 본 최대 |a| 와 최대 |a-1g|  (100Hz 로 읽어 짧은 충격도 놓치지 않는다)
uint32_t t_imu_us = 0;
uint32_t t_unpark = 0;                  // 주차 절전에서 깬 시각 (GPS 가 다시 잡을 시간을 준다)
bool  pk_saved = false; float pk_saved_alt = 0; uint32_t t_pk_chk = 0;   // 주차장 상태 플래시 보관(재부팅 대비)
#define FLOOR_HYST 0.60f                           // 층이 바뀌려면 이만큼 더 확실해야 한다 (경계에서 오르내리며 알림이 쏟아지지 않게)   // kind 1=BME280/BMP280 (v9.3), 2=BMP390/BMP388 (v9.4)
struct { float g = 1.0f, peak = 0; bool ok = false, read_ok = false; } imu;
struct { int csq = 99; bool net = false; String imei; } mdm;
struct { String idToken; uint32_t t_token = 0; bool ok = false; int fails = 0; } fb;
struct { bool hazard = false; uint32_t hazard_until = 0; String ota; bool immob = false; uint32_t t_acc_off = 0; bool nvs = false; } act;
uint32_t t_boot = 0, t_last_tel = 0, t_last_cmd = 0, t_last_motion = 0, t_last_cmd_seen = 0, t_impact = 0, t_peak = 0, t_floor_ev = 0, t_lowbat_ev = 0, t_over_ev = 0, t_door_ev = 0;
uint32_t t_in2_ev = 0;          // 입력2 이벤트 제한 (문과 같은 5초)
// ---- ★v9.7 주차 절전 ----
bool     park = false;          // 주차 절전 중
// [TYPES-BEGIN] 함수 인자로 쓰는 구조체는 파일 앞쪽에 둔다 (아두이노가 함수 선언을 자동으로 앞에 끼워 넣기 때문)
struct RtPt { int32_t la, lo; uint32_t t; uint8_t spd; uint8_t hdg; };   // 위도·경도 1e-6도, 시각 millis, 속도 km/h(최대 255), 방향 2° 단위
struct GnssWd { uint32_t noFixMs = 0, noFixMoveMs = 0, nextMove = 90000UL, nextAbs = 600000UL; uint8_t nMove = 0, nAbs = 0; uint32_t resets = 0; };
// [TYPES-END]
const char* g_rst = "poweron";  // 이번 부팅 원인 (관제 기기 문서에도 싣는다 — 부팅 사건을 못 보냈을 때도 알 수 있게)
uint32_t bootSeq = 0;           // 부팅 횟수(플래시에 저장) — 사건 ID·주차장 세션 번호가 재부팅 뒤에 겹치지 않게 앞에 붙인다
volatile uint8_t diagCode = 1;  // 연결 단계 (파란 LED 깜빡임 횟수) : 1 모뎀 무응답 / 2 유심 / 3 망 찾는 중 / 4 서버 로그인
// [MST-BEGIN] ★v9.9-11 : 움직임 상태를 7가지로 나눈다 (관제 '상태' 칸에 그대로 나온다)
//   drive 주행      : 시속 12km 넘게 달림 (8km 밑으로 내려와야 서행으로 바뀜 — 경계에서 깜빡이지 않게)
//   slow  서행      : 움직이긴 하는데 느림 (주차장 안·골목·정체)
//   stop  정차      : 시동은 켜져 있고 서 있음 (신호 대기·잠깐 세움)
//   park  주차      : 시동 꺼져 있고 차가 전혀 안 흔들림
//   shake 흔들림    : 시동 꺼지고 서 있는데 차가 흔들림 (문 여닫음·짐 싣기·누가 건드림·강풍)
//   tow   시동 꺼진 채 이동 : 시동선이 꺼져 있는데 10초 넘게 달림 (견인·무단 이동 의심). 시동선을 한 번도 못 본 기판에서는 쓰지 않는다
//   move  이동      : 위치 신호는 없는데 시동이 켜져 있고 흔들림 (지하·터널에서 속도를 모를 때)
const char* mstate = "park"; uint32_t t_mstate = 0; const char* mcand = "park"; uint8_t mcand_n = 0; uint32_t t_mforce = 0;
const char* motionPick(bool fix, float spd, bool mov, bool accKnown, bool accOn, bool quiet, const char* cur) {
  bool wasFast = (cur[0] == 'd' || cur[0] == 't');
  bool fast = fix && spd >= (wasFast ? 8.0f : 12.0f);
  if (fast) return (accKnown && !accOn) ? "tow" : "drive";
  if (fix && mov) return "slow";
  if (!fix && accOn && !quiet) return "move";
  if (accOn) return "stop";
  return quiet ? "park" : "shake";
}
int motionClass(const char* m) { return (m[0] == 'd' || m[0] == 't' || (m[0] == 's' && m[1] == 'l') || m[0] == 'm') ? 2 : ((m[0] == 's' && m[1] == 't') ? 1 : 0); }   // 2 움직임 / 1 정차 / 0 주차·흔들림
// 250ms 마다 부른다. 같은 판정이 1초(4번) 이어져야 바꾼다. tow 는 10초(40번).
bool motionStep(const char* pick, uint32_t now) {
  if (!strcmp(pick, mstate)) { mcand = mstate; mcand_n = 0; return false; }
  if (strcmp(pick, mcand)) { mcand = pick; mcand_n = 1; return false; }
  if (mcand_n < 250) mcand_n++;
  if (mcand_n < (pick[0] == 't' ? 40 : 4)) return false;
  mstate = pick; t_mstate = now; mcand_n = 0; return true;
}
// [MST-END]
uint32_t t_park = 0;            // 절전 들어간 시각
int      park_napped = 0;       // 방금 잠에서 깼다(다음 250ms 표본 하나가 잔 시간만큼을 대표한다)
uint32_t park_slept_ms = 0;     // 실제로 잔 시간 (millis 차이로 잰다 — 절전이 거부되거나 짧게 깨면 그만큼만 센다)
int      park_awake_n = 0;      // 깬 뒤 받은 250ms 표본 수 — 3개(ACC 디바운스 3회)를 받기 전에는 다시 자지 않는다
uint32_t t_temp_ev = 0; bool overtemp = false;   // 기판 과열 사건 제한
uint32_t cmdMaxAgeSec = CMD_MAX_AGE_SEC;        // ★명령 만료 = 기본 60초 + 지금의 확인 주기 (주기가 60초면 만료 60초로는 정상 명령도 버려진다 — 재검수)
int      beep_req  = 0;          // 소리 내 달라는 요청 — 모뎀 UART 를 막지 않으려고 loop() 에서만 실제로 울린다
bool haz_unknown = false, wdt_ok = false;
// ★모뎀 응답을 기다리는 동안(serviceCritical) 은 오래 걸리는 일을 하면 안 된다 → 아래 두 가지는 표시만 해 두고 loop() 에서 처리한다
bool gps_recfg = false;                 // GPS 문장 설정 다시 적용 필요
int8_t haz_nvs = -1;                    // 비상등 상태를 플래시에 기록 필요 (-1 없음, 0 꺼짐, 1 켜짐)
void hazPersist(bool v);                // 비상등 상태 플래시 기록(통신 중이면 미룸)
void driftHold();                       // 날씨로 기압이 흘러가는 것 보정 (아래에서 정의)
bool envFresh();                        // 기압 값이 '굳지 않고 살아 있는가' (아래에서 정의)
void gpsConfig();                       // 아래에서 정의
void gpsReset(int lv);
extern int gps_rst_req; extern uint32_t t_gps_recfg_at, t_nmea;
String otaStat; bool ota_rep_ok = false, ota_trial = false; uint32_t t_ota_next = 90000UL; void otaTick(); void otaBoot(bool nvs_ok);
bool gDiff = false;   // 위성 보정 신호(SBAS)를 써서 계산한 위치인가
int gGnssCfg = 0; bool gnss_cfg_skip = false, gnss_cfg_need = false, gnss_cfg_tried = false; void gpsGnssApply();   // 위성군 설정 : 0 응답 전 / 1 적용됨 / -1 모듈이 거부(기본 설정 그대로)
#ifndef GPS_FUSION
#define GPS_FUSION 0                    // config.h 에 없으면 끔
#endif
// ★v9.9-26 : 추측항법(관성센서 융합)은 켜 두되, '하늘이 보이는데도 위성 위치를 못 잡는' 상태가 2분 이어지면 스스로 끈다(다음 부팅까지).
//   11/13~14 장거리에서 기기가 헐겁게 놓인 채 켜 두었을 때 터널을 지난 뒤 몇 시간씩 위치를 못 잡았던 그 증상을 막는 안전장치다.
//   하늘이 보이는지는 위성 신호 세기(GSV 문장)로 안다 : 신호 30 이상인 위성이 6개 넘게 보이면 하늘이 열려 있는 것.
void tunnelEstTick(); void wifiTick(); void wifiInit(bool nvs_ok);
WifiMap wmap;
bool gps_wifi = false; double wf_lat = 0, wf_lon = 0; float wf_acc = 0; int wf_used = 0, wf_seenN = 0;   // 지금 위치가 와이파이 측량값 / 그 위치·어림 오차·쓴 공유기 수 / 방금 들린 공유기 수
bool te_on = false, gps_est = false; uint32_t gf_real_t = 0;   // 터널 안 추정 이동 중 / 지금 위치가 추정값 / 실제 위치(위성·모듈 추측항법)를 마지막으로 받은 시각
bool gpsFusionOn = (GPS_FUSION != 0), gpsFusionAutoOff = false; int skyLast = 0; uint32_t t_skyLast = 0;
uint32_t t_cut = 0; int lowbat_cnt = 0, cut_cnt = 0, parkedCount = 0; bool over = false, moving = false;
uint32_t t_last_wobble = 0, t_gps_moved = 0, t_fast = 0, t_nmea = 0; bool lowbat_sent = false, fast_new = false, net_busy = false;
void hazPersist(bool v) { if (net_busy) { haz_nvs = v ? 1 : 0; return; } prefs.putBool("haz", v); haz_nvs = -1; }
// ---- ★v9.7 주차 절전 판단 (순수 함수 — 단위시험 대상) ----
//   들어가는 조건 : 시동 꺼짐 · PARK_AFTER_SEC 동안 움직임 없음 · CMD_IDLE_AFTER_SEC 동안 명령 없음 · 비상등/접점 펄스/보관 사건 없음 · 서버 로그인 상태
//   (로그인이 안 된 상태에서는 재접속 감시가 돌아야 하므로 자지 않는다)
bool parkShouldEnter(bool acc, uint32_t motionAgeMs, uint32_t cmdAgeMs, bool hazard, bool pulsing, int queued, bool fbOk) {
  return !acc && motionAgeMs >= (uint32_t)PARK_AFTER_SEC * 1000UL && cmdAgeMs >= (uint32_t)CMD_IDLE_AFTER_SEC * 1000UL
         && !hazard && !pulsing && queued == 0 && fbOk;
}
//   깨는 조건 : 시동 켜짐 · 방금 움직임(2초 안) · 명령이 하나라도 옴(그 뒤 CMD_IDLE_AFTER_SEC 동안은 안 잔다) · 서버 연결 끊김(재접속 감시에 맡김)
bool parkShouldExit(bool acc, uint32_t motionAgeMs, uint32_t cmdAgeMs, bool fbOk) {
  return acc || motionAgeMs < 2000UL || cmdAgeMs < (uint32_t)CMD_IDLE_AFTER_SEC * 1000UL || !fbOk;
}
//   저전압 세기 : 잠자는 동안은 표본이 안 들어오므로, 깬 직후 표본 하나가 PARK_NAP_SEC 만큼의 시간을 대표한다
int parkSampleWeight(bool napped) { return napped ? PARK_NAP_SEC * 4 : 1; }                 // (상수판 — 단위시험용)
int parkSampleWeightMs(uint32_t slept_ms) { int w = (int)(slept_ms / 250UL); return w < 1 ? 1 : w; }   // 실제 잔 시간 기준
void flushDeferred() {   // loop() 에서만 부른다 — 통신을 기다리는 중이 아닐 때 미뤄 둔 일을 처리
  if (net_busy) return;
  if (haz_nvs >= 0) { prefs.putBool("haz", haz_nvs != 0); haz_nvs = -1; }
  if (gps_recfg) { gps_recfg = false; gpsConfig(); Serial.println("[GPS] 문장이 안 들어와 설정 재적용"); }
  if (gps_rst_req) { int lv = gps_rst_req; gps_rst_req = 0; gpsReset(lv); }
  if (gnss_cfg_need) { gnss_cfg_need = false; gpsGnssApply(); }
  if (t_gps_recfg_at && (int32_t)(millis() - t_gps_recfg_at) >= 0) { t_gps_recfg_at = 0; gpsConfig(); t_nmea = millis(); }
}
void queueEvent(const char* ev, float shock = 0.0f, int parked = -1);   // 아래에서 정의 (비상등 자동해제가 먼저 쓰기 때문에 미리 선언). parked : -1=해당없음, 0=주행중, 1=주차중
void hazardOffStart();
void pulseEnd();
void sampleFast();
void serviceCritical();
void parkService();             // ★v9.7 주차 절전 (loop 끝에서 정의)
int accCnt = 0, in1Cnt = 0, in2Cnt = 0;   // 12V 입력 흔들림 방지(연속 3회 같은 값이어야 인정)
bool in1_sent = false, in2_sent = false;  // 마지막으로 관제에 알린 입력 상태 (5초 제한에 변화가 묻히지 않게)

void led(int on) { digitalWrite(PIN_LED, on); }
void relay(int p, bool on) { digitalWrite(p, on ? HIGH : LOW); }
// ★플래시 쓰기가 실패해도 예전에는 아무도 몰랐다. 그러면 '해제' 를 눌러 접점은 풀렸는데 플래시에는
//   '차단' 이 남아, 다음 재부팅(과속방지턱 순간정전·힙부족 재시작 등)에 시동차단이 되살아난다.
//   관제에는 '해제 완료' 로 떠 있으니 아무도 원인을 못 찾는다. → 쓴 다음 반드시 되읽어 확인한다.
bool immob_nvs_fail = false;
void setImmob(bool on) {
  act.immob = on; relay(PIN_IMMOB, on);
  if (!act.nvs) { immob_nvs_fail = true; return; }
  prefs.putBool("immob", on);
  immob_nvs_fail = (prefs.getBool("immob", !on) != on);
  if (immob_nvs_fail) {                       // 한 번 더 시도하고, 그래도 안 되면 관제에 알린다
    prefs.putBool("immob", on);
    immob_nvs_fail = (prefs.getBool("immob", !on) != on);
    if (immob_nvs_fail) Serial.println("[NVS] ★시동차단 상태 저장 실패 — 재부팅하면 옛 상태로 돌아간다");
  }
}
// ★통신 중에 쓰는 비차단 펄스 : 붙여만 놓고 pulseEnd() 가 나중에 뗀다 (delay 로 모뎀 UART 를 막지 않기 위함)
int   pulsePin = -1; uint32_t pulseUntil = 0;
void pulseStart(int p, int ms) { if (pulsePin >= 0) relay(pulsePin, false); pulsePin = p; pulseUntil = millis() + ms; relay(p, true); }
void pulseEnd() { if (pulsePin >= 0 && (int32_t)(millis() - pulseUntil) >= 0) { relay(pulsePin, false); pulsePin = -1; } }
// ★붙여 놓은 접점을 '정해진 시간을 채운 뒤' 확실히 뗀다. 절전·재시작·다른 접점 동작 직전에 반드시 부른다.
//   (그냥 잠들거나 재시작하면 비상등 스위치를 누른 채로 남아 계속 눌려 있는 것과 같아진다)
void pulseFinish() { while (pulsePin >= 0) { if ((int32_t)(millis() - pulseUntil) >= 0) { relay(pulsePin, false); pulsePin = -1; break; } delay(5); esp_task_wdt_reset(); } }
void pulse(int p, int ms) { pulseFinish(); relay(p, true); delay(ms); relay(p, false); }
void beep(int n, int ms = 120) { pulseFinish(); for (int i = 0; i < n; i++) { digitalWrite(PIN_BUZZ, HIGH); delay(ms); digitalWrite(PIN_BUZZ, LOW); delay(ms); } }

// ---------------- 전압 ----------------
float readV(int pin) { analogReadMilliVolts(pin); delayMicroseconds(20);   // 첫 변환은 버림 (ESP32 ADC1 채널 전환 직후 값이 낮게 나오는 현상)
  uint32_t s = 0; for (int i = 0; i < 16; i++) s += analogReadMilliVolts(pin); return s / 16.0f / 1000.0f * DIV; }
bool level(float v, bool cur, float th, int& cnt) {            // 히스테리시스 ±1V + 3회 연속 확인 → 문 스위치·ACC 떨림으로 이벤트가 쏟아지지 않게
  bool nv = v > (cur ? th - 1.0f : th + 1.0f);
  if (nv == cur) { cnt = 0; return cur; }
  return (++cnt >= 3) ? (cnt = 0, nv) : cur;
}
// ★입력 극성 (v9.6 기판부터)
//   현대·기아를 비롯한 국산차 상당수의 도어핀 스위치는 '문이 열리면 선을 차체(GND)에 떨어뜨리는' 접지식이다.
//   12V 인가식만 읽으면 그 차들에는 아예 쓸 수 없었다. v9.6 기판은 JP4·JP5 를 납으로 이으면
//   +12V 10k 풀업이 붙어 접지식 스위치를 읽을 수 있고, 그때는 전압이 '높음=열림 아님' 으로 뒤집힌다.
//   in_pull 0 = 12V 인가식(점퍼 열림, 기본) / 1 = 접지식(점퍼 이음). 관제 명령 setinmode 로 지정하고 NVS 에 저장한다.
uint8_t in_pull[2] = {0, 0};
// ★[v9.8 최종검수] 전압 보정 계수 — 분압 저항(100k/15k) 편차·ADC 개체차로 단말마다 ±8% 까지 어긋날 수 있다.
//   관제 명령 setvcal <멀티미터로 잰 B+ 전압> 한 번이면 k = 실측/현재읽기 를 NVS 에 저장해 이후 모든 전압에 곱한다 (0.85~1.15 만 허용).
float vcal = 1.0f;
void readPower() { pw.vbat = readV(PIN_VBAT) * vcal; pw.vacc = readV(PIN_ACC) * vcal; pw.vin1 = readV(PIN_IN1) * vcal; pw.vin2 = readV(PIN_IN2) * vcal;
  pw.acc = level(pw.vacc, pw.acc, ACC_ON_V, accCnt);
  if (pw.acc) acc_seen = millis();
  bool r1 = level(pw.vin1, in_pull[0] ? !pw.in1 : pw.in1, IN_ON_V, in1Cnt);
  bool r2 = level(pw.vin2, in_pull[1] ? !pw.in2 : pw.in2, IN_ON_V, in2Cnt);
  pw.in1 = in_pull[0] ? !r1 : r1;      // 접지식은 '전압 없음 = 스위치 눌림(문 열림)'
  pw.in2 = in_pull[1] ? !r2 : r2; }

// ---------------- I2C : MPU6050 / 기압센서 (BME280 = v9.3 기판, BMP390 = v9.4 기판, 자동 구별) ----------------
bool i2cOk(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }
void wr8(uint8_t a, uint8_t r, uint8_t v) { Wire.beginTransmission(a); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
bool rdN(uint8_t a, uint8_t r, uint8_t* b, int n) { Wire.beginTransmission(a); Wire.write(r); if (Wire.endTransmission(false)) return false; if (Wire.requestFrom((int)a, n) != n) return false; for (int i = 0; i < n; i++) b[i] = Wire.read(); return true; }
void i2cRecover() {   // 슬레이브가 SDA 를 붙잡고 있을 때 클럭 9개를 넣어 풀어 준다
  Wire.end();
  pinMode(PIN_SCL, OUTPUT); pinMode(PIN_SDA, INPUT_PULLUP);
  for (int i = 0; i < 9; i++) { digitalWrite(PIN_SCL, LOW); delayMicroseconds(5); digitalWrite(PIN_SCL, HIGH); delayMicroseconds(5); }
  Wire.begin(PIN_SDA, PIN_SCL, 100000);
}
void imuInit() {
  uint8_t who = 0;
  imu.ok = i2cOk(0x68) && rdN(0x68, 0x75, &who, 1) && (who == 0x68 || who == 0x70 || who == 0x72 || who == 0x98);   // WHO_AM_I 확인 (버스가 붙잡혀 있으면 아무 주소나 ACK 돼서 속는다)
  if (imu.ok) { wr8(0x68, 0x6B, 0x00); wr8(0x68, 0x1A, 0x03); wr8(0x68, 0x1B, 0x00); wr8(0x68, 0x1C, 0x09);   // ★v9.9 : 저역통과 44Hz(진동 잡음↓) + 자이로 ±250°/s   // ±4g + ACCEL_HPF=5Hz. ★[최종검수] 움직임 검출(MOT)은 고역필터 출력을 비교한다 — 필터가 reset(0) 이면 낮잠 중 문콕·견인을 못 잡는다. 데이터 레지스터(0x3B~)는 필터 영향 없음
    // ★주차 절전 중(ESP32 가 자는 20초)에도 센서가 스스로 움직임을 잡아 두게 한다 — 문콕·견인이 낮잠 사이에 묻히지 않도록.
    //   MOT_THR(0x1F) 1LSB = 32mg → 0.8g 초과 순간가속, MOT_DUR(0x20) 1ms, INT_ENABLE(0x38) bit6 = 움직임 인터럽트,
    //   INT_PIN_CFG(0x37) 0x20 = 인터럽트 상태 래치(INT_STATUS 를 읽을 때까지 유지). INT 핀은 기판에 안 이어져 있어 깬 뒤 레지스터로 읽는다.
    wr8(0x68, 0x1F, 25); wr8(0x68, 0x20, 1); wr8(0x68, 0x37, 0x20); wr8(0x68, 0x38, 0x40); }
  imu.read_ok = imu.ok;
}
// 잠자는 동안 센서가 잡아 둔 움직임 회수 : INT_STATUS(0x3A) bit6. 읽으면 지워진다.
bool imuMotionLatched() {
  uint8_t st = 0; if (!imu.ok || !rdN(0x68, 0x3A, &st, 1)) return false;
  if (st & 0x40) { t_last_motion = millis(); Serial.println("[IMU] 잠자는 동안 움직임 감지"); return true; }
  return false;
}
// ★센서가 전기 잡음으로 혼자 리셋되면 설정만 기본값으로 돌아가는 경우가 있다.
//   그러면 잠자기(0x6B=0x40)로 값이 0 이 되거나, 측정범위가 ±2g 로 돌아가 우리가 나누는 8192 와 안 맞아
//   실제 1g 가 0.5g 로 읽힌다 — 값이 '그럴듯해서' 크기만으로는 절대 못 잡는다.
//   그래서 설정 레지스터를 직접 되읽어 우리가 쓴 값 그대로인지 확인한다.
bool imuCfgOk() {
  uint8_t pm = 0xFF, ac = 0xFF;
  if (!rdN(0x68, 0x6B, &pm, 1) || !rdN(0x68, 0x1C, &ac, 1)) return false;
  return (pm & 0x40) == 0 && ac == 0x09;          // 잠자기 아님 + 측정범위 ±4g(8192 LSB/g) + HPF 5Hz
}
// ★v9.9 : 가속도·자이로를 약 100Hz 로 읽는다.
//   예전에는 250ms 에 한 번만 읽어서 수십 ms 짜리 충격(문콕·접촉)은 대부분 그 사이로 빠져나갔다.
//   여기서 창(250ms) 안의 최댓값을 잡아 두고, sampleFast 가 그 값을 쓴다. 통신을 기다리는 동안에도(serviceCritical) 계속 돈다.
void imuFast() {
  uint32_t now = micros(); uint32_t el = now - t_imu_us; if (el < 9000UL) return;
  float dt = el / 1e6f; t_imu_us = now; if (dt > 0.5f) dt = 0.01f;
  uint8_t b[14]; if (!imu.ok || !rdN(0x68, 0x3B, b, 14)) return;
  int16_t ax = (b[0] << 8) | b[1], ay = (b[2] << 8) | b[3], az = (b[4] << 8) | b[5];
  int16_t gx = (b[8] << 8) | b[9], gy = (b[10] << 8) | b[11], gz = (b[12] << 8) | b[13];
  float x = ax / 8192.0f, y = ay / 8192.0f, z = az / 8192.0f, m = sqrtf(x * x + y * y + z * z);
  if (!(m > 0.25f && m < 12.0f)) return;                       // 센서가 죽었거나 잠든 값은 버린다 (판정은 imuG 가 한다)
  g0Sum += m; g0N++; if (m < g0Min) g0Min = m; if (m > g0Max) g0Max = m;   // 정지 크기 학습용(보정 전 값)
  { float a3[3] = {x, y, z}, g3[3] = {gx / 131.0f, gy / 131.0f, gz / 131.0f};
    for (int i = 0; i < 3; i++) { if (a3[i] < shAmin[i]) shAmin[i] = a3[i]; if (a3[i] > shAmax[i]) shAmax[i] = a3[i]; if (g3[i] < shGmin[i]) shGmin[i] = g3[i]; if (g3[i] > shGmax[i]) shGmax[i] = g3[i]; } shN++;
    // 순간 변화 : 직전 0.5초 평균에서 얼마나 튀었나. 표본이 0.2초 넘게 비었으면(통신 대기) 기준을 새로 잡는다
    if (!shLpOk || el > 200000UL) { for (int i = 0; i < 3; i++) shLp[i] = a3[i]; shLpOk = true; }
    else { float dx = a3[0] - shLp[0], dy = a3[1] - shLp[1], dz = a3[2] - shLp[2], d = sqrtf(dx * dx + dy * dy + dz * dz);
      if (d > imuWinDyn) imuWinDyn = d;
      float k = dt / 0.5f; if (k > 1) k = 1; for (int i = 0; i < 3; i++) shLp[i] += (a3[i] - shLp[i]) * k; } }
  m /= imuG0;
  if (m > imuWinPeak) imuWinPeak = m;
  if (fabsf(m - 1.0f) > imuWinDev) imuWinDev = fabsf(m - 1.0f);
  float yw = yawEst.update(x, y, z, gx / 131.0f, gy / 131.0f, gz / 131.0f, carStill, dt);
  yawF += (yw - yawF) * fminf(1.0f, dt / 0.2f);
}
float imuG() { uint8_t b[6]; if (!imu.ok || !rdN(0x68, 0x3B, b, 6)) { imu.read_ok = false; return NAN; }   // 읽기 실패를 1.0g(=정지)로 돌려주면 시동차단 판정이 뚫린다
  int16_t ax = (b[0] << 8) | b[1], ay = (b[2] << 8) | b[3], az = (b[4] << 8) | b[5];
  float x = ax / 8192.0f, y = ay / 8192.0f, z = az / 8192.0f; float m = sqrtf(x * x + y * y + z * z);
  // ★센서가 전기 잡음으로 혼자 리셋되면 잠자기 모드로 돌아가 '응답은 정상, 값은 0' 이 된다.
  //   그러면 (1) 충격이 영영 감지되지 않고 (2) |0-1|=1 이라 늘 '움직이는 중' 으로 보여 시동차단이 영영 거부된다.
  //   차는 어떤 자세로 서 있어도 중력 1g 를 받는다 — 0.25g 미만이나 12g 초과는 센서가 죽은 것이다.
  if (!(m > 0.25f && m < 12.0f)) { imu.read_ok = false; return NAN; }
  imu.read_ok = true;
  return m / imuG0; }
// ★v9.9-5 : 값싼 MPU 모듈은 가만히 둬도 1.00g 가 아니라 0.7~1.2g 로 읽히는 것이 있다(축 오프셋).
//   그대로 두면 |a-1g| 가 늘 0.15 를 넘어 '계속 움직이는 중' 이 되어 주차 절전·시동차단 정지 확인이 영영 안 된다.
//   5초 동안 값이 거의 안 변하면(최대-최소 0.05g 미만) 그 평균을 '정지 크기' 로 삼는다. 주행 중에는 흔들려서 갱신되지 않는다.
void imuG0Learn() {
  if (millis() - t_g0 < 5000UL) return; t_g0 = millis();
  if (g0N >= 100 && g0Max - g0Min < 0.05f) { float avg = g0Sum / g0N;
    if (avg > 0.6f && avg < 1.4f) { if (!g0_set) { imuG0 = avg; g0_set = true; Serial.printf("[IMU] 정지 크기 %.3fg 로 보정\n", avg); } else imuG0 += 0.25f * (avg - imuG0); } }
  g0Sum = 0; g0N = 0; g0Min = 9.0f; g0Max = 0;
}
uint8_t bmpChip = 0;   // BMP3xx 칩 ID (0x60 = BMP390, 0x50 = BMP388)
uint8_t bmeA = 0; uint16_t dT1, dP1; int16_t dT2, dT3, dP2, dP3, dP4, dP5, dP6, dP7, dP8, dP9, dH2, dH4, dH5; uint8_t dH1, dH3; int8_t dH6; int32_t t_fine;
void bme280Init() {
  uint8_t c[26]; if (!rdN(bmeA, 0x88, c, 26)) { env.ok = false; return; }
  dT1 = c[0] | (c[1] << 8); dT2 = c[2] | (c[3] << 8); dT3 = c[4] | (c[5] << 8); dP1 = c[6] | (c[7] << 8); dP2 = c[8] | (c[9] << 8); dP3 = c[10] | (c[11] << 8);
  dP4 = c[12] | (c[13] << 8); dP5 = c[14] | (c[15] << 8); dP6 = c[16] | (c[17] << 8); dP7 = c[18] | (c[19] << 8); dP8 = c[20] | (c[21] << 8); dP9 = c[22] | (c[23] << 8); dH1 = c[25];
  uint8_t h[7]; if (!rdN(bmeA, 0xE1, h, 7)) { env.ok = false; return; }
  dH2 = h[0] | (h[1] << 8); dH3 = h[2]; dH4 = (h[3] << 4) | (h[4] & 0x0F); dH5 = (h[5] << 4) | (h[4] >> 4); dH6 = (int8_t)h[6];
  // ★v9.9 : 기압 16배 오버샘플링 + IIR 필터 4 + 대기 0.5ms  (예전: 1배·필터 없음·1초 대기 → 잡음 ±1m, 값이 1초에 한 번만 바뀜)
  wr8(bmeA, 0xF2, 0x01); wr8(bmeA, 0xF5, 0x08); wr8(bmeA, 0xF4, 0x57);
}
// BMP390 / BMP388 (Bosch 데이터시트 부동소수 보정식). 칩 ID 레지스터 0x00 = 0x60(BMP390) / 0x50(BMP388)
struct { float t1, t2, t3, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11; } b3;
void bmp390Init() {
  wr8(bmeA, 0x7E, 0xB6); delay(10);                                  // 소프트 리셋
  uint8_t c[21]; if (!rdN(bmeA, 0x31, c, 21)) { env.ok = false; return; }
  uint16_t T1 = c[0] | (c[1] << 8), T2 = c[2] | (c[3] << 8); int8_t T3 = (int8_t)c[4];
  int16_t P1 = (int16_t)(c[5] | (c[6] << 8)), P2 = (int16_t)(c[7] | (c[8] << 8)); int8_t P3 = (int8_t)c[9], P4 = (int8_t)c[10];
  uint16_t P5 = c[11] | (c[12] << 8), P6 = c[13] | (c[14] << 8); int8_t P7 = (int8_t)c[15], P8 = (int8_t)c[16];
  int16_t P9 = (int16_t)(c[17] | (c[18] << 8)); int8_t P10 = (int8_t)c[19], P11 = (int8_t)c[20];
  b3.t1 = T1 * 256.0f; b3.t2 = T2 / 1073741824.0f; b3.t3 = T3 / 281474976710656.0f;
  b3.p1 = (P1 - 16384) / 1048576.0f; b3.p2 = (P2 - 16384) / 536870912.0f; b3.p3 = P3 / 4294967296.0f; b3.p4 = P4 / 137438953472.0f;
  b3.p5 = P5 * 8.0f; b3.p6 = P6 / 64.0f; b3.p7 = P7 / 256.0f; b3.p8 = P8 / 32768.0f;
  b3.p9 = P9 / 281474976710656.0f; b3.p10 = P10 / 281474976710656.0f; b3.p11 = P11 / 36893488147419103232.0f;
  wr8(bmeA, 0x1C, 0x0D);   // ★v9.9-25 OSR: 기압 x32(이 센서의 최고 분해능), 온도 x2.  예전 x16
  wr8(bmeA, 0x1D, 0x04);   // ODR 12.5 Hz (x32 는 한 번 재는 데 70ms 걸린다 — 25Hz 로 두면 센서가 설정 오류를 낸다). 펌웨어는 250ms 마다 읽으므로 충분
  wr8(bmeA, 0x1F, 0x04);   // IIR 계수 3 (문 여닫힘 순간 압력 튐 완화)
  wr8(bmeA, 0x1B, 0x33);   // 기압·온도 켬, normal 모드
}
void bmp390Read() {
  uint8_t d[6]; if (!rdN(bmeA, 0x04, d, 6)) return;
  float up = (float)((uint32_t)d[0] | ((uint32_t)d[1] << 8) | ((uint32_t)d[2] << 16));
  float ut = (float)((uint32_t)d[3] | ((uint32_t)d[4] << 8) | ((uint32_t)d[5] << 16));
  float a = ut - b3.t1, t = a * b3.t2 + a * a * b3.t3; env.t = t;
  float o1 = b3.p5 + b3.p6 * t + b3.p7 * t * t + b3.p8 * t * t * t;
  float o2 = up * (b3.p1 + b3.p2 * t + b3.p3 * t * t + b3.p4 * t * t * t);
  float o3 = up * up * (b3.p9 + b3.p10 * t) + up * up * up * b3.p11;
  float pa = o1 + o2 + o3; if (pa > 30000.0f && pa < 125000.0f) { env.p = pa / 100.0f; env.t_p = millis(); }   // hPa (비정상 값은 버림)
  env.h = 0;   // BMP390 은 습도 없음
}
void bmeInit() {   // 0x76/0x77 에서 칩 ID 로 BMP390(0x00=0x60/0x50) / BME280(0xD0=0x60, BMP280=0x58) 구별
  env.ok = false; env.kind = 0; bmeA = 0;
  for (uint8_t a : {0x77, 0x76}) {
    if (!i2cOk(a)) continue;
    uint8_t id3 = 0, id2 = 0; rdN(a, 0x00, &id3, 1); rdN(a, 0xD0, &id2, 1);
    bool b3ok = (id3 == 0x60 || id3 == 0x50), b2ok = (id2 == 0x60 || id2 == 0x58);
    if (b3ok && !b2ok) { bmeA = a; env.kind = 2; }
    else if (b2ok && !b3ok) { bmeA = a; env.kind = 1; }
    else if (b3ok && b2ok) { bmeA = a; env.kind = (a == 0x77) ? 2 : 1; }   // 둘 다 맞으면 v9.4 기판 배선(SDO=3.3V → 0x77) 기준
    if (env.kind == 2) bmpChip = id3;
    if (env.kind) break;
  }
  env.ok = env.kind != 0; if (!env.ok) return;
  if (env.kind == 2) bmp390Init(); else bme280Init();
}
// ★v9.9 : 층 표·층 판정·기준 잡기는 caro_measure.h 로 옮겼다 (meas.parseMap / markFloor / setFloorHere / resetGround).
//   층 표 명령 형식은 그대로 : "1:0,-1:-4.2,-2:-7.0"  (1=1층, -1=지하1층. 0 은 없다)
String floorMapStr() { char b[260]; meas.mapStr(b, sizeof b); return String(b); }
void bmeRead() {
  if (!env.ok) return;
  uint32_t t_before = env.t_p;
  if (env.kind == 2) bmp390Read(); else {
  uint8_t d[8]; if (!rdN(bmeA, 0xF7, d, 8)) return;
  int32_t ap = ((uint32_t)d[0] << 12) | ((uint32_t)d[1] << 4) | (d[2] >> 4), at = ((uint32_t)d[3] << 12) | ((uint32_t)d[4] << 4) | (d[5] >> 4), ah = (d[6] << 8) | d[7];
  int32_t v1 = ((((at >> 3) - ((int32_t)dT1 << 1))) * (int32_t)dT2) >> 11, v2 = (((((at >> 4) - (int32_t)dT1) * ((at >> 4) - (int32_t)dT1)) >> 12) * (int32_t)dT3) >> 14;
  t_fine = v1 + v2; env.t = ((t_fine * 5 + 128) >> 8) / 100.0f;
  int64_t p1 = (int64_t)t_fine - 128000, p2 = p1 * p1 * (int64_t)dP6; p2 += (p1 * (int64_t)dP5) << 17; p2 += ((int64_t)dP4) << 35;
  p1 = ((p1 * p1 * (int64_t)dP3) >> 8) + ((p1 * (int64_t)dP2) << 12); p1 = (((((int64_t)1) << 47) + p1)) * ((int64_t)dP1) >> 33;
  if (p1 != 0) { int64_t p = 1048576 - ap; p = (((p << 31) - p2) * 3125) / p1; p1 = (((int64_t)dP9) * (p >> 13) * (p >> 13)) >> 25; p2 = (((int64_t)dP8) * p) >> 19; p = ((p + p1 + p2) >> 8) + (((int64_t)dP7) << 4); float pp = (uint32_t)p / 256.0f / 100.0f; if (pp > 300.0f && pp < 1200.0f) { env.p = pp; env.t_p = millis(); } }   // 말이 안 되는 값은 버린다
  int32_t h1 = t_fine - 76800;
  h1 = (((((ah << 14) - (((int32_t)dH4) << 20) - (((int32_t)dH5) * h1)) + 16384) >> 15) * (((((((h1 * ((int32_t)dH6)) >> 10) * (((h1 * ((int32_t)dH3)) >> 11) + 32768)) >> 10) + 2097152) * ((int32_t)dH2) + 8192) >> 14));
  h1 -= (((((h1 >> 15) * (h1 >> 15)) >> 7) * ((int32_t)dH1)) >> 4); h1 = h1 < 0 ? 0 : (h1 > 419430400 ? 419430400 : h1); env.h = (h1 >> 12) / 1024.0f;
  }
  // ★v9.9 : 새 값이 정상으로 읽혔을 때만 측정 코어에 넣는다 (고도·층 계산은 코어가 한다)
  if (env.t_p != t_before) meas.baro(millis(), env.p, env.t);
}
// ★센서가 전기 잡음으로 혼자 리셋되면 잠자기 모드로 돌아가 '주소는 응답, 값은 고정' 이 된다.
//   그러면 고도·층이 굳은 채로 계속 새 값인 척 올라가서, 길에 세워 둔 차가 몇 시간째 '지하 3층' 으로 보인다.
//   마지막으로 말이 되는 기압을 받은 지 60초가 넘으면 센서가 죽은 것으로 본다.
bool envFresh() { return env.ok && env.t_p != 0 && (millis() - env.t_p) < 60000UL; }
// ★v9.9 : 날씨 흡수(driftHold)·기준 기압(p0) 저장은 없앴다.
//   예전 방식은 부팅 때 잡은 기준 기압 하나로 계속 쟀기 때문에, 주행 중 지형·날씨 변화가 전부 층으로 바뀌었다.
//   지금은 주차장에 들어갈 때마다 입구 높이를 새로 잡고, 서 있는 동안의 기압 변화는 코어가 버린다.
void driftHold() {}

// [GPSF-BEGIN] ---------------- GPS 위치 걸러내기 (코나 시험기 v45 와 같은 기준) ----------------
//   ① 정차 중에는 엄격하게(위성 5개+, HDOP 2.5 이하 / 수평오차 12m 이하) → 주차 위치가 흔들리지 않는다
//      주행 중에는 조금 느슨하게(위성 4개+, HDOP 4 이하 / 수평오차 30m 이하) → 빌딩 숲에서도 지도가 끊기지 않는다
//   ② 직전 위치에서 초속 55m(시속 200km) 넘게 튄 점은 버린다 (30초 넘게 끊겼다 다시 잡힌 경우는 정상이라 검사 안 함)
//   ③ 정차 중 35m 안쪽의 흔들림은 위치를 붙잡고 평균한다 — 서 있는 동안 받은 값을 '정확도 가중'으로 평균한다.
//      수신기가 알려 주는 수평오차(hAcc)가 작은 값일수록 크게 반영(1/오차²) → 오차 3m 짜리 한 번이 오차 12m 짜리 16번과 같다.
//      (코나 v45 는 품질과 상관없이 늘 새 값 10% 였다)
//   추측항법만(위성 없음, fixType 1)인 위치는 거르지 않고 그대로 쓴다 — 지하주차장 안 궤적
#define GPS_MIN_SATS      5
#define GPS_MAX_HDOP      2.5f
#define GPS_MAX_HACC      12.0f
#define GPS_MAX_HACC_MOVE 30.0f
#define GPS_HOLD_M        35.0
#define GPS_HOLD_KMH      5.0f
#define GPS_MAX_MPS       55.0
#define GPS_DR_MAX_HACC   100.0f  // 추측항법만일 때 이 오차(m)를 넘으면 위치·속도를 버린다
#define GPS_DR_MAX_MS     600000UL // 위성이 끊긴 뒤 GPS 모듈의 추측항법 위치를 쓰는 최대 시간 (★v9.9-27 : 60초 → 10분. 모듈이 스스로 밝힌 오차가 100m 를 넘으면 그 전에라도 안 쓴다)
#define GPS_NOISE_KMH     10.0f   // 이 속도 미만은 가속도·자이로가 조용하면 잡음으로 본다
double gf_lat = 0, gf_lon = 0; uint32_t gf_t = 0; bool gf_has = false; uint32_t gps_rej = 0; int gf_n = 0; double gf_w = 0, gf_wb = 0;   // gf_w = 이번 정차 동안 쌓인 가중치 합, gf_wb = 그중 가장 좋았던 값의 가중치
double gpsDistM(double la1, double lo1, double la2, double lo2) {
  double dLa = (la2 - la1) * 111320.0, dLo = (lo2 - lo1) * 111320.0 * cos(la1 * 0.0174532925);
  return sqrt(dLa * dLa + dLo * dLo);
}
// hdop < 0 또는 hacc < 0 = 그 값이 없는 경로(검사 건너뜀). fused = 위성+관성 융합(fixType 4) → 위성 수는 따지지 않는다
// ★v9.9-14 : '정차 위치 고정(닻)'. 서 있는 차의 위치는 한 점이다 — GPS 가 흔들린다고 지도 위 차가 움직이면 안 된다.
//   닻 내리기 : 느린 속도(5km/h 미만)이고 차가 조용한 값이 3번 이어지면 그 자리에 닻을 내린다.
//   닻이 내려진 동안 : 보고하는 위치는 닻 자리. 새 값은 정확도 가중 평균으로만 조금씩 반영한다(35m 또는 오차의 3배를 벗어난 값은 버린다).
//                      차가 흔들리기만 하는 것(문 여닫음·사람 탐)으로는 닻이 풀리지 않는다 — 예전에는 여기서 풀려 생 값으로 튀었다.
//   닻 올리기(실제로 떠난 증거가 있을 때만) :
//     ① 시속 10km 이상이 3번 연속   ② 닻에서 35m(또는 오차의 3배) 넘게 떨어진 값이 5번 연속(끌려갔거나 꺼진 사이 옮겨짐)
//     ③ 속도가 나오고 + 차가 흔들리고 + 닻에서 8m(또는 오차의 2배) 넘게 벗어난 값이 3번 연속(서행 출발)
//   닻은 플래시에 저장해 두었다가, 재부팅 뒤 첫 위치가 그 근처면 그대로 이어 쓴다(부팅할 때마다 위치가 10~30m 씩 달라지던 것).
bool   ga_on = false; double ga_lat = 0, ga_lon = 0; int ga_calm = 0, ga_r1 = 0, ga_r2 = 0, ga_r3 = 0;
bool   ga_saved = false; double ga_slat = 0, ga_slon = 0; float ga_sw = 0; bool ga_dirty = false, ga_clear = false;   // 저장된 닻 / 저장할 것이 생김 / 떠나서 지울 것
bool   ga_pok = false; double ga_plat = 0, ga_plon = 0;   // 플래시에 마지막으로 적은 닻 (1.5m 넘게 달라졌을 때만 다시 적는다)
// ★v9.9-20 : '움직인 증거 없이는 위치가 바뀌지 않는다'
//   · 닻이 내려진 뒤에는 GPS 값이 아무리 멀리 찍혀도, 가속도·자이로가 흔들린 적이 없으면(최근 2분) 닻을 올리지 않는다. 차는 흔들리지 않고는 못 움직인다.
//     (견인·도난은 싣는 순간부터 흔들린다 → 그때는 아래 규칙으로 바로 풀린다)
//   · 닻을 내리기 전(부팅 직후·정차 직후)의 흔들리는 값은 보고하지도, 경로에 담지도 않는다. 값이 15m 안에 모여 8번 이어져야 그 자리로 인정한다.
//     (예전에는 처음 3개 값을 그대로 지도에 찍었다 → 켤 때마다 100m 넘게 떨어진 곳에 점이 찍히고 선이 그어졌다)
//   · 닻이 잘못 풀렸다가 2분 안에 같은 자리(35m 안)에 다시 서면 예전 닻을 그대로 잇는다.
uint32_t ga_tShake = 0; bool ga_shakeSeen = false;                   // 마지막으로 흔들린 시각
double ga_qlat = 0, ga_qlon = 0; int ga_qn = 0; uint32_t ga_qt0 = 0; double ga_hlat = 0, ga_hlon = 0;   // + 앞쪽 절반의 중심(값이 한 방향으로 흘러가는 중인지 본다)
double ga_flat = 0, ga_flon = 0; int ga_fn = 0;                      // 닻에서 멀리 떨어진 값들이 모이는 자리·개수 (닻이 틀렸을 때 바로잡기용)
                     // 자리 잡는 중 : 모이는 값들의 중심·개수
double ga_olat = 0, ga_olon = 0; float ga_ow = 0; uint32_t ga_ot = 0; bool ga_ohas = false;   // 방금 올린 닻 (잘못 풀렸을 때 되돌리기용)
// ★v9.9-21 : (1) 서 있는데 기기만 흔들릴 때(사람이 탐·바람·헐거운 고정) GPS 잡음으로 닻이 풀리던 것을 막는다 — 떠났다고 보려면 '멀어지는 중' 이어야 한다
//            (2) 보고하는 위치는 닻이 2.5m 넘게 달라졌을 때만 바꾼다 → 서 있는 동안 지도 위 점이 꼼지락거리지 않는다
//            (3) 품질 좋은 값(오차 5m 이하)이면 4번(8m 안)만 모여도 바로 자리를 잡는다 → 켠 뒤 빨리 제자리
double ga_rlat = 0, ga_rlon = 0; bool ga_rhas = false;               // 지도에 내보내는 닻 (2.5m 넘게 달라질 때만 갱신)
// ★v9.9-29 : 실내·지하·건물 틈처럼 '센 신호의 위성이 거의 없는' 곳에서는 GPS 가 벽에 반사된 신호로 계산해서 수십~100m 틀린 자리를 가리킨다
//   (그러면서도 오차는 ±6m 라고 알려 준다). 그런 값으로는 서 있는 차의 자리를 옮기지 않는다 — 마지막으로 믿을 만했던 자리에 그대로 둔다.
//   시속 10km 넘게 달리기 시작하면 평소처럼 풀리고 따라간다.
bool gpsWeakSky = false;
// ★v9.9-31 : 달리는 중의 위치 융합 — GPS 위치 + GPS 속도·방향 + 자이로 방향을 한데 묶는다(칼만 필터).
//   GPS 는 '위치' 보다 '속도·방향' 을 훨씬 정확하게 잰다(초속 0.05m 급). 그래서 직전 위치에서 속도·방향만큼 간 자리를 먼저 예측하고,
//   GPS 가 준 위치는 그 믿을 만한 정도(수평오차)만큼만 반영한다. 느릴 때(시속 8km 미만)는 GPS 방향이 흔들리므로 자이로가 잰 방향을 쓴다.
//   → 건물 반사로 한두 번 툭 튀는 값에 끌려가지 않고, 선이 매끄럽다. 예측과 25m(또는 오차의 4배) 넘게 어긋난 값이 3번 이어지면 실제로 그리 간 것으로 보고 따라간다.
//   (기압계는 높이·층을 재는 센서라 가로 위치에는 쓰이지 않는다 — 터널·주차장 판정으로 이 필터를 켜고 끄는 데 쓰인다)
bool kf_on = false; double kf_lat = 0, kf_lon = 0, kf_P = 0; uint32_t kf_t = 0; float kf_hPrev = -1; int kf_out = 0; float gf_hdgAid = -1;   // gf_hdgAid = 자이로로 이어 온 방향(도). 없으면 -1
double ga_elat = 0, ga_elon = 0; bool ga_ehas = false;               // 최근 GPS 값들의 평균(약 10초) — 닻과 얼마나 다른지 관제에 보여 준다
double ga_dprev = 0;                                                 // 직전 값이 닻에서 떨어진 거리 (멀어지는 중인지 본다)
uint32_t ga_relN = 0; uint8_t ga_relWhy = 0; uint32_t ga_fixN = 0;   // 진단 : 닻이 풀린 횟수 · 마지막 이유(1 속도 2 멀리 3 서행) · 닻을 바로잡은 횟수
#define GA_SETTLE_N   8
#define GA_SETTLE_M   15.0
#define GA_FAR_N      30
#define GA_FIX_YOUNG  20       // 내린 지 30초 안 된 닻 : 조용한데 다른 자리에 20번 모이면 그 자리로 바로잡는다
#define GA_FIX_OLD    180      // 오래된 닻 : 10분 내내 다른 자리에 모일 때만 바로잡는다 (건물 반사로 잠깐 몰리는 값에 끌려가지 않게)
#define GA_SHAKE_MS   120000UL
void gpsAnchorRestore(double la, double lo, float w) { ga_saved = true; ga_slat = la; ga_slon = lo; ga_sw = w; ga_pok = true; ga_plat = la; ga_plon = lo; }
// ★v9.9-17 : 이동 경로 버퍼 — 1초 간격 위치를 모아 두었다가 보고 때 묶어 보낸다 (관제가 끊김 없는 선으로 그린다)
//   · 굽은 길은 촘촘히(방향이 4° 넘게 바뀌면), 곧은 길은 성기게(50m 또는 5초마다) 담는다.
//   · 통신이 끊겨도 720점을 들고 있다가 붙으면 이어서 보낸다 → 경로에 구멍이 안 난다.
//   · 한 번에 최대 40점. 형식 "v2|첫 점이 몇 0.1초 전인지|위도e6|경도e6|d위도,d경도,d시간(0.1초),속도,방향|…" (앞 점과의 차이)
#define RT_N 720
RtPt rt_[RT_N]; int rtHead = 0, rtCount = 0, rtTaken = 0; bool rtHas = false; RtPt rtLast;
double rtDistM(const RtPt& a, const RtPt& b) { double dLa = (b.la - a.la) * 0.11132, dLo = (b.lo - a.lo) * 0.11132 * cos(a.la * 1e-6 * 0.0174532925); return sqrt(dLa * dLa + dLo * dLo); }
void rtPush(double la, double lo, float spd, float hdg, bool force) {
  RtPt p; p.la = (int32_t)lround(la * 1e6); p.lo = (int32_t)lround(lo * 1e6); p.t = millis();
  p.spd = spd < 0 ? 0 : (spd > 255 ? 255 : (uint8_t)lroundf(spd)); float h = hdg; if (!(h >= 0 && h < 360)) h = 0; p.hdg = (uint8_t)(((int)lroundf(h / 2.0f)) % 180);
  if (rtHas && !force) {
    uint32_t dt = p.t - rtLast.t; if (dt < 900UL) return;
    double d = rtDistM(rtLast, p); if (d < 2.0) return;
    int dh = abs((int)p.hdg - (int)rtLast.hdg); if (dh > 90) dh = 180 - dh;      // 2° 단위
    bool turn = p.spd >= 5 && dh >= 2;
    if (!(turn || d >= 50.0 || dt >= 5000UL)) return;
  }
  rt_[rtHead] = p; rtHead = (rtHead + 1) % RT_N; if (rtCount < RT_N) rtCount++; else if (rtTaken > 0) rtTaken--;
  rtLast = p; rtHas = true;
}
int rtTake(char* out, int cap) {
  out[0] = 0; rtTaken = 0; if (rtCount == 0) return 0;
  int first = (rtHead + RT_N - rtCount) % RT_N; const RtPt& p0 = rt_[first];
  int k = snprintf(out, cap, "v2|%lu|%ld|%ld", (unsigned long)((millis() - p0.t) / 100UL), (long)p0.la, (long)p0.lo);
  const RtPt* prev = &p0; int i = 0;
  for (; i < rtCount && i < 40 && k < cap - 30; i++) { const RtPt& p = rt_[(first + i) % RT_N];
    k += snprintf(out + k, cap - k, "|%ld,%ld,%lu,%u,%u", (long)(p.la - prev->la), (long)(p.lo - prev->lo), (unsigned long)((p.t - prev->t) / 100UL), (unsigned)p.spd, (unsigned)p.hdg * 2);
    prev = &p; }
  rtTaken = i; return k;
}
void rtAck() { if (rtTaken > rtCount) rtTaken = rtCount; rtCount -= rtTaken; rtTaken = 0; }   // 전송에 성공했을 때만 부른다
int  rtPending() { return rtCount; }
uint32_t gf_tg = 0;   // 위성(추측항법 아님) 위치를 마지막으로 받아들인 시각
bool gpsAccept(double la, double lo, float spdKmh, float hdg, int sats, float hdop, float hacc, bool drOnly, bool fused) {
  uint32_t now = millis();
  if (imuQuiet && spdKmh < GPS_NOISE_KMH) spdKmh = 0;   // 기기가 전혀 안 흔들리는데 GPS 만 느린 속도를 내면 잡음이다 → 0
  if (!imuQuiet) { ga_tShake = now; ga_shakeSeen = true; }
  bool shook = ga_shakeSeen && (now - ga_tShake) < GA_SHAKE_MS;      // 최근 2분 안에 흔들린 적이 있다
  if (drOnly) {
    // ★v9.9-17 : 위성 없이 추측항법만으로 나온 위치
    //   (1) 정차 고정(닻) 중에는 쓰지 않는다 — 신호 대기 중에 추측항법 값이 끼어들어 위치가 튀던 원인.
    //       다만 추측항법 속도가 시속 10km 이상 3번 이어지면(지하·터널에서 출발) 닻을 올린다.
    //   (2) 위성이 끊긴 지 GPS_DR_MAX_MS(60초) 안에서만 쓴다 — 관성센서만으로는 그 뒤로 수백 m 씩 틀어진다.
    if (ga_on) {
      ga_r1 = (spdKmh >= GPS_NOISE_KMH) ? ga_r1 + 1 : 0;
      if (ga_r1 < 3) { gps.fix = true; gps.lat = ga_rhas ? ga_rlat : ga_lat; gps.lon = ga_rhas ? ga_rlon : ga_lon; gps.spd = 0; gps.t_fix = now; return true; }
      ga_on = false; ga_calm = 0; ga_r1 = ga_r2 = ga_r3 = 0; gf_n = 0; ga_clear = true; ga_dirty = false;
    }
    if (!gf_has || now - gf_tg > GPS_DR_MAX_MS) { gps_rej++; return false; }
    { double dt = (now - gf_t) / 1000.0; if (dt < 0.2) dt = 0.2;
      if (dt < 30.0 && gpsDistM(gf_lat, gf_lon, la, lo) / dt > GPS_MAX_MPS) { gps_rej++; return false; } }
    gf_lat = la; gf_lon = lo; gf_t = now;
    rtPush(la, lo, spdKmh, hdg, false);
  } else {
    bool still = carStill;
    if (!fused && sats < (still ? GPS_MIN_SATS : 4)) { gps_rej++; return false; }
    if (hdop >= 0 && (hdop < 0.01f || hdop > (still ? GPS_MAX_HDOP : 4.0f))) { gps_rej++; return false; }
    if (hacc >= 0 && hacc > (still ? GPS_MAX_HACC : GPS_MAX_HACC_MOVE)) { gps_rej++; return false; }
    if (gf_has && !ga_on) {
      double dt = (now - gf_t) / 1000.0; if (dt < 0.2) dt = 0.2;
      if (dt < 30.0 && gpsDistM(gf_lat, gf_lon, la, lo) / dt > GPS_MAX_MPS) { gps_rej++; return false; }
    }
    double sg = hacc > 0 ? (hacc < 1.0f ? 1.0 : hacc) : (hdop > 0 ? hdop * 5.0 : 8.0), w = 1.0 / (sg * sg);   // 이 값의 믿을 만한 정도
    bool calm = spdKmh < GPS_HOLD_KMH && (still || imuQuiet);
    bool justAnchored = false;
    if (!ga_on) {
      if (calm) {
        double farS = fmax((double)GPS_HOLD_M, 3.0 * sg);
        if (ga_saved && gpsDistM(ga_slat, ga_slon, la, lo) < farS) {                       // 저장해 둔 닻 근처에서 다시 켜졌다 → 그 닻을 그대로 잇는다
          ga_on = true; ga_lat = ga_slat; ga_lon = ga_slon; gf_w = w * 5; gf_wb = w; gf_n = 5; ga_r1 = ga_r2 = ga_r3 = 0; ga_saved = false; justAnchored = true; ga_qn = 0;
        } else if (ga_ohas && (now - ga_ot) < GA_SHAKE_MS && gpsDistM(ga_olat, ga_olon, la, lo) < farS) {   // 방금 올린 닻 자리에 다시 섰다(잘못 풀렸던 것) → 예전 닻을 잇는다
          ga_on = true; ga_lat = ga_olat; ga_lon = ga_olon; gf_w = w * 5; gf_wb = w; gf_n = 5; ga_r1 = ga_r2 = ga_r3 = 0; ga_ohas = false; justAnchored = true; ga_qn = 0;
        } else {
          // 자리 잡는 중 : 값들이 15m 안에 모여 8번 이어져야 닻을 내린다. 그 전에는 위치를 내보내지 않는다.
          if (!ga_qt0) ga_qt0 = now | 1;
          bool fine = hacc > 0 && hacc <= 5.0f;                    // 품질 좋은 값
          if (ga_qn == 0 || gpsDistM(ga_qlat, ga_qlon, la, lo) > (fine ? 8.0 : GA_SETTLE_M)) { ga_qlat = la; ga_qlon = lo; ga_qn = 1; }
          else { ga_qn++; ga_qlat += (la - ga_qlat) / ga_qn; ga_qlon += (lo - ga_qlon) / ga_qn; }
          if (ga_qn == GA_SETTLE_N / 2) { ga_hlat = ga_qlat; ga_hlon = ga_qlon; }
          if (ga_qn == GA_SETTLE_N && (int32_t)(now - ga_qt0) < 45000) {       // 앞 절반과 뒤 절반의 중심이 5m 넘게 다르다 = 값이 아직 흘러가는 중(막 켜져서 수렴 중) → 다시 모은다
            double bl = (ga_qlat * GA_SETTLE_N - ga_hlat * (GA_SETTLE_N / 2)) / (GA_SETTLE_N / 2), bo = (ga_qlon * GA_SETTLE_N - ga_hlon * (GA_SETTLE_N / 2)) / (GA_SETTLE_N / 2);
            if (gpsDistM(ga_hlat, ga_hlon, bl, bo) > 5.0) { ga_qlat = la; ga_qlon = lo; ga_qn = 1; } }
          if (fine && ga_qn >= 4 && ga_qn < GA_SETTLE_N) { ga_on = true; ga_lat = ga_qlat; ga_lon = ga_qlon; gf_w = w * ga_qn; gf_wb = w; gf_n = ga_qn; ga_r1 = ga_r2 = ga_r3 = 0; ga_saved = false; ga_dirty = true; justAnchored = true; ga_qn = 0; ga_qt0 = 0; }
          else if (ga_qn < GA_SETTLE_N && (int32_t)(now - ga_qt0) < 45000) { gf_lat = la; gf_lon = lo; gf_t = now; gf_tg = now; gf_has = true; if (gps.fix) { gps.t_fix = now; gps.spd = 0; } return gps.fix; }   // 아직 자리 못 잡음 → 직전 위치 그대로 둔다 (처음 켠 직후면 위치 없음)
          else { ga_on = true; ga_lat = ga_qlat; ga_lon = ga_qlon; gf_w = w * ga_qn; gf_wb = w; gf_n = ga_qn; ga_r1 = ga_r2 = ga_r3 = 0; ga_saved = false; ga_dirty = true; justAnchored = true; ga_qn = 0; ga_qt0 = 0; }
        }
      } else { ga_calm = 0; ga_qn = 0; ga_qt0 = 0; }
    }
    if (justAnchored) { ga_rlat = ga_lat; ga_rlon = ga_lon; ga_rhas = true; ga_dprev = 0; }   // 지도에 내보내는 자리 = 방금 내린 닻
    if (!ga_ehas) { ga_elat = la; ga_elon = lo; ga_ehas = true; } else { ga_elat += (la - ga_elat) * 0.1; ga_elon += (lo - ga_elon) * 0.1; }   // 생 GPS 값의 최근 평균
    if (ga_on) {
      double d = gpsDistM(ga_lat, ga_lon, la, lo), far = fmax((double)GPS_HOLD_M, 3.0 * sg);
      ga_r1 = (spdKmh >= GPS_NOISE_KMH) ? ga_r1 + 1 : 0;                                   // ① 시속 10km 이상 (조용하면 위에서 0 이 되므로 흔들릴 때만 센다)
      ga_r2 = (d > far && shook && !gpsWeakSky) ? ga_r2 + 1 : 0;                           // ② 멀리 떨어진 값 — 흔들린 적이 있을 때만 센다 (신호가 약하면 안 센다)
      // ③ 서행 출발 : 흔들리고 + 속도가 나오고 + 닻에서 12m(또는 오차의 2.5배) 넘게 벗어났고 + 계속 멀어지는 중(직전보다 가까워지지 않음)이 4번 연속
      //    (예전 : 8m·3번 → 서 있는 차가 흔들리기만 해도 GPS 잡음에 풀려서 위치가 튀었다)
      ga_r3 = (spdKmh >= 2.0f && !imuQuiet && !gpsWeakSky && d > fmax(12.0, 2.5 * sg) && d >= ga_dprev - 1.0) ? ga_r3 + 1 : 0;
      ga_dprev = d;
      // 닻 바로잡기 : 흔들림이 없는데 값이 계속 '다른 한 자리' 에 모인다 = 닻을 잘못 내렸다(켠 직후 수렴 전) 또는 꺼진 사이 옮겨졌다 → 그 자리로 옮긴다 (이동이 아니므로 경로에 선은 긋지 않는다)
      if (d > far) { if (ga_fn == 0 || gpsDistM(ga_flat, ga_flon, la, lo) > 25.0) { ga_flat = la; ga_flon = lo; ga_fn = 1; } else { ga_fn++; ga_flat += (la - ga_flat) / ga_fn; ga_flon += (lo - ga_flon) / ga_fn; } }
      else ga_fn = 0;
      if (gpsWeakSky) ga_fn = 0;                                                             // 약한 신호로는 닻을 바로잡지도 않는다
      if (!shook && ga_fn >= (gf_n < 30 ? GA_FIX_YOUNG : GA_FIX_OLD)) {
        ga_lat = ga_flat; ga_lon = ga_flon; gf_n = ga_fn; gf_w = w * ga_fn; gf_wb = w; ga_fn = 0; ga_r1 = ga_r2 = ga_r3 = 0; ga_dirty = true; d = gpsDistM(ga_lat, ga_lon, la, lo); ga_fixN++; ga_rhas = false;
      }
      if (ga_r1 >= 3 || ga_r2 >= GA_FAR_N || ga_r3 >= 4) {    // 떠났다 → 닻을 올리고 지금 값을 그대로 쓴다
        ga_relN++; ga_relWhy = ga_r1 >= 3 ? 1 : (ga_r2 >= GA_FAR_N ? 2 : 3); ga_rhas = false;
        rtPush(ga_lat, ga_lon, 0, hdg, true);                 // 경로에는 '서 있던 자리' 를 먼저 찍고 이어 간다
        ga_olat = ga_lat; ga_olon = ga_lon; ga_ow = (float)gf_w; ga_ot = now; ga_ohas = true;
        ga_on = false; ga_calm = 0; ga_r1 = ga_r2 = ga_r3 = 0; gf_n = 0; gf_w = w; gf_wb = w; ga_clear = true; ga_dirty = false; ga_qn = 0; ga_fn = 0;
      } else {
        // 닻 근처 값만 평균에 넣는다. 자리가 잡힌 뒤(30개~)에는 더 좁게(15m 또는 오차의 2배) — 건물 반사로 한쪽에 몰린 값이 닻을 끌고 가지 않게
        double nearR = gf_n >= 30 ? fmax(25.0, 3.0 * sg) : far;   // ★v9.9-23 : 15m → 25m (좁게 잡았더니 닻이 조금만 틀려도 새 값이 전부 버려져 닻이 굳어 버렸다)
        if (d <= nearR && !gpsWeakSky) {                       // 약한 신호의 값은 평균에도 넣지 않는다
          if (gf_n < 100000) gf_n++; gf_w += w; if (w > gf_wb) gf_wb = w;
          double a = w / gf_w, amin = 0.0005 * (w / gf_wb); if (a < amin) a = amin;   // ★0.005 → 0.0005 : 오래 서 있을수록 닻은 굳는다 (예전에는 3~4분이면 새 값 쪽으로 끌려갔다)
          double pl = ga_lat, po = ga_lon;
          ga_lat += (la - ga_lat) * a; ga_lon += (lo - ga_lon) * a;
          if (gf_n == 30 || (gf_n > 30 && gpsDistM(pl, po, ga_lat, ga_lon) > 0 && (gf_n % 300) == 0)) ga_dirty = true;   // 자리 잡히면 저장, 그 뒤 5분마다
        }
        if (!ga_rhas || gpsDistM(ga_rlat, ga_rlon, ga_lat, ga_lon) > 2.5) { ga_rlat = ga_lat; ga_rlon = ga_lon; ga_rhas = true; }   // 2.5m 넘게 달라졌을 때만 지도 위 점을 옮긴다
        la = ga_rlat; lo = ga_rlon;                           // 보고 위치 = 닻
        if (spdKmh < GPS_NOISE_KMH) spdKmh = 0;               // 닻이 내려진 동안의 느린 속도는 잡음으로 본다 (떠난 증거가 쌓이면 위에서 풀린다)
      }
    }
    if (!ga_on) {                                             // 달리는 중 : 위치·속도·방향 융합
      float hUse = (spdKmh >= 8.0f || gf_hdgAid < 0) ? hdg : gf_hdgAid; if (!(hUse >= 0 && hUse < 360)) hUse = 0;
      if (!kf_on || now - kf_t > 3500UL) { kf_lat = la; kf_lon = lo; kf_P = sg * sg; kf_on = true; kf_out = 0; }
      else {
        double dt = (now - kf_t) / 1000.0, hm = hUse; if (kf_hPrev >= 0) { double dh = hUse - kf_hPrev; while (dh > 180) dh -= 360; while (dh < -180) dh += 360; hm = kf_hPrev + dh * 0.5; }   // 굽은 길 : 앞뒤 방향의 가운데로 간다
        double dm = spdKmh / 3.6 * dt;
        kf_lat += dm * cos(hm * 0.0174532925) / 111320.0; kf_lon += dm * sin(hm * 0.0174532925) / (111320.0 * cos(kf_lat * 0.0174532925));
        double q = 0.5 * dt + 0.02 * dm; kf_P += q * q;                                   // 예측이 틀릴 수 있는 만큼 (속도 오차 + 달린 거리의 2%)
        double sgm = sg < 2.0 ? 2.0 : sg, R = sgm * sgm, inn = gpsDistM(kf_lat, kf_lon, la, lo);
        if (inn > fmax(25.0, 4.0 * sgm)) { if (++kf_out >= 3) { kf_lat = la; kf_lon = lo; kf_P = R; kf_out = 0; } }   // 크게 어긋난 값 : 3번 이어지면 그리 간 것
        else { kf_out = 0; double K = kf_P / (kf_P + R); kf_lat += (la - kf_lat) * K; kf_lon += (lo - kf_lon) * K; kf_P *= (1.0 - K); }
      }
      kf_t = now; kf_hPrev = hUse; la = kf_lat; lo = kf_lon;
    } else kf_on = false;
    gf_lat = la; gf_lon = lo; gf_t = now; gf_tg = now; gf_has = true;
    if (!ga_on) rtPush(la, lo, spdKmh, hdg, false);           // 달리는 중 : 경로에 담는다
    else if (justAnchored) rtPush(la, lo, 0, hdg, true);      // 방금 섰다 : 선 자리를 한 점 찍는다 (la·lo 는 위에서 닻 자리로 바뀌어 있다)
  }
  gps.fix = true; gps.lat = la; gps.lon = lo; gps.spd = spdKmh; gps.hdg = hdg; gps.t_fix = now;
  return true;
}
// [GPSF-END]
// [GWD-BEGIN] ★v9.9-17 : 위성 수신 감시 — 위성 위치가 오래 안 잡히면 GPS 모듈을 다시 시작시킨다.
//   실측(11/13~14 장거리) : 터널을 지난 뒤 위성 위치가 13분, 3시간 반, 16시간씩 돌아오지 않았다. 전원을 다시 넣어야 몇 분 뒤에 잡혔다.
//   관성센서 융합(추측항법)이 틀어진 상태로 굳으면 하늘이 열려 있어도 위성 값을 받아들이지 못한다. 그래서 단계별로 다시 시작시킨다.
//   · 달리는 중(차가 흔들림) 위성 없이 90초 → 빠른 재시작 / 다시 2분 → 위치·궤도 정보 지우고 재시작 / 다시 4분 → 완전 초기화, 그 뒤 10분마다
//   · 서 있을 때는 10분, 30분 → 빠른 재시작 / 60분, 그 뒤 4시간마다 → 위치·궤도 정보 지우고 재시작. 주차장 안으로 확정된 채 서 있으면 아예 세지 않는다
//     (지하에 오래 세워 둔 차가 나올 때 첫 위치가 늦게 잡히지 않게)
// 250ms 마다 부른다. 반환 : 0 아무것도 안 함 / 1 빠른 재시작 / 2 위치·궤도 지우고 재시작 / 3 완전 초기화
int gnssWdStep(GnssWd& w, bool fixOk, bool movingNow, uint32_t dtMs) {
  if (fixOk) { w.noFixMs = 0; w.noFixMoveMs = 0; w.nextMove = 90000UL; w.nextAbs = 600000UL; w.nMove = 0; w.nAbs = 0; return 0; }
  if (movingNow) w.noFixMoveMs += dtMs; else w.noFixMs += dtMs;      // 달린 시간과 서 있던 시간을 따로 센다
  if (w.noFixMoveMs >= w.nextMove) {
    int lv = w.nMove == 0 ? 1 : (w.nMove == 1 ? 2 : 3);
    w.nextMove += (w.nMove == 0 ? 120000UL : (w.nMove == 1 ? 240000UL : 600000UL)); if (w.nMove < 250) w.nMove++; w.resets++; return lv; }
  if (w.noFixMs >= w.nextAbs) {
    int lv = w.nAbs < 2 ? 1 : 2;
    w.nextAbs += (w.nAbs == 0 ? 1200000UL : (w.nAbs == 1 ? 1800000UL : 14400000UL)); if (w.nAbs < 250) w.nAbs++; w.resets++; return lv; }
  return 0;
}
// [GWD-END]
GnssWd gwd; uint32_t t_gnss_ok = 0; int gps_rst_req = 0; uint32_t t_gps_recfg_at = 0;
int gAgc = -1, gAnt = -1, gJam = -1, gNoise = -1;   // UBX-MON-HW : 수신 증폭 정도(0~8191, 클수록 들어오는 신호가 약함) · 안테나 상태 · 전파 방해 정도 · 잡음
// ---------------- GPS NMEA ----------------
String nmea; float nmeaHdop = -1.0f;
uint32_t t_pvt_ok = 0;                                        // 이진 위치 메시지(NAV-PVT)를 마지막으로 받은 시각
bool pvtLive() { return t_pvt_ok && millis() - t_pvt_ok < 3000UL; }
double dm2deg(const String& s, const String& hemi) { if (s.length() < 4) return 0; int dot = s.indexOf('.'); if (dot < 3) return 0; int dl = dot - 2; double v = s.substring(0, dl).toDouble() + s.substring(dl).toDouble() / 60.0; return (hemi == "S" || hemi == "W") ? -v : v; }
bool nmeaOk(const String& l) {                                   // $....*XX 체크섬 확인 (HTTPS 통신 중 끊긴 문장 버리기)
  int st = l.indexOf('*'); if (st < 1 || st + 2 >= (int)l.length()) return false;
  uint8_t c = 0; for (int i = 1; i < st; i++) c ^= (uint8_t)l.charAt(i);
  return c == (uint8_t)strtol(l.substring(st + 1, st + 3).c_str(), nullptr, 16);
}
// 보이는 위성의 신호 세기(GSV). 한 묶음(여러 문장)이 2초마다... 가 아니라 20초마다 한 번 온다. 신호 30dB 이상인 위성 수를 센다.
void gsvLine(const String& l) {
  static int acc = 0; static uint32_t tPrev = 0; uint32_t now = millis();
  if (now - tPrev > 4000UL) { if (tPrev) { skyLast = acc; t_skyLast = tPrev; } acc = 0; }   // 새 묶음 시작 → 직전 묶음의 합계를 확정
  tPrev = now;
  int star = l.indexOf('*'), end = star > 0 ? star : (int)l.length(), f = 0, p = 0;
  for (int i = 0; i <= end; i++) if (i == end || l.charAt(i) == ',') {
    if (f >= 4 && ((f - 4) % 4) == 3 && i > p && l.substring(p, i).toInt() >= 30) acc++;      // 4개씩 묶인 위성 정보의 네 번째 = 신호 세기
    p = i + 1; f++; }
}
void nmeaLine(const String& l) {
  if (!l.startsWith("$") || !nmeaOk(l)) return;
  t_nmea = millis();                       // 체크섬까지 맞는 문장을 마지막으로 받은 시각 (GPS 설정 재적용 판단용)
  if (l.length() > 10 && l.charAt(3) == 'G' && l.charAt(4) == 'S' && l.charAt(5) == 'V') { gsvLine(l); }
  else if (l.startsWith("$GNRMC") || l.startsWith("$GPRMC")) { String f[13]; int n = 0, p = 0; for (int i = 0; i < (int)l.length() && n < 13; i++) if (l.charAt(i) == ',' || l.charAt(i) == '*') { f[n++] = l.substring(p, i); p = i + 1; }
    if (pvtLive()) return;             // ★v9.9 : 이진(NAV-PVT)이 살아 있으면 그쪽만 쓴다 — 같은 순간의 두 값이 번갈아 덮어쓰지 않게
    bool rawOk = false; double la = 0, lo = 0; float sp = 0, hd = 0;
    if (n > 8 && f[2] == "A") { la = dm2deg(f[3], f[4]); lo = dm2deg(f[5], f[6]); sp = f[7].toFloat() * 1.852f; hd = f[8].toFloat();
      rawOk = fabs(la) <= 90.0 && fabs(lo) <= 180.0 && (la != 0.0 || lo != 0.0); }
    if (rawOk) t_gnss_ok = millis() | 1;
    if (!rawOk || !gpsAccept(la, lo, sp, hd, gps.sat, nmeaHdop < 0 ? 99.0f : nmeaHdop, -1.0f, false, false)) { if (!te_on && !gps_wifi) gps.fix = false; } else { gf_real_t = millis(); gps_est = false; if (gps_wifi) { gps.lat = wf_lat; gps.lon = wf_lon; gps.spd = 0; } }   // ★v9.9-6 : 품질 검사를 통과한 위치만 쓴다
    { caro::Gnss g; g.valid = rawOk; g.fixType = rawOk ? 3 : 0; g.numSV = (uint8_t)gps.sat; g.hdop = nmeaHdop; g.lat = la; g.lon = lo; g.speedKmh = sp; g.headDeg = rawOk ? hd : -1; meas.gnss(millis(), g); } }   // 측정 코어에는 거르기 전 값을 준다(실외/실내 판단용)
  else if (l.startsWith("$GNGGA") || l.startsWith("$GPGGA")) { String f[10]; int n = 0, p = 0; for (int i = 0; i < (int)l.length() && n < 10; i++) if (l.charAt(i) == ',') { f[n++] = l.substring(p, i); p = i + 1; }
    if (n > 7 && !(pvtLive())) gps.sat = f[7].toInt();
    if (n > 8) nmeaHdop = f[8].length() ? f[8].toFloat() : -1.0f; }
}
void ubx(uint8_t cls, uint8_t id, const uint8_t* pl, int n) {   // u-blox 설정 명령 (체크섬 포함)
  uint8_t h[6] = {0xB5, 0x62, cls, id, (uint8_t)(n & 0xFF), (uint8_t)(n >> 8)}; uint8_t a = 0, b = 0;
  for (int i = 2; i < 6; i++) { a += h[i]; b += a; }
  for (int i = 0; i < n; i++) { a += pl[i]; b += a; }
  for (int i = 0; i < 6; i++) GPS.write(h[i]);
  for (int i = 0; i < n; i++) GPS.write(pl[i]);
  GPS.write(a); GPS.write(b);
}
// ★v9.9 : GPS 선 방향 자동 확인.
//   기판 문서대로면 GPIO14 로 받는다. 그런데 GPS 모듈 판(제조 차수)마다 TX/RX 구멍 순서가 다를 수 있고, 반대로 꽂히면
//   "GPS 가 영영 안 잡히는" 고장이 된다. 그래서 송신 핀은 붙이지 않은 채 양쪽을 차례로 듣기만 해서, 글자가 들어오는 쪽을 수신으로 잡는다.
//   결과는 저장해 두고 다음 부팅 때는 그쪽부터 듣는다. 양쪽 다 조용하면(GPS 절전 중 등) 저장된 값을 그대로 쓴다.
int gpsHear(int rxPin, uint32_t ms) {
  GPS.end(); GPS.begin(9600, SERIAL_8N1, rxPin, -1);
  uint32_t t0 = millis(); int n = 0;
  while (millis() - t0 < ms && n < 24) { while (GPS.available()) { GPS.read(); n++; } delay(2); }
  GPS.end(); return n;
}
bool gps_swapped = false;
void gpsWireCheck(bool nvs_ok) {
  bool sw = nvs_ok && prefs.getBool("gsw", false);
  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_UNDEFINED) {      // 깊은 절전에서 깬 것이 아니면(전원 투입·재시작) 확인한다
    int a = sw ? 27 : 14, b = sw ? 14 : 27;
    if (gpsHear(a, 1300) < 24 && gpsHear(b, 1300) >= 24) {
      sw = !sw; if (nvs_ok) prefs.putBool("gsw", sw);
      Serial.printf("[GPS] ★GPS 데이터가 GPIO%d 쪽에서 들린다 — 수신/송신 핀을 바꿔 잡았다\n", b); }
  }
  gps_swapped = sw; PIN_G_RX = sw ? 27 : 14; PIN_G_TX = sw ? 14 : 27;
}
void gpsConfig() {   // 쓰는 문장(RMC·GGA)만 남기고 끈다 — 9600bps 에서 통신 중 문장 유실을 줄임
  const uint8_t off[][8] = {{0xF0,0x02,0,0,0,0,0,0},{0xF0,0x03,0,20,0,0,0,0},{0xF0,0x05,0,0,0,0,0,0},{0xF0,0x01,0,0,0,0,0,0}};   // GSA 끔, GSV 는 20초에 한 번(하늘이 보이는지 판단용), VTG·GLL 끔
  for (int i = 0; i < 4; i++) { ubx(0x06, 0x01, off[i], 8); delay(20); }
  const uint8_t on1[8] = {0xF0,0x04,0,1,0,0,0,0};  ubx(0x06, 0x01, on1, 8); delay(20);   // RMC 1Hz
  const uint8_t on2[8] = {0xF0,0x00,0,1,0,0,0,0};  ubx(0x06, 0x01, on2, 8); delay(20);   // GGA 1Hz
  // ★추측항법 결과를 받기 위한 이진 메시지 (NEO-M8U). 평범한 모듈이면 이 메시지가 안 와도 그냥 NMEA 로 동작한다.
  const uint8_t pvt[8]  = {0x01,0x07,0,1,0,0,0,0};  ubx(0x06, 0x01, pvt, 8);  delay(20);   // NAV-PVT 1Hz (위성 끊겨도 위치가 나온다)
  const uint8_t est[8]  = {0x10,0x10,0,5,0,0,0,0};  ubx(0x06, 0x01, est, 8);  delay(20);   // ESF-STATUS 5초에 1번 (융합 상태)
  const uint8_t alg[8]  = {0x10,0x14,0,5,0,0,0,0};  ubx(0x06, 0x01, alg, 8);  delay(20);   // ESF-ALG 5초에 1번 (장착방향 학습 상태)
  // ★v9.9 : 항법 설정(CFG-NAV5) — 차량용 동적 모델 + 고도각 10° 아래 위성 제외(건물·지면 반사 신호가 위치를 수십 m 흔든다)
  uint8_t nav5[36] = {0}; nav5[0] = 0x03; nav5[1] = 0x00; nav5[2] = 4 /* automotive */; nav5[12] = 10 /* minElev(°) */;
  ubx(0x06, 0x24, nav5, 36); delay(20);
  // ★v9.9-17 : 관성센서 융합(추측항법) 켬/끔 — config.h 의 GPS_FUSION. UBX-CFG-NAVX5 (버전 2, 40바이트) : mask2 의 6번 비트 = 융합 설정 적용, 마지막 바이트 = 켬(1)/끔(0)
  //   기기를 차에 단단히 고정하고 보정 주행을 마치기 전에는 끄는 것이 맞다. 헐겁게 놓인 채 켜 두면 위성이 잘 보여도 위치를 못 잡는 일이 생긴다.
  uint8_t nx[40] = {0}; nx[0] = 2; nx[4] = 0x40; nx[39] = gpsFusionOn ? 1 : 0;
  nx[3] = 0x40; nx[27] = 0x01;   // ★v9.9-25 : 위성 궤도 자체 예측(AssistNow Autonomous) 켬 — 한번 본 위성의 궤도를 며칠 치 미리 계산해 둬서, 전원을 켠 뒤 위치를 훨씬 빨리 잡는다
  ubx(0x06, 0x23, nx, 40); delay(20);
  const uint8_t mhw[8] = {0x0A,0x09,0,5,0,0,0,0};  ubx(0x06, 0x01, mhw, 8);  delay(20);   // MON-HW 5초에 1번 (안테나·수신 상태)
  // ★v9.9-19 : 쓰는 위성 종류를 늘린다 (UBX-CFG-GNSS). 기본값은 GPS·글로나스·QZSS 뿐이다.
  //   GPS + 갈릴레오 + 베이더우 + QZSS(일본, 한국 하늘 높이 떠 있다) + SBAS 로 바꾼다 → 건물 사이에서도 쓸 수 있는 위성이 늘어 위치가 덜 흔들린다.
  //   (이 모듈은 큰 위성군을 동시에 3개까지 쓴다. 우리나라에서는 글로나스보다 베이더우가 훨씬 많이 보인다)
  //   모듈이 이 조합을 받지 않으면 거부(NAK)하고 기본 설정으로 계속 동작한다 — 결과는 gGnssCfg 로 관제에 올린다.
  //   빠른 재시작(단계 1·2) 뒤에는 설정이 남아 있으므로 다시 보내지 않는다 (보낼 때마다 수신부가 다시 시작한다).
  // ★v9.9-22 : 위성 보정 신호(SBAS) 사용 — 거리 측정 + 보정값 적용, 보이는 보정 위성은 자동으로 찾는다 (UBX-CFG-SBAS). 받아지면 오차가 2.5m → 1.5m 수준으로 준다
  { const uint8_t sb[8] = {0x01, 0x03, 3, 0, 0, 0, 0, 0}; ubx(0x06, 0x16, sb, 8); delay(20); }
  // ★v9.9-21 : 먼저 지금 설정을 물어본다(UBX-CFG-GNSS 조회). 이미 맞게 돼 있으면 아무것도 보내지 않는다 —
  //   설정을 보낼 때마다 수신부가 다시 시작해서 켠 뒤 위치 잡는 시간이 늘어났다. 바꾼 설정은 모듈에 저장해 다음부터는 다시 안 보낸다.
  if (!gnss_cfg_skip) { ubx(0x06, 0x3E, nullptr, 0); delay(20); }
  gnss_cfg_skip = false;
}
void gpsGnssApply() {   // 위성 종류 설정을 보낸다 (조회 결과가 원하는 것과 다를 때 한 번만)
  const uint8_t gn[4 + 6 * 8] = { 0x00, 0x00, 0xFF, 6,
    0x00, 8, 16, 0,  0x01, 0x00, 0x01, 0x01,     // GPS      켬
    0x01, 1,  3, 0,  0x01, 0x00, 0x01, 0x01,     // SBAS     켬
    0x02, 4,  8, 0,  0x01, 0x00, 0x01, 0x01,     // 갈릴레오 켬
    0x03, 8, 16, 0,  0x01, 0x00, 0x01, 0x01,     // 베이더우 켬
    0x05, 0,  3, 0,  0x01, 0x00, 0x01, 0x01,     // QZSS     켬
    0x06, 8, 14, 0,  0x00, 0x00, 0x01, 0x01 };   // 글로나스 끔
  ubx(0x06, 0x3E, gn, sizeof gn);
}
// GPS 모듈 다시 시작 (UBX-CFG-RST). 1 = 빠른 재시작(저장 정보 유지) / 2 = 위치·궤도 지우고 / 3 = 전부 지우고 모듈 재부팅
void gpsReset(int lv) {
  uint16_t m = lv <= 1 ? 0x0000 : (lv == 2 ? 0x0011 : 0xFFFF);
  const uint8_t pl[4] = {(uint8_t)(m & 0xFF), (uint8_t)(m >> 8), (uint8_t)(lv >= 3 ? 0x01 : 0x02), 0};
  ubx(0x06, 0x04, pl, 4);
  gnss_cfg_skip = (lv <= 2);                    // 빠른 재시작은 위성군 설정이 남아 있다
  t_gps_recfg_at = (millis() + 2500UL) | 1;      // 2.5초 뒤 문장·항법 설정을 다시 넣는다 (다시 시작하면 설정이 기본값으로 돌아갈 수 있다)
  Serial.printf("[GPS] 위성이 안 잡혀 모듈 다시 시작 (단계 %d, 누적 %lu회)\n", lv, (unsigned long)gwd.resets);
}
// ★v9.7 주차 절전 : GPS 를 백업모드로 재운다 (UBX-RXM-PMREQ, 무기한, 깨우기 = UART 수신). 백업모드에서는 수 mA → 수십 µA.
//   달력·궤도 정보는 백업 RAM 에 남아 깨어나면 몇 초 안에 다시 잡는다. 16바이트 판(깨우기 원인 지정)을 보내고,
//   모듈이 이 판을 모르면 무시하고 계속 켜져 있을 뿐이다(기능은 그대로, 절전만 못 함).
void gpsSleep() {
  const uint8_t pm[16] = {0x00, 0,0,0,  0,0,0,0,  0x06,0,0,0,  0x08,0,0,0};   // version 0 · duration 0(무기한) · flags backup+force · wakeupSources uartrx
  ubx(0x02, 0x41, pm, 16); delay(30);
}
void gpsWake() { GPS.write((uint8_t)0xFF); delay(300); GPS.write((uint8_t)0xFF); delay(300); gpsConfig(); t_nmea = millis(); }   // 깨우는 바이트 → 0.6초 뒤 문장 설정 재적용   // 아무 바이트나 보내면 깬다 → 문장 설정 재적용
// =====================================================================
//  u-blox 이진 메시지(UBX) 수신 — NEO-M8U 의 '추측항법' 결과를 받는다
// =====================================================================
//  NEO-M8U 는 모듈 안에 관성센서(자이로·가속도)가 들어 있어서, 위성이 완전히 끊긴
//  지하주차장·터널 안에서도 차의 움직임만으로 위치를 계속 계산한다(u-blox 가 UDR 이라 부르는 기능).
//  그런데 그 결과는 NMEA 문장(RMC/GGA)에는 '위성 없음' 으로만 나온다 —
//  반드시 UBX NAV-PVT 라는 이진 메시지로 받아야 지하에서의 위치를 쓸 수 있다.
//  ★그래서 지금까지 우리는 비싼 추측항법 모듈을 평범한 GPS 로만 쓰고 있었다.
//
//  함께 받는 것
//    ESF-STATUS : 융합이 돌고 있는지 (0 준비중 / 1 동작 / 2 일시중지 / 3 꺼짐)
//    ESF-ALG    : 모듈이 차에 어느 방향으로 붙었는지 스스로 알아낸 진행 상태
//                 (설치 후 '정지 → 좌·우회전 → 30km/h 이상 주행' 을 한 번 해야 완료된다)
#define UBX_MAX 100
uint8_t  ubxBuf[UBX_MAX]; int ubxN = 0, ubxLen = 0, ubxStep = 0;
uint8_t  ubxCls = 0, ubxId = 0, ubxCkA = 0, ubxCkB = 0;
struct {
  bool     have    = false;   // NAV-PVT 를 한 번이라도 제대로 받았는가 (못 받으면 NMEA 로 동작)
  uint8_t  fixType = 0;       // 0 없음 1 추측항법만 2 2D 3 3D 4 위성+추측항법 5 시각만
  uint8_t  fusion  = 255;     // ESF-STATUS 융합 상태
  uint8_t  align   = 255;     // ESF-ALG 장착방향 학습 상태 (4 = 정밀 완료)
  bool     autoAlg = false;   // 장착방향 자동학습이 켜져 있는가
  float    hacc    = 0;       // 수평 정확도 (m) — 관제에서 '이 위치를 믿어도 되나' 판단용
  uint32_t t       = 0;
} dr;
bool     inStruct = false;      // 지금 건물 안(위성 끊김, 추측항법만)인가
uint32_t t_struct = 0;          // 들어간 시각
double   structLat = 0, structLon = 0;   // 들어간 지점(입구) 좌표
static inline int32_t  le32(const uint8_t* b) { return (int32_t)((uint32_t)b[0] | ((uint32_t)b[1] << 8) | ((uint32_t)b[2] << 16) | ((uint32_t)b[3] << 24)); }
static inline uint32_t leu32(const uint8_t* b) { return (uint32_t)b[0] | ((uint32_t)b[1] << 8) | ((uint32_t)b[2] << 16) | ((uint32_t)b[3] << 24); }

void ubxMsg() {
  if (ubxCls == 0x06 && ubxId == 0x3E && ubxLen >= 12 && ((ubxLen - 4) % 8) == 0) {   // 위성 종류 설정 조회 결과
    bool gal = false, bds = false, glo = false;
    for (int i = 4; i + 8 <= ubxLen; i += 8) { bool en = (ubxBuf[i + 4] & 0x01) != 0; if (ubxBuf[i] == 2) gal = en; else if (ubxBuf[i] == 3) bds = en; else if (ubxBuf[i] == 6) glo = en; }
    if (gal && bds && !glo) { if (gGnssCfg != 1) Serial.println("[GPS] 위성 종류 : 이미 GPS+갈릴레오+베이더우+QZSS"); gGnssCfg = 1; }
    else if (!gnss_cfg_tried) { gnss_cfg_tried = true; gnss_cfg_need = true; }          // 한 번만 바꿔 본다
    return; }
  if (ubxCls == 0x05 && ubxLen == 2 && ubxBuf[0] == 0x06 && ubxBuf[1] == 0x3E) {
    if (ubxId == 0x01) { const uint8_t sv[13] = {0,0,0,0, 0xFF,0xFF,0,0, 0,0,0,0, 0x17}; ubx(0x06, 0x09, sv, 13); }   // 적용됐으면 모듈에 저장(전원을 껐다 켜도 유지)   // 위성군 설정(CFG-GNSS)에 대한 응답 : 05 01 = 적용, 05 00 = 거부
    gGnssCfg = (ubxId == 0x01) ? 1 : -1; Serial.printf("[GPS] 위성군 설정(GPS+갈릴레오+베이더우+QZSS) %s\n", gGnssCfg > 0 ? "적용됨" : "모듈이 거부 — 기본 설정으로 동작"); return; }
  if (ubxCls == 0x01 && ubxId == 0x07 && ubxLen == 92) {          // NAV-PVT (위치·속도·방향, 융합 결과)
    uint8_t ft = ubxBuf[20], fl = ubxBuf[21];
    gDiff = (fl & 0x02) != 0;                                     // 보정 신호 적용 여부
    double lo = le32(ubxBuf + 24) * 1e-7, la = le32(ubxBuf + 28) * 1e-7;
    float  sp = le32(ubxBuf + 60) * 0.0036f;                      // mm/s → km/h
    float  hd = le32(ubxBuf + 64) * 1e-5f;
    float  ha = leu32(ubxBuf + 40) * 1e-3f;                       // mm → m
    float  sa = leu32(ubxBuf + 68) * 0.0036f;                     // 속도 오차 추정 mm/s → km/h
    // ★값이 말이 되는지 반드시 확인한다. 자리(offset)를 하나라도 잘못 읽으면 엉뚱한 위치를 믿게 된다.
    if (ft > 5 || fabs(la) > 90.0 || fabs(lo) > 180.0 || !(sp >= 0.0f && sp < 400.0f) || !(hd >= -0.1f && hd < 360.1f)) return;
    dr.have = true; dr.fixType = ft; dr.hacc = ha; dr.t = millis(); t_pvt_ok = millis();
    float spRaw = sp; if (sp < GPS_NOISE_KMH && sp < 2.0f * sa) sp = 0;   // ★v9.9-10 : 느린 속도가 수신기 스스로 밝힌 속도 오차의 2배도 안 되면 0 (측정 코어에는 원래 값을 준다)
    t_nmea = millis();                                            // 살아 있다는 표시 (설정 재적용 판단용)
    bool usable = (fl & 0x01) && (ft == 1 || ft == 2 || ft == 3 || ft == 4) && (la != 0.0 || lo != 0.0);
    // ★v9.9-12 : 위성 없이 추측항법만(fixType 1)인데 수신기 스스로 '오차 100m 넘음' 이라고 하면 쓰지 않는다.
    //   추측항법은 차에 고정해 위성이 잘 잡히는 길을 한 번 달려야 맞춰진다. 그 전(책상·손에 들고 이동·막 단 직후)에는 수 km 씩 틀린 위치·속도가 나와서
    //   지하주차장을 '터널·지하차도(빠르게 달리는 중)' 로 잘못 판정했다 (실측: 오차 8917m).
    if (usable && ft == 1 && (ha > GPS_DR_MAX_HACC || !(gpsFusionOn && dr.fusion == 1))) usable = false;   // ★v9.9-17 : 융합이 '동작 중' 이라고 확인된 때만 추측항법 위치를 쓴다
    if ((fl & 0x01) && (ft == 2 || ft == 3 || ft == 4)) t_gnss_ok = millis() | 1;                        // 위성으로 잡은 위치가 있다 (수신 감시용)
    gps.sat = ubxBuf[23];
    if (!usable || !gpsAccept(la, lo, sp, hd < 0 ? hd + 360.0f : hd, ubxBuf[23], -1.0f, ha, ft == 1, ft == 4)) { if (!te_on && !gps_wifi) gps.fix = false; } else { gf_real_t = millis(); gps_est = false; if (gps_wifi) { gps.lat = wf_lat; gps.lon = wf_lon; gps.spd = 0; } }   // ★v9.9-6 : 품질 검사(위성 수·수평오차·튐·정차 고정)를 통과한 위치만 쓴다
    // ★v9.9 : 측정 코어에 위성 상태를 그대로 넘긴다 (하늘이 보이는가 = 실외/실내 판단의 근거, 위도·경도는 double 그대로)
    { caro::Gnss g; g.valid = usable; g.fixType = ft; g.numSV = ubxBuf[23]; g.hAcc = ha; g.lat = la; g.lon = lo; g.speedKmh = spRaw;
      g.headDeg = usable ? (hd < 0 ? hd + 360.0f : hd) : -1;
      if (usable && ft >= 2) g.altMSL = le32(ubxBuf + 36) * 1e-3f;                    // 해발고도(mm → m) — 주행 고도 참고값
      meas.gnss(millis(), g); }
    // ★건물 안(지하주차장·터널)에 들어갔는지 : 위성이 끊겨 추측항법만으로 도는 상태(fixType 1)
    //   들어간 지점의 좌표를 붙잡아 두면, 관제 지도에서 '이 입구로 들어가 몇 분째' 를 보여 줄 수 있다.
    bool drOnly = (ft == 1);
    if (drOnly && !inStruct) {
      inStruct = true; t_struct = millis();
      structLat = gps.lat; structLon = gps.lon;      // 끊기기 직전의 마지막 위성 위치 = 입구
      queueEvent("indoor_in");
      Serial.println("[GPS] 위성 끊김 — 추측항법으로 전환 (건물 진입)");
    } else if (!drOnly && inStruct && (ft == 2 || ft == 3 || ft == 4)) {
      // ★예전에는 3·4(3D 고정)일 때만 풀었다. 도심 고층 사이에서 오래 2D(=2)로 도는 차는
      //   건물 밖으로 나온 뒤에도 몇 시간째 '실내' 로 남아, 관제 지도에 입구 좌표로 붙어 있었다.
      inStruct = false; queueEvent("indoor_out");
      Serial.println("[GPS] 위성 복귀 (건물 이탈)");
    }
  } else if (ubxCls == 0x0A && ubxId == 0x09 && ubxLen >= 60) {   // MON-HW (안테나·수신 상태)
    gNoise = ubxBuf[16] | (ubxBuf[17] << 8); gAgc = ubxBuf[18] | (ubxBuf[19] << 8); gAnt = ubxBuf[20]; gJam = ubxBuf[45];
  } else if (ubxCls == 0x10 && ubxId == 0x10 && ubxLen >= 16) {   // ESF-STATUS (융합 상태)
    dr.fusion = ubxBuf[12];
  } else if (ubxCls == 0x10 && ubxId == 0x14 && ubxLen == 16) {   // ESF-ALG (장착방향 학습)
    dr.align = ubxBuf[5] & 0x07; dr.autoAlg = (ubxBuf[5] & 0x08) != 0;
  }
}
void ubxByte(uint8_t c) {
  switch (ubxStep) {
    case 0: if (c == 0xB5) ubxStep = 1; break;
    case 1: ubxStep = (c == 0x62) ? 2 : 0; break;
    case 2: ubxCls = c; ubxCkA = c; ubxCkB = c; ubxStep = 3; break;
    case 3: ubxId = c;  ubxCkA += c; ubxCkB += ubxCkA; ubxStep = 4; break;
    case 4: ubxLen = c; ubxCkA += c; ubxCkB += ubxCkA; ubxStep = 5; break;
    case 5: ubxLen |= (int)c << 8; ubxCkA += c; ubxCkB += ubxCkA; ubxN = 0;
            ubxStep = (ubxLen > UBX_MAX) ? 0 : (ubxLen ? 6 : 7); break;   // 우리가 안 쓰는 긴 메시지는 버린다
    case 6: if (ubxN < UBX_MAX) ubxBuf[ubxN] = c; ubxN++; ubxCkA += c; ubxCkB += ubxCkA;
            if (ubxN >= ubxLen) ubxStep = 7; break;
    case 7: ubxStep = (c == ubxCkA) ? 8 : 0; break;
    case 8: if (c == ubxCkB) ubxMsg(); ubxStep = 0; break;
  }
}
// ★NMEA(글자)와 UBX(이진)가 같은 선으로 섞여 들어온다 → 두 해석기에 모두 흘려 준다
void gpsPoll() {
  while (GPS.available()) {
    uint8_t c = (uint8_t)GPS.read();
    ubxByte(c);
    if (c == '$') nmea = "";                                      // ★[최종검수] UBX 이진 바이트 중 글자 범위가 섞여 다음 NMEA 문장을 통째로 버리던 것
    if (c == '\n') { nmeaLine(nmea); nmea = ""; }
    else if (c != '\r' && c >= 0x20 && c < 0x7F && nmea.length() < 120) nmea += (char)c;
  }
}

// =====================================================================
//  모뎀 AT / SSL 소켓 (Telit ME310G1)
// =====================================================================
String at(const String& cmd, uint32_t ms = 2000, const char* ok = "OK") {
  while (MODEM.available()) MODEM.read(); MODEM.print(cmd); MODEM.print("\r");
  String r; r.reserve(256); uint32_t t = millis();
  while (millis() - t < ms) { serviceCritical();
    while (MODEM.available()) { char c = MODEM.read(); if (r.length() < 2048) r += c; }   // ★상한: 보드레이트가 어긋나거나 URC 가 쏟아져도 힙을 다 먹지 않게
    if (r.indexOf(ok) >= 0 || r.indexOf("ERROR") >= 0) break; }
  r.trim(); if (cmd.length() < 80) Serial.printf("[AT] %s -> %s\n", cmd.c_str(), r.substring(0, 120).c_str()); return r;
}
bool atOk(const String& cmd, uint32_t ms = 2000) { return at(cmd, ms).indexOf("OK") >= 0; }
// Firestore JSON(들여쓰기 유무 무관)에서 "key": {"stringValue": "..."} 값 꺼내기
// RFC3339 "2026-09-22T07:10:05.123Z" → 초 (날짜 차이 계산용, 기기 시계 불필요)
String jTime(const String& j, const char* key) { int i = j.indexOf(String("\"") + key + "\""); if (i < 0) return ""; int q = j.indexOf('"', j.indexOf(':', i) + 1); if (q < 0) return ""; int q2 = j.indexOf('"', q + 1); return q2 > q ? j.substring(q + 1, q2) : ""; }
int64_t rfcSec(const String& t) {
  if (t.length() < 19) return -1; int y = t.substring(0, 4).toInt(), m = t.substring(5, 7).toInt(), d = t.substring(8, 10).toInt();
  y -= m <= 2; int era = y / 400, yoe = y - era * 400, doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1, doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  int64_t days = (int64_t)era * 146097 + doe - 719468;
  return days * 86400 + t.substring(11, 13).toInt() * 3600 + t.substring(14, 16).toInt() * 60 + t.substring(17, 19).toInt(); }
String fsStr(const String& j, const char* key) {           // "key": {"stringValue"|"integerValue"|"doubleValue": ...} — 그 필드 안에서만 찾는다
  int i = j.indexOf(String("\"") + key + "\""); if (i < 0) return "";
  int close = j.indexOf('}', i); if (close < 0) close = j.length();
  int t = j.indexOf("Value\"", i); if (t < 0 || t > close) return "";
  int c = j.indexOf(':', t); if (c < 0 || c > close) return "";
  int q1 = j.indexOf('"', c);
  if (q1 >= 0 && q1 < close) { int q2 = j.indexOf('"', q1 + 1); if (q2 > q1 && q2 <= close) return j.substring(q1 + 1, q2); }
  int e = c + 1; while (e < close && (j.charAt(e) == ' ')) e++;                       // 따옴표 없는 숫자값
  int e2 = e; while (e2 < close && j.charAt(e2) != ',' && j.charAt(e2) != '}') e2++;
  String v = j.substring(e, e2); v.trim(); return v; }
String between(const String& s, const char* a, const char* b) { int i = s.indexOf(a); if (i < 0) return ""; i += strlen(a); int j = s.indexOf(b, i); return j < 0 ? s.substring(i) : s.substring(i, j); }
String sslHost = ""; uint32_t sslSince = 0;   // 열려 있는 SSL 소켓 정보 (재사용)
// 쉴드에는 '모뎀이 켜졌는지' 알려 주는 핀(PWRMON)이 없다 → AT 응답으로 판단한다.
bool modemOn() { return atOk("AT", 300); }
// ON_OFF(D2) 키 펄스 — 코드주 라이브러리와 같은 방식 (켜기 HIGH 5초, 끄기 HIGH 3초). 평소에는 LOW 로 둔다.
//   만약 이 개체의 쉴드가 PWRKEY 를 IOREF 에 묶어 두어 자동 부팅하는 판이라도 문제 없다:
//   켜기는 먼저 AT 응답을 기다려 보고 안 켜졌을 때만 펄스를 주고, 끄기는 AT#SHDN 을 먼저 쓴다.
void modemKey(uint32_t ms) {
  digitalWrite(PIN_M_ONOFF, HIGH);
  uint32_t t = millis(); while (millis() - t < ms) { serviceCritical(); delay(50); }
  digitalWrite(PIN_M_ONOFF, LOW); delay(100);
}
bool modemWait(int n250) { for (int i = 0; i < n250; i++) { if (modemOn()) return true; serviceCritical(); delay(250); } return modemOn(); }
void modemPower(bool on) {
  if (on) {
    if (modemWait(esp_reset_reason() == ESP_RST_POWERON && millis() < 30000UL ? 60 : 12)) return;   // 3초 : 이미 켜져 있거나(재부팅 뒤) 자동 부팅하는 판. ★v9.9-9 : 전원을 막 넣었을 때는 15초까지 기다린다 — 스스로 켜지는 중인 모뎀에 ON_OFF 를 길게 누르면 도로 꺼진다
    for (int k = 0; k < 2 && !modemOn(); k++) {         // 켜기 펄스 최대 2번
      Serial.println("[MDM] ON_OFF 5초 펄스"); modemKey(5000);
      if (modemWait(60)) return;                        // 부팅 최대 15초
    }
  } else {
    at("AT#SHDN", 3000);                                // 정상 종료 (모듈 내부 저장영역 보호)
    for (int i = 0; i < 50 && modemOn(); i++) { serviceCritical(); delay(100); }
    if (modemOn()) { Serial.println("[MDM] AT#SHDN 으로 안 꺼짐 → ON_OFF 3초"); modemKey(3000); for (int i = 0; i < 50 && modemOn(); i++) { serviceCritical(); delay(100); } }
  }
}
// ── 서버 인증서 검증 준비 ─────────────────────────────────────────────────
//  루트 인증서를 모뎀 비휘발성 영역(프로필 1)에 한 번 써 넣고, 검증을 켤 수 있는지 알려 준다.
//  · TLS_VERIFY 0        → 아무것도 하지 않고 false (검증 끔). 관제에 tlsVerify:false 로 보고된다.
//  · 인증서가 비어 있으면 → 경고만 찍고 false. **몰래 검증이 꺼지는 일이 없게** 로그와 보고를 남긴다.
//  · 이미 저장돼 있으면   → 다시 쓰지 않는다 (쓰기 수명 보호, 부팅 시간 절약).
bool tls_verify_on = false;
bool tlsSetup() {
#if TLS_VERIFY
  const char* pem = ROOT_CA_PEM;
  size_t n = strlen(pem);
  if (n < 64) {
    Serial.println("[SSL] ★경고: TLS_VERIFY=1 인데 ROOT_CA_PEM 이 비어 있다 → 검증 없이 진행(관제에 tlsVerify:false 로 보고)");
    tls_verify_on = false; return false;
  }
  if (at("AT#SSLSECDATA=1,2,1").indexOf("-----BEGIN") >= 0) {   // 이미 저장돼 있음
    Serial.println("[SSL] 루트 인증서 이미 저장됨 → 검증 사용");
    tls_verify_on = true; return true;
  }
  MODEM.printf("AT#SSLSECDATA=1,1,1,%u\r", (unsigned)n);
  uint32_t t0 = millis(); bool prompt = false;
  while (millis() - t0 < 5000) { serviceCritical(); if (MODEM.available() && MODEM.read() == '>') { prompt = true; break; } }
  if (!prompt) { Serial.println("[SSL] ★인증서 저장 프롬프트 없음 → 검증 없이 진행"); tls_verify_on = false; return false; }
  MODEM.print(pem); MODEM.write((uint8_t)0x1A);                  // 본문 그대로 보내고 Ctrl-Z 로 마감
  bool ok = at("", 10000).indexOf("OK") >= 0;
  Serial.println(ok ? "[SSL] 인증서 저장 OK → 검증 사용" : "[SSL] ★인증서 저장 실패 → 검증 없이 진행");
  tls_verify_on = ok; return ok;
#else
  tls_verify_on = false; return false;
#endif
}

bool modemBoot() {
  MODEM.setRxBufferSize(4096);   // ★기본 256바이트면 115200bps 에서 22ms 만에 넘친다 — 통신 중 다른 일(비상등 해제 등)을 하는 사이 응답이 잘렸음
  diagCode = 1;
  MODEM.begin(115200, SERIAL_8N1, PIN_M_RX, PIN_M_TX); modemPower(true);
  for (int i = 0; i < 40; i++) { serviceCritical(); if (atOk("AT", 1000)) break; delay(500); if (i == 39) { Serial.println("[MDM] AT 무응답"); return false; } }
  diagCode = 2;
  atOk("ATE0"); atOk("AT&K0"); at("AT+CMEE=2");   // &K0: 하드웨어 흐름제어 끔 (RTS0 미연결)
  { String r_ = at("AT+CGSN"); int e_ = r_.indexOf('\r'); mdm.imei = (e_ > 0 ? r_.substring(0, e_) : r_); mdm.imei.trim(); }   // at() 이 trim 하므로 첫 줄 = IMEI
  atOk("AT#SIMDET=1");   // 유심 감지 스위치 무시하고 '꽂힘'으로 강제 (벤치테스트에서 필요했음)
  for (int i = 0; i < 30; i++) { serviceCritical(); if (at("AT+CPIN?").indexOf("READY") >= 0) break; delay(1000); if (i == 29) { Serial.println("SIM 없음"); return false; } }
  diagCode = 3;
  if (strlen(APN)) atOk(String("AT+CGDCONT=1,\"IP\",\"") + APN + "\"");   // ★APN 을 비워 두면 건드리지 않는다 = 유심·망이 주는 기본 APN 사용 (로밍 IoT 유심)
  at("AT+CGDCONT?");   // 지금 쓰는 APN 을 로그에 남긴다
  for (int i = 0; i < 120; i++) { serviceCritical(); String r = at("AT+CEREG?"); if (r.indexOf(",1") >= 0 || r.indexOf(",5") >= 0) { mdm.net = true; break; } delay(1000); }
  if (!mdm.net) { Serial.println("[MDM] 아직 통신망을 못 찾음 (" + at("AT+CEREG?") + " / " + at("AT+CSQ") + ")"); return false; }
  diagCode = 4;
  if (at("AT#SGACT?").indexOf("#SGACT: 1,1") < 0) atOk("AT#SGACT=1,1", 30000);
  at("AT#SSLH=1", 3000);   // ★[최종검수] ESP32 만 재시작(reboot 명령·힙부족)하면 모뎀 쪽 SSL 소켓이 열린 채 남아 첫 SSLD 가 ERROR → 3분 뒤에야 복구됐다. 없으면 ERROR 가 나고 무시된다
  // SSL 프로필 1 : TLS1.2. 인증서 검증 여부는 config.h 의 TLS_VERIFY 로 정한다.
  //   ★authmode 0 = 서버 인증서를 검사하지 않음 → 중간자가 관제 서버 행세를 하면 명령을 위조할 수 있다.
  //     파일럿에서는 허용하되, 고객 차량에 다는 순간부터는 TLS_VERIFY 1 이어야 한다(config.h 절차 참고).
  atOk("AT#SSLEN=1,1");
  atOk(tlsSetup() ? "AT#SSLSECCFG=1,0,1" : "AT#SSLSECCFG=1,0,0");
  atOk("AT#SSLCFG=1,1,1000,90,100,50,0,0,0,0"); atOk("AT#SSLSECCFG2=1,3");
#if MODEM_EDRX
  at("AT+CEDRXS=1,4,\"0010\"");    // eDRX 20.48초 (3GPP 24.008 표 — "0101" 은 81.92초였다, 재검수) — 수신 대기 전류 절감 (망이 지원할 때만 적용됨)
#else
  at("AT+CEDRXS=0");                  // ★v9.9-9 : 끄기로 했으면 모뎀에 저장돼 있던 eDRX 설정도 확실히 지운다
#endif
  sslHost = "";
  return true;
}
// #SSLRECV 전용 수신 : 헤더의 길이만큼 정확히 읽는다.
//  ★ at() 으로 읽으면 본문에 들어 있는 "OK"(예: "HTTP/1.1 200 OK")에서 끊겨 응답이 잘린다 → 로그인 토큰·명령 파싱 실패
// ★v9.9-16 : 받기(#SSLRECV) 를 느린 통신에 맞게 고쳤다.
//   모뎀은 받을 데이터가 없으면 '기본 대기시간(10초)' 을 다 채운 뒤에야 답한다. 그런데 예전 코드는 3초만 기다리고 다음 명령을 보냈다.
//   → 서버 응답이 3초 안에 오면 문제없지만, 신호가 약해 3초를 넘기면 앞 명령이 끝나기 전에 새 명령이 끼어들어 줄줄이 ERROR 가 나고
//     '응답 없음(-4)' 으로 끝났다 (실측 11/13 16:30 : 로그인은 됐는데 바로 다음 전송이 5초 만에 -4).
//   이제 명령에 대기시간(2초)을 적어 보내고, 모뎀이 답할 때까지 기다린 뒤에만 다음 명령을 보낸다.
//   대기시간을 못 알아듣는 모뎀이면(바로 ERROR) 예전 형식으로 바꾸되 12초까지 기다린다.
int sslRecv(String& out, uint32_t ms) {
  static bool toForm = true, toProven = false;   // toProven = 대기시간 형식으로 정상 답을 받은 적이 있다(그 뒤로는 예전 형식으로 안 바꾼다)
  while (MODEM.available()) MODEM.read();
  MODEM.print(toForm ? "AT#SSLRECV=1,1000,20\r" : "AT#SSLRECV=1,1000\r");
  uint32_t wait = toForm ? (ms < 3000UL ? 3000UL : ms) : 12000UL;
  String hdr; hdr.reserve(64); uint32_t t = millis(); int n = -1; bool haveHdr = false;
  while (millis() - t < wait && !haveHdr) {
    serviceCritical();
    while (MODEM.available()) {
      char c = MODEM.read(); if (hdr.length() < 512) hdr += c;
      if (c == '\n') {
        int i = hdr.indexOf("#SSLRECV: ");
        if (i >= 0) { n = hdr.substring(i + 10).toInt(); haveHdr = true; if (toForm) toProven = true; break; }
        if (hdr.indexOf("ERROR") >= 0) {
          hdr.trim();
          if (toForm && !toProven && millis() - t < 400UL) { toForm = false; Serial.println("[SSL] 받기 대기시간 지정을 받지 않음 → 기본 형식(12초 대기) 사용 : " + hdr); return 0; }
          Serial.println("[SSL] 받기 오류 : " + hdr.substring(0, 80)); return -1;
        }
        hdr = "";
      }
    }
  }
  if (!haveHdr) return -1;          // 모뎀이 답을 안 함
  if (n < 0) return n;
  if (n > 1024) n = 1024;
  if (n > 0) {
    static char buf[1025]; MODEM.setTimeout(ms);
    int got = MODEM.readBytes(buf, n); buf[got] = 0; out += buf;
    MODEM.setTimeout(1000);   // 기본값 복원
    if (got != n) { Serial.printf("[SSL] 본문이 잘림 (%d/%d) → 실패 처리\n", got, n); return -3; }
  }
  t = millis(); String tail; tail.reserve(32);                    // 뒤따라오는 TIMEOUT / DISCONNECTED / OK 정리
  while (millis() - t < 1500) { serviceCritical(); while (MODEM.available()) { char c = MODEM.read(); if (tail.length() < 256) tail += c; } if (tail.indexOf("OK") >= 0 || tail.indexOf("ERROR") >= 0) break; }
  if (n == 0 && tail.indexOf("DISCONNECTED") >= 0) return -2;     // 상대가 접속을 끊었다
  return n;
}
String dechunk(const String& b) {                                  // Transfer-Encoding: chunked 풀기 (안 되면 원본 그대로)
  String o; int i = 0;
  while (i < (int)b.length()) {
    int e = b.indexOf("\r\n", i); if (e < 0) break;
    long len = strtol(b.substring(i, e).c_str(), nullptr, 16);
    if (len <= 0) break;
    o += b.substring(e + 2, e + 2 + len); i = e + 2 + len + 2;
  }
  return o.length() ? o : b;
}
// HTTPS 요청 (원시 HTTP over SSL 소켓). 응답 상태코드 리턴, body 는 out 에.
void sslClose() { if (sslHost.length()) { atOk("AT#SSLH=1", 3000); sslHost = ""; } }
// ★v9.9-13 : 서버 접속이 안 될 때, 모뎀을 껐다 켜기 전에 '데이터 통로(PDP)' 부터 다시 연다.
//   실측(11/13) : 망에는 붙어 있는데 접속만 계속 실패(SSL generic error)하다가 3분 뒤 모뎀을 껐다 켜야 풀렸다 → 75분 중 48분이 무보고.
//   통로가 닫혀 있으면 다시 열고, 열려 있다는데도 두 번 연속 안 되면 닫았다 다시 연다. 8초에 한 번까지만 시도한다.
uint8_t net_fail_n = 0; uint32_t t_net_rep = 0; uint32_t net_rep_cnt = 0;
bool netRepair() {
  if (t_net_rep && millis() - t_net_rep < 8000UL) return false;
  t_net_rep = millis() | 1;
  String r = at("AT+CEREG?"); bool reg = r.indexOf(",1") >= 0 || r.indexOf(",5") >= 0;
  if (!reg) { Serial.println("[NET] 통신망에 안 붙어 있음 (" + r + ")"); return false; }
  atOk("AT#SSLH=1", 3000);
  bool act_ = at("AT#SGACT?").indexOf("#SGACT: 1,1") >= 0;
  if (act_ && net_fail_n >= 2) { Serial.println("[NET] 데이터 통로를 닫았다 다시 엶"); atOk("AT#SGACT=1,0", 10000); act_ = false; }
  if (!act_) { Serial.println("[NET] 데이터 통로가 닫혀 있음 → 다시 엶"); if (!atOk("AT#SGACT=1,1", 30000)) return false; net_fail_n = 0; }
  net_rep_cnt++;
  return true;
}
// ★v9.9-15 : 보안 접속(TLS) 을 여는 데 주는 시간을 60초로 늘린다.
//   실측(11/13 16:26, 신호 5~6) : 망에 붙고 IP 까지 받았는데 접속만 24초 만에 'SSL generic error' 로 실패했다.
//   신호가 약하면 Cat.M1 은 같은 데이터를 여러 번 되풀이해 보내느라 느려져서, 인증서를 주고받는 데 기본 시간으로는 모자란다.
//   시간 지정(마지막 칸, 0.1초 단위)을 모르는 모뎀이면 바로 ERROR 가 오므로 그때는 예전 형식으로 되돌아간다.
bool sslDial(const char* host) {
  static bool withTo = true;
  if (withTo) {
    uint32_t t0 = millis();
    String r = at(String("AT#SSLD=1,443,\"") + host + "\",0,1,600", 75000);
    if (r.indexOf("OK") >= 0 && r.indexOf("ERROR") < 0) return true;
    if (!(millis() - t0 < 1500UL && r.indexOf("ERROR") >= 0)) return false;     // 시간을 다 쓰고 실패한 것 = 진짜 실패
    withTo = false; Serial.println("[SSL] 이 모뎀은 접속 시간 지정을 받지 않음 → 기본 형식 사용");
  }
  return atOk(String("AT#SSLD=1,443,\"") + host + "\",0,1", 40000);
}
String httpsExtraHdr;
int https(const char* host, const char* method, const String& path, const String& body, const String& bearer, String& out) {
  out = ""; out.reserve(2048);   // 1KB 씩 늘리며 8KB 까지 커지면 힙이 잘게 쪼개진다 → 미리 잡아 둠
  struct NetGuard { NetGuard() { net_busy = true; } ~NetGuard() { net_busy = false; } } _ng;   // 통신 중에는 이벤트를 바로 보내지 않고 큐에 넣는다(재귀 방지)
  // ★소켓 재사용 : 같은 서버로 연달아 보낼 때는 TLS 손잡기를 다시 하지 않는다 (요청마다 새로 하면 한 번에 5~8KB, 월 수 GB)
  bool reuse = (sslHost == host) && (millis() - sslSince < SSL_KEEP_SEC * 1000UL);
  if (!reuse) {
    sslClose();
    if (!sslDial(host)) {
      if (net_fail_n < 250) net_fail_n++;
      if (!(netRepair() && sslDial(host))) { sslHost = ""; return -1; }   // 통로를 고친 뒤 한 번 더
    }
    net_fail_n = 0;
    sslHost = host; sslSince = millis();
  }
  String req = String(method) + " " + path + " HTTP/1.1\r\nHost: " + host + "\r\nConnection: keep-alive\r\nContent-Type: application/json\r\n";
  if (bearer.length()) req += "Authorization: Bearer " + bearer + "\r\n";
  if (httpsExtraHdr.length()) req += httpsExtraHdr;            // ★v9.9-23 : 조각 받기(Range) 같은 덧붙임 머리줄
  req += "Content-Length: " + String((int)body.length()) + "\r\n\r\n" + body;
  for (int off = 0; off < (int)req.length(); off += 900) {          // #SSLSEND 프롬프트 모드, 900바이트씩
    serviceCritical();
    String chunk = req.substring(off, off + 900);
    while (MODEM.available()) MODEM.read(); MODEM.print("AT#SSLSEND=1\r");
    uint32_t t = millis(); String r; while (millis() - t < 3000) { serviceCritical(); while (MODEM.available()) { char c = MODEM.read(); if (r.length() < 1024) r += c; } if (r.indexOf('>') >= 0) break; }
    if (r.indexOf('>') < 0) { sslClose(); return (reuse ? https(host, method, path, body, bearer, out) : -2); }   // 재사용 중이면 새 소켓으로 한 번 더
    MODEM.print(chunk); MODEM.write((uint8_t)0x1A);
    r = ""; t = millis(); while (millis() - t < 20000) { serviceCritical(); while (MODEM.available()) { char c = MODEM.read(); if (r.length() < 1024) r += c; } if (r.indexOf("OK") >= 0 || r.indexOf("ERROR") >= 0) break; }   // ★v9.9-16 : 8초 → 20초
    if (r.indexOf("OK") < 0) { sslClose(); return (reuse ? https(host, method, path, body, bearer, out) : -3); }
  }
  // 수신 : 데이터가 올 때까지 #SSLRECV 반복
  uint32_t t0 = millis(); int empty = 0; bool too_big = false;
  while (millis() - t0 < 45000) {                                    // ★v9.9-16 : 응답을 기다리는 시간 20초 → 45초 (약한 신호)
    serviceCritical();
    if (out.length() > 8000) { too_big = true; break; }               // 너무 크면 잘라 쓰지 말고 실패 처리
    int got = sslRecv(out, 3000);
    if (got == -2 || got == -3) { sslClose(); break; }   // 상대가 끊었거나 본문이 잘림 → 소켓을 버린다 (남은 바이트가 다음 응답에 섞이지 않게)
    if (got < 0) { if (++empty > 6) break; delay(300); continue; }
    if (got == 0) { if (++empty > (out.length() ? 3 : 20)) break; delay(300); continue; }
    empty = 0;
    int hs_ = out.indexOf("\r\n\r\n");
    if (hs_ > 0) {
      int hb = out.indexOf("Content-Length: "); if (hb < 0) hb = out.indexOf("content-length: ");
      if (hb >= 0) { int cl = out.substring(hb + 16, out.indexOf("\r\n", hb)).toInt(); if ((int)out.length() - (hs_ + 4) >= cl) break; }
      else if (out.endsWith("0\r\n\r\n")) break;                   // chunked 끝
    }
  }
  bool closed = out.indexOf("Connection: close") > 0 || out.indexOf("connection: close") > 0;
  int code = out.startsWith("HTTP/1.1 ") ? out.substring(9, 12).toInt() : -4;
  if (closed || code < 0) sslClose(); else sslSince = millis();   // 서버가 끊자고 하거나 응답이 이상하면 소켓을 닫는다
  int hs = out.indexOf("\r\n\r\n");
  if (hs > 0) { bool ch = out.substring(0, hs).indexOf("chunked") > 0; out = out.substring(hs + 4); if (ch) out = dechunk(out); }
  if (too_big) { Serial.println("[HTTPS] 응답이 너무 큼 → 실패 처리"); sslClose(); return -5; }
  { int q_ = path.indexOf('?'); String p_ = (q_ >= 0 ? path.substring(0, q_) : path).substring(0, 60);   // 주소의 ? 뒤(키)는 로그에 남기지 않는다
    Serial.printf("[HTTPS] %s %s -> %d (%d bytes)\n", method, p_.c_str(), code, out.length()); }
  return code;
}

// =====================================================================
//  Firebase : 로그인 + Firestore commit / runQuery
// =====================================================================
#define FS_HOST "firestore.googleapis.com"
String docPath(const String& rel) { return String("projects/" FB_PROJECT "/databases/(default)/documents/") + rel; }
static uint32_t fb_next = 0, fb_backoff = 0;
void fbResetBackoff() { fb_next = 0; fb_backoff = 0; }   // 모뎀을 다시 켠 뒤에는 바로 로그인 시도
bool fbLogin() {
  uint32_t &t_next = fb_next, &backoff = fb_backoff;
  if (backoff && (int32_t)(millis() - t_next) < 0) return false;          // 실패가 이어지면 5초 → 10 → 20 … 최대 10분 간격으로만 재시도
  String out; String body = String("{\"email\":\"") + DEV_EMAIL + "\",\"password\":\"" + DEV_PASSWORD + "\",\"returnSecureToken\":true}";
  int c = https("identitytoolkit.googleapis.com", "POST", String("/v1/accounts:signInWithPassword?key=") + FB_API_KEY, body, "", out);
  String tok; { int i = out.indexOf("\"idToken\""); int q1 = i < 0 ? -1 : out.indexOf('"', i + 9); int q2 = q1 < 0 ? -1 : out.indexOf('"', q1 + 1); if (q1 >= 0 && q2 > q1) tok = out.substring(q1 + 1, q2); }
  if (c == 200 && tok.length() > 100) {                                   // ★성공했을 때만 갈아끼운다
    fb.idToken = tok; fb.ok = true; fb.t_token = millis(); fb.fails = 0; backoff = 0;
  } else {
    if (c == 400 || c == 401 || c == 403) fb.idToken = "";                // 계정·키 자체가 거부된 경우에만 버린다
    fb.ok = false;                                                        // 통신 실패면 기존 토큰은 남겨 둔다 (아직 유효할 수 있음)
    backoff = backoff ? (backoff < 600000UL ? backoff * 2 : 600000UL) : 5000UL; t_next = millis() + backoff;
  }
  Serial.printf("[FB] login %s\n", fb.ok ? "OK" : "FAIL"); return fb.ok;
}
uint32_t srv_next = 0, srv_backoff = 0;
void srvThrottle(int code) {   // 429(너무 잦음)·5xx(서버 오류) 면 점점 늦춰서 재시도
  if (code == 429 || code == 403 || (code >= 500 && code < 600)) {   // ★[최종검수] 403(규칙이 거부) 도 — 안 쉬면 전 차량이 3초마다 거부당하는 요청을 반복한다
    srv_backoff = srv_backoff ? (srv_backoff < 300000UL ? srv_backoff * 2 : 300000UL) : 5000UL;
    srv_next = millis() + srv_backoff;
    Serial.printf("[FB] 서버 %d → %lu초 쉼\n", code, (unsigned long)(srv_backoff / 1000));
  } else if (code == 200) { srv_backoff = 0; }
}
bool srvBusy() { return srv_backoff && (int32_t)(millis() - srv_next) < 0; }
bool fbCommit(const String& writesJson) {
  if (srvBusy()) return false;
  if (!fb.ok || millis() - fb.t_token > 50UL * 60000UL) if (!fbLogin()) return false;
  String out; int c = https(FS_HOST, "POST", "/v1/projects/" FB_PROJECT "/databases/(default)/documents:commit", "{\"writes\":[" + writesJson + "]}", fb.idToken, out);
  srvThrottle(c);
  if (c == 401) { fb.ok = false; }
  if (c != 200) { if (++fb.fails > 5) { fb.ok = false; fb.fails = 0; } return false; }
  fb.fails = 0; return true;
}
String maskKeys;   // 필드를 만들 때마다 키 이름을 여기에 모아 둔다 (JSON 을 다시 파싱하지 않음 → 값에 따옴표·중괄호가 있어도 안전)
void keyAdd(const char* k) { maskKeys += "\""; maskKeys += k; maskKeys += "\","; }
String maskTake() { String m = maskKeys; maskKeys = ""; if (m.endsWith(",")) m.remove(m.length() - 1); return m; }
String qs(const String& s) { String o = s; o.replace("\\", "\\\\"); o.replace("\"", "\\\""); return "\"" + o + "\""; }
String fS(const char* k, const String& v) { keyAdd(k); return String("\"") + k + "\":{\"stringValue\":" + qs(v) + "},"; }
String fD(const char* k, float v, int d = 2) { keyAdd(k); if (!isfinite(v)) v = 0;   // NaN 하나가 커밋 전체를 깨뜨리지 않게
  return String("\"") + k + "\":{\"doubleValue\":" + String(v, d) + "},"; }
String fP(const char* k, double v) { keyAdd(k); if (!isfinite(v)) v = 0;   // ★v9.9-6 : 좌표 전용 — double 그대로 소수 7자리(약 1cm)
  return String("\"") + k + "\":{\"doubleValue\":" + String(v, 7) + "},"; }
String fI(const char* k, long v) { keyAdd(k); return String("\"") + k + "\":{\"integerValue\":\"" + String(v) + "\"},"; }
String fB(const char* k, bool v) { keyAdd(k); return String("\"") + k + "\":{\"booleanValue\":" + (v ? "true" : "false") + "},"; }
// full=false 면 잘 변하지 않는 진단 항목(펌웨어 버전·감시타이머·센서 정상 여부 등)을 빼고 보낸다.
// 주차 중 1분마다 보내는 보고에서 이 항목들이 전체의 1/4 가량을 차지해, 한 달 통신량이 크게 줄어든다.
String devFields(bool full = true) {
  String s = fS("status", "online") + fI("sats", gps.sat);
  if (full) s += fS("fw", FW_VER) + fS("ota", act.ota) + fS("rst", g_rst) + fI("bootSeq", bootSeq);
  // ★위치가 '위성' 에서 나온 것인지 '추측항법' 에서 나온 것인지 구분해서 알린다.
  //   지하주차장에서는 추측항법 값이라 오차가 점점 커진다 — 관제가 그걸 알아야 한다.
  const char* src = !gps.fix ? "none" : gps_wifi ? "wifi" : gps_est ? "dr" : (dr.fixType == 1 ? "dr" : (dr.fixType == 4 ? "gnss+dr" : "gnss"));
  s += fS("gsrc", src) + fS("env", meas.envStr()) + fS("ctx", meas.ctxStr()) + fB("inPark", meas.inPark);   // ★v9.9 : 실외 / 실내 확인중 / 주차장 / 터널·지하차도
  if (dr.have) {
    s += fB("indoor", inStruct) + fD("posAcc", dr.hacc, 1);
    if (inStruct) s += fI("indoorSec", (millis() - t_struct) / 1000) + fP("inLat", structLat) + fP("inLng", structLon);
  }
  if (gps.fix) s += fP("lat", gps.lat) + fP("lng", gps.lon);
  s += fD("heading", meas.heading, 0) + fD("yaw", yawF, 1);   // ★v9.9 : 방위는 위성이 없어도(자이로 적분) 보낸다 — 관제 원기둥이 주차장 안 회전을 그린다
  s += fS("mstate", mstate) + fI("mstateSec", (millis() - t_mstate) / 1000);
  s += fD("speed", gps.fix ? gps.spd : 0, 1) + fD("shock", imu.peak, 2) + fB("impact", imu.peak > (shock_drive ? SHOCK_G_DRIVE : SHOCK_G))   /* ★사건 기록과 같은 문턱을 쓴다 */ + fB("over", over) + fB("moving", moving);
  bool envFr = envFresh();
  if (env.ok) { s += fB("envFresh", envFr); if (envFr) { s += fD("temp", env.t, 1);
      // ★v9.9 정밀 측정값 : 고도(입구 기준, cm 단위까지) ± 추정 오차, 수직속도, 층(주차장 안에서만 1F 가 아닌 값), 판정 신뢰도
      s += fD("alt", meas.alt, 2) + fD("altErr", meas.altErr, 2) + fD("vz", meas.vz, 2) + fD("floor", meas.floorCode, 1) + fI("floorConf", meas.floorConf);
      // ★주행 고도·경사 : 층과 따로 보낸다. 실외 언덕은 층이 아니라 여기로 나온다 (출발점 대비 높이 m, 경사 %, 위성 해발 m)
      s += fD("roadAlt", meas.roadAlt, 1) + fD("grade", meas.grade, 1); if (isfinite(meas.elev)) s += fD("elev", meas.elev, 0);
      if (meas.ctx == caro::CTX_CAND || meas.ctx == caro::CTX_PARK) {
        // 주차장 안 위치 : 입구 기준 동·북(m), 누적 회전, 주행 거리 + 1초 간격 궤적(지난 보고 뒤 새로 쌓인 점)
        s += fI("psess", (long)((bootSeq % 100000UL) * 1000UL + (meas.session % 1000))) + fI("inSec", meas.inSec) + fD("pathM", meas.pathM, 0) + fD("turn", meas.turnDeg, 0) + fB("lift", meas.lift)
           + fB("relOk", meas.relValid) + fD("relE", meas.relE, 1) + fD("relN", meas.relN, 1);
        if (meas.entValid) s += fD("entLat", meas.entLat, 6) + fD("entLng", meas.entLon, 6);
        static char tb[720]; if (meas.trackTake(tb, sizeof tb) > 0) s += fS("ptrk", tb);
      } else if (meas.trackPending() > 0) {   // ★v9.9-13 : 지하에서 못 보낸 궤적 — 나온 뒤에 이어서 보낸다 (관제가 psess 로 그 주차장 것임을 안다)
        static char tb2[720]; if (meas.trackTake(tb2, sizeof tb2) > 0) s += fI("psess", (long)((bootSeq % 100000UL) * 1000UL + (meas.session % 1000))) + fB("ptrkLate", true) + fS("ptrk", tb2);
      } } }   // 굳은 값은 아예 안 보낸다 (관제가 옛 층을 현재 층으로 믿지 않게)
  s += fB("fix", gps.fix) + fI("posAgeSec", gps.t_fix ? (millis() - gps.t_fix) / 1000 : 9999)
     + fD("vbat", pw.vbat, 2) + fB("acc", pw.acc) + fB("in1", pw.in1) + fB("in2", pw.in2) + fI("csq", mdm.csq) + fI("netRepair", net_rep_cnt) + fI("gfix", dr.fixType) + fI("gWd", gwd.resets) + fI("rtPend", rtPending());
  s += fB("park", park) + fB("immob", act.immob) + fB("hazard", act.hazard) + fB("hazUnknown", haz_unknown) + fB("doorOpen", pw.in1)
     + fI("accOffSec", pw.acc ? 0 : (millis() - act.t_acc_off) / 1000);
  if (full) {   // 잘 안 변하는 진단 항목 — 10번에 1번만
    // 추측항법 상태 : 융합이 돌고 있는지, 장착방향 학습이 끝났는지 (설치 직후 확인용)
    s += fB("drOk", dr.have) + fI("drMode", dr.fusion) + fI("drAlign", dr.align) + fB("drAutoAlign", dr.autoAlg) + fB("gFusion", gpsFusionOn) + fB("gFusionAuto", gpsFusionAutoOff) + fI("gSky", skyLast) + fB("gWeak", gpsWeakSky) + fI("wfN", wmap.n) + fI("wfSeen", wf_seenN) + (gps_wifi ? fD("wfAcc", wf_acc, 0) + fI("wfUsed", wf_used) : String(""))
       + fI("gAgc", gAgc) + fI("gAnt", gAnt) + fI("gJam", gJam) + fI("gCfg", gGnssCfg) + fB("gDiff", gDiff) + (otaStat.length() ? fS("ota", otaStat) : String("")) + fB("gaOn", ga_on) + fI("gaN", gf_n) + fI("gaRel", (long)ga_relN) + fI("gaWhy", ga_relWhy) + fI("gaFix", (long)ga_fixN) + fD("gaD", (ga_on && ga_ehas) ? gpsDistM(ga_lat, ga_lon, ga_elat, ga_elon) : 0.0, 1) + fI("gNoise", gNoise);
    // ★설치 진단 : ACC·입력 선을 '실제로 몇 V 로 보고 있는지' 를 같이 보낸다.
    //   불리언(acc/in1/in2)만 보내면 "ACC 선을 안 물렸다"와 "그냥 주차 중"이 관제에서 똑같이 보인다.
    //   문 스위치도 "선이 안 물렸다"와 "문이 닫혀 있다"가 구분되지 않아, 차에 가 보기 전에는 오설치를 알 수 없었다.
    //   ACC 정상 배선 = 시동 시 12~14.4V / 미배선 = 항상 0V,  입력 12V 인가식 = 0 또는 12V / 접지식(점퍼) = 0 또는 약 11V
    s += fD("vacc", pw.vacc, 2) + fD("vin1", pw.vin1, 2) + fD("vin2", pw.vin2, 2) + fI("accSeenSec", acc_seen ? (millis() - acc_seen) / 1000 : -1);
    s += fI("inMode", in_pull[0] | (in_pull[1] << 1)) + fD("vcal", vcal, 3) + fB("wdt", wdt_ok) + fB("nvs", act.nvs) + fB("tlsVerify", tls_verify_on) + fB("immobSaveFail", immob_nvs_fail) + fB("imuOk", imu.ok) + fB("envOk", env.ok)
       + fI("heap", ESP.getFreeHeap()) + fB("groundSet", env.groundSet) + fD("floorH", meas.cfg.floorH, 2) + fI("floorMap", meas.mapN) + fD("floorMargin", meas.floorMargin, 2) + fD("airTemp", meas.tempAir, 1) + fI("uptime", (millis() - t_boot) / 1000);
    if (strlen(CAR_ID)) s += fS("carId", CAR_ID); if (strlen(CAR_NAME)) s += fS("carName", CAR_NAME);
  }
  return s;
}
String wUpdate(const String& rel, const String& fields) { String f = fields; if (f.endsWith(",")) f.remove(f.length() - 1);
  return "{\"update\":{\"name\":\"" + docPath(rel) + "\",\"fields\":{" + f + "}},\"updateMask\":{\"fieldPaths\":[" + maskTake() + "]}}"; }
String wTransform(const String& rel, const char* field) { return "{\"transform\":{\"document\":\"" + docPath(rel) + "\",\"fieldTransforms\":[{\"fieldPath\":\"" + field + "\",\"setToServerValue\":\"REQUEST_TIME\"}]}}"; }
String wCreate(const String& rel, const String& fields) { String f = fields; if (f.endsWith(",")) f.remove(f.length() - 1); maskTake(); return "{\"update\":{\"name\":\"" + docPath(rel) + "\",\"fields\":{" + f + "}}}"; }   // 문서 id 가 우연히 겹쳐도 커밋 전체가 실패하지 않게 (덮어쓰기 허용)
uint32_t idSeq = 0;
String newId() { return String((unsigned long)bootSeq) + "-" + String((unsigned long)(millis())) + "-" + String((unsigned long)(++idSeq)) + "-" + mdm.imei.substring(mdm.imei.length() > 5 ? mdm.imei.length() - 5 : 0); }

bool reportDevice(bool withTelemetry) {
  String dev = String("devices/") + DEV_ID;
  static int fullEvery = 0;
  bool full = (fullEvery++ % 10 == 0) || withTelemetry;      // 10번에 1번(과 telemetry 기록할 때) 만 전체 항목
  static char rb[900]; bool haveRt = withTelemetry && rtTake(rb, sizeof rb) > 0;   // ★v9.9-17 : 이동 경로(최대 40점) — 기록 문서와 기기 문서 양쪽에 싣는다
  String w = wUpdate(dev, devFields(full) + (haveRt ? fS("rt", rb) : String(""))) + "," + wTransform(dev, "lastSeen");
  if (withTelemetry) { String tp = dev + "/telemetry/" + newId();
    String tf = fS("mstate", mstate) + fI("sats", gps.sat) + fI("gfix", dr.fixType) + fD("hacc", dr.hacc, 1) + (haveRt ? fS("rt", rb) : String("")) + fD("speed", gps.fix ? gps.spd : 0, 1) + fD("heading", gps.hdg, 0) + fD("shock", imu.peak, 2) + fD("vbat", pw.vbat, 2) + fB("moving", moving);
    if (gps.fix) tf += fP("lat", gps.lat) + fP("lng", gps.lon); if (env.groundSet) tf += fD("alt", meas.alt, 2) + fD("floor", meas.floorCode, 1) + fS("ctx", meas.ctxStr()) + fD("roadAlt", meas.roadAlt, 1) + fD("grade", meas.grade, 1);
    if (meas.inPark) tf += fI("psess", (long)((bootSeq % 100000UL) * 1000UL + (meas.session % 1000))) + fD("relE", meas.relE, 1) + fD("relN", meas.relN, 1) + fB("relOk", meas.relValid);
    w += "," + wCreate(tp, tf) + "," + wTransform(tp, "ts"); }
  bool ok = fbCommit(w); if (ok) { ota_rep_ok = true; meas.trackAck(); if (withTelemetry) rtAck(); t_last_tel = millis(); imu.peak = 0; led(1); delay(30); led(0); digitalWrite(PIN_LED2, park ? LOW : HIGH); } else digitalWrite(PIN_LED2, LOW);
  return ok;
}
bool sendEvent(const char* ev, const String& extra = "", bool liveGeo = true) {
  String ep = String("devices/") + DEV_ID + "/events/" + newId();
  String f = fS("event", ev) + extra;
  if (liveGeo) {   // 지금 생긴 이벤트 → 현재 위치·속도
    f += fD("speed", gps.fix ? gps.spd : 0, 1) + fB("moving", moving) + fD("shock", imu.peak, 2) + fD("heading", gps.hdg, 0);
    if (gps.fix) f += fP("lat", gps.lat) + fP("lng", gps.lon);
    if (env.groundSet) f += fD("alt", meas.alt, 2) + fD("floor", meas.floorCode, 1);
  }
  return fbCommit(wCreate(ep, f) + "," + wTransform(ep, "ts"));
}

// 비상등 : 차량 스위치 방식에 맞춰 동작 (config.h HAZARD_MOMENTARY)
//   1 = 누름식(최신 차량 기본, 누를 때마다 켜짐/꺼짐이 바뀜) → 0.4초 눌러 켜고, 30초 뒤 다시 0.4초 눌러 끔
//   0 = 고정식(스위치가 눌린 채 걸리는 옛 방식)            → 30초 동안 접점을 붙여 둠
bool hazardOn() {
  // ★실제로 켜져 있는지 모르는 상태(haz_unknown)에서 누르면 오히려 꺼 버리고, 30초 뒤 자동 해제가 다시 켠다.
  //   그러면 비상등이 밤새 깜빡이는데 관제에는 '꺼짐' 으로 보인다 → 그 상태에서는 아예 켜지 않고 거절한다.
  //   (운전자가 손으로 켜 두고 내린 경우, 정전 후 재부팅한 경우, 기록 없이 해제를 누른 경우에 이 상태가 된다)
#if HAZARD_MOMENTARY
  if (haz_unknown) { Serial.println("[HAZ] 실제 상태를 몰라 켜지 않음 — 먼저 눈으로 확인 필요"); return false; }
  if (!act.hazard) pulse(PIN_EMER, RELAY_PULSE_MS);          // 이미 켜져 있으면 또 누르지 않음(끄지 않도록)
#else
  relay(PIN_EMER, true);
#endif
  act.hazard = true; act.hazard_until = millis() + HAZARD_ON_SEC * 1000UL; hazPersist(true); queueEvent("hazard_on");
  return true;
}
void hazardOffStart() {   // 통신 중 자동 해제용 : 접점을 붙여만 놓고 상태 정리 (떼는 것은 pulseEnd)
#if HAZARD_MOMENTARY
  if (!act.hazard) return;
  pulseStart(PIN_EMER, RELAY_PULSE_MS);
#else
  relay(PIN_EMER, false);
#endif
  act.hazard = false; haz_unknown = false; hazPersist(false); queueEvent("hazard_off");
}
void hazardOff(bool force = false) {   // force = 운영자가 직접 내린 해제 명령
#if HAZARD_MOMENTARY
  if (!act.hazard && !force) { haz_unknown = false; return; }   // 켜 둔 기록이 없으면 누르지 않음(누르면 오히려 켜짐)
  bool wasOn = act.hazard;
  pulse(PIN_EMER, RELAY_PULSE_MS);
  if (!wasOn) {
    // ★켜 둔 기록이 없는데 운영자가 해제를 눌렀다 = 차량 비상등이 실제로 켜져 있다고 보고 누른 것.
    //   누름식 스위치는 한 번 누를 때마다 상태가 뒤집히므로, 이 한 번으로 꺼졌는지 켜졌는지 단말은 알 수 없다.
    //   여기서 '켜졌다' 고 단정하고 30초 자동 해제를 걸면, 실제로 꺼진 경우에 30초 뒤 다시 켜 버린다
    //   (그러면 비상등이 영영 깜빡이고 관제에는 꺼졌다고 표시된다 → 주차 상태에서 밤새 방전).
    //   그래서 자동 재누름은 절대 걸지 않고, '모름' 으로 표시해 운영자가 눈으로 확인하고 한 번 더 누르게 한다.
    act.hazard = false; act.hazard_until = 0;
    haz_unknown = true; hazPersist(false); queueEvent("hazard_off");
    Serial.println("[HAZ] 기록 없는 상태에서 해제 명령 — 한 번만 눌렀습니다. 실제로 꺼졌는지는 확인 필요(hazUnknown)");
    return;
  }
#else
  relay(PIN_EMER, false);
#endif
  act.hazard = false; haz_unknown = false; hazPersist(false); queueEvent("hazard_off");
}
// 실행한 명령 문서 id 를 기억해 두고(재부팅 직후엔 플래시에 남긴 마지막 id 도) 두 번 실행하지 않는다
#define CMD_HIST 16
String cmdHist[CMD_HIST]; int cmdHistN = 0;
bool cmdSeen(const String& id) { if (!id.length()) return true; for (int i = 0; i < CMD_HIST; i++) if (cmdHist[i] == id) return true; return false; }
void cmdMark(const String& id) { cmdHist[cmdHistN] = id; cmdHistN = (cmdHistN + 1) % CMD_HIST; if (act.nvs) prefs.putString("lastcmd", id); }
// --- 통신이 끊긴 동안 생긴 이벤트를 모아 두었다가 복구되면 보낸다 (사고·도난 기록이 사라지지 않게)
#define EVQ 12
struct { String ev; uint32_t t; double lat, lon; float spd, hdg, shock, alt, floor; bool fix, mov, envOk; int8_t parked; uint32_t seq; } evq[EVQ];
int evqN = 0; uint32_t evqSeq = 0;
void queueEvent(const char* ev, float shock, int parked) {
  // ★충격 값은 따로 붙이지 않는다 — 곧바로 보내는 경로(sendEvent liveGeo)가 이미 shock 을 넣고,
  //   나중에 보내는 경로(flushEvents)도 같은 이름 shock 으로 넣는다. 이름이 갈리면 관제가 한쪽을 못 읽는다.
  String ex = (parked >= 0) ? fB("parked", parked != 0) : String("");
  maskTake();   // ★fB() 가 남긴 키 목록을 여기서 비운다. 큐에 담기는 경로에서는 아무도 안 가져가서
                //   다음 devices 문서 갱신의 updateMask 에 "parked" 가 섞여 들어간다 (있으면 그 항목을 지우라는 뜻)
  if (fb.ok && evqN == 0 && !net_busy) { if (sendEvent(ev, ex)) return; }
  if (evqN >= EVQ) {
    // ★가득 차면 버리되, 사고(impact) 는 마지막까지 지킨다.
    //   예전에는 무조건 맨 앞을 버려서, 입력 스위치가 떨리며 쏟아낸 잡담 12건에 사고 기록이 밀려 사라졌다.
    int drop = -1;
    for (int i = 0; i < evqN; i++) if (evq[i].ev != "impact") { drop = i; break; }
    if (drop < 0) drop = 0;                       // 전부 사고면 가장 오래된 것
    for (int i = drop + 1; i < evqN; i++) evq[i-1] = evq[i];
    evqN--;
  }
  // ★그때의 위치·속도·충격·고도를 함께 저장한다 (나중에 보낼 때 '보낸 순간' 의 위치가 찍히면 관제 지도에 엉뚱한 곳이 표시됨)
  evq[evqN].ev = ev; evq[evqN].t = millis();
  evq[evqN].lat = gps.lat; evq[evqN].lon = gps.lon; evq[evqN].fix = gps.fix;
  evq[evqN].spd = gps.fix ? gps.spd : 0; evq[evqN].hdg = gps.hdg; evq[evqN].mov = moving;
  evq[evqN].shock = isfinite(shock) ? shock : 0.0f;
  evq[evqN].envOk = env.groundSet; evq[evqN].alt = meas.alt; evq[evqN].floor = meas.floorCode;
  evq[evqN].parked = (int8_t)parked;
  evq[evqN].seq = ++evqSeq;                       // 보낸 뒤 '그 건' 을 정확히 지우기 위한 일련번호
  evqN++;
  Serial.printf("[EVQ] 보관 %s (%d건)\n", ev, evqN);
}
void flushEvents() {
  while (evqN > 0 && fb.ok) {
    // ★보관해 둔 이벤트는 '그때의' 값으로 보낸다. 지금 위치를 찍으면 관제 지도에 수십 km 떨어진 곳이 표시된다.
    String extra = fI("agoSec", (millis() - evq[0].t) / 1000) + fB("queued", true)
                 + fD("speed", evq[0].spd, 1) + fB("moving", evq[0].mov)
                 + fD("heading", evq[0].hdg, 0) + fD("shock", evq[0].shock, 2)
                 + fB("posKnown", evq[0].fix);
    if (evq[0].fix) extra += fP("lat", evq[0].lat) + fP("lng", evq[0].lon);
    if (evq[0].envOk) extra += fD("alt", evq[0].alt, 2) + fD("floor", evq[0].floor, 1);   // ★그때의 고도·층 (예전에는 큐에 담기면 사라졌다)
    if (evq[0].parked >= 0) extra += fB("parked", evq[0].parked != 0);
    uint32_t sent = evq[0].seq;                  // ★보내는 동안 serviceCritical 이 새 이벤트를 넣어 줄이 밀릴 수 있다
    static uint32_t failSeq = 0; static int failN = 0;
    if (!sendEvent(evq[0].ev.c_str(), extra, false)) {
      // ★서버가 못 받았으면 큐에 그대로 둔다 (사고·도난 기록이 사라지지 않게). 단 같은 사건이 8번 연속 거부되면(권한 규칙·문서 오류 = 영영 안 받음)
      //   그 사건만 버린다 — 안 그러면 250ms 마다 재시도 → 6번 실패 → 로그인 → 재시도 … 가 무한 반복돼 통신비·명령 폴링·절전이 다 막힌다 (재검수)
      if (failSeq == sent) { if (++failN >= 8) { Serial.printf("[EVQ] %s 8회 거부 → 버림\n", evq[0].ev.c_str()); for (int i = 1; i < evqN; i++) evq[i-1] = evq[i]; evqN--; failN = 0; failSeq = 0; } }
      else { failSeq = sent; failN = 1; }
      break;
    }
    failN = 0; failSeq = 0;
    int k = -1;
    for (int i = 0; i < evqN; i++) if (evq[i].seq == sent) { k = i; break; }
    if (k < 0) continue;                         // 밀리면서 이미 버려졌다 (보낸 것이므로 그냥 넘어간다)
    for (int i = k + 1; i < evqN; i++) evq[i-1] = evq[i];
    evqN--;
    if (evqN) { esp_task_wdt_reset(); break; }         // 한 번에 하나씩 — 비상등 자동 해제·전압 감시가 멈추지 않게
  }
}
// ---- 250ms 짜리 기본 감지 (전원·입력·가속도계·GPS). 통신이 오래 걸리는 동안에도 계속 돌아야 한다 ----
void sampleFast() {
  bool acc0 = pw.acc;   // (in1·in2 는 '마지막으로 알린 값'(in1_sent/in2_sent)과 비교하므로 직전 값을 둘 필요가 없다)
  readPower();
  bmeRead();                                                                       // ★v9.9 : 기압을 250ms 마다 읽는다 (예전 5초 — 경사로 한 층을 두세 번밖에 못 봤다)
  float g = imuG(); imu.g = g; imuG0Learn();
  { // 250ms 창 안에서 가속도 어느 축이든 0.03g, 회전 어느 축이든 1.5°/s 넘게 흔들렸으면 '흔들림'
    float ar = 0, gr = 0; for (int i = 0; i < 3; i++) { if (shAmax[i] - shAmin[i] > ar) ar = shAmax[i] - shAmin[i]; if (shGmax[i] - shGmin[i] > gr) gr = shGmax[i] - shGmin[i]; }
    bool have = shN >= 5 && imu.ok && imu.read_ok;
    if (!have || ar > 0.03f || gr > 1.5f) t_last_shake = millis();
    shBig = !have || ar > 0.10f || gr > 5.0f; shMid = !have || ar > 0.04f || gr > 2.0f;   // ★v9.9-17 : '움직임'·'미세 흔들림' 도 흔들림 폭으로 본다
    imuQuiet = have && (millis() - t_last_shake > 3000UL);
    if (imuQuiet) t_quiet_true = millis() | 1;
    for (int i = 0; i < 3; i++) { shAmin[i] = 9; shAmax[i] = -9; shGmin[i] = 9999; shGmax[i] = -9999; } shN = 0; }
  // ★v9.9 : 100Hz 로 잡아 둔 창 안의 최댓값을 쓴다 (250ms 순간값 하나로는 짧은 충격을 놓친다)
  float dev = isfinite(g) ? fabsf(g - 1.0f) : 9.0f; if (imuWinDev > dev) dev = imuWinDev;
  // ★v9.9-13 : 충격 세기 = 1g + 순간 변화. 예전에는 |가속도| 를 '정지 기준' 으로 나눠 썼는데, 이 센서는 놓인 방향에 따라 정지 값이 0.6~0.75g 로 달라져
  //   (축 오프셋) 충격이 1.35배쯤 부풀었다 → 가만히 둔 기기에서 1.8~2.5g '주차중 충격' 이 12번 나왔다(실측).
  if (isfinite(g)) g = 1.0f + imuWinDyn;
  imuWinPeak = 0; imuWinDev = 0; imuWinDyn = 0;
  if (isfinite(g) && g > imu.peak) imu.peak = g;                                   // 보고 주기 내 피크 g
  if (millis() - t_peak > 120000UL) { t_peak = millis(); imu.peak = isfinite(g) ? g : 0.0f; }   // 피크가 NaN 으로 굳지 않게
  if (gps.fix && millis() - gps.t_fix > 5000UL) { gps.fix = false; gps.spd = 0; }  // 옛 위치를 현재 위치처럼 쓰지 않게
  // ★GPS 모듈이 순간 정전으로 리셋되면 기본 문장 설정으로 돌아가 RMC 가 안 온다 → 2분간 한 줄도 못 받으면 설정을 다시 넣는다
  static uint32_t t_gps_re = 0;
  if (!park && millis() - t_nmea > 120000UL && millis() - t_gps_re > 120000UL) { t_gps_re = millis(); gps_recfg = true; }   // ★주차 절전 중(GPS 백업모드)에는 하지 않는다 — 설정을 보내면 그 UART 신호에 GPS 가 깨어 버린다   // ★여기서 바로 하지 않는다 — sampleFast 는 모뎀 응답을 기다리는 중에도 불리므로 120ms 가 통째로 막힌다
  moving = gps.fix && gps.spd > (dr.fixType == 1 ? MOVING_KMH * 2.5f : MOVING_KMH);   // ★[최종검수] 위성 없이 추측항법만일 때(지하) 정지 드리프트 1~3km/h 를 주행으로 보지 않게
  // ★v9.9-17 : 예전에는 |가속도-1g| > 0.15 또는 회전 2.5°/s 로 봤다. 이 센서는 놓인 방향에 따라 정지 값이 달라서(축 오프셋) 방향이 바뀌면
  //   '계속 움직이는 중' 이 되었고(11/14 18~20시 : 5초마다 보고 1,012건), 자이로 영점이 2.5°/s 넘게 틀어진 센서도 같은 증상이 난다. 흔들림 '폭' 은 둘 다와 무관하다.
  (void)dev;
  if (moving || !isfinite(g) || shBig) t_last_motion = millis();   // ★v9.9 : 회전(2.5°/s↑)도 움직임
  if (moving || !isfinite(g) || shMid) t_last_wobble = millis();  // 시동차단 판정용(더 민감한 문턱)
  // ★v9.9 측정 코어 갱신 (250ms) : 정지 여부·회전·시동 상태를 넘기고 고도·층·주차장 판정을 받는다
  carStill = !moving && (millis() - t_last_motion > 2500UL);
  { static uint32_t t_wd = 0; uint32_t nw = millis(), dtw = t_wd ? nw - t_wd : 250UL; t_wd = nw; if (dtw > 5000UL) dtw = 5000UL;   // ★v9.9-17 : 위성 수신 감시
    bool fixOk = t_gnss_ok && nw - t_gnss_ok < 3000UL;
    bool parkedInside = imuQuiet && meas.ctx == caro::CTX_PARK;      // 주차장 안에 조용히 서 있음 → 위성이 없는 것이 정상
    if (!park && !gps_rst_req && !t_gps_recfg_at && (fixOk || !parkedInside)) { int lv = gnssWdStep(gwd, fixOk, !imuQuiet, dtw); if (lv) gps_rst_req = lv; }
    static bool fz_done = false;                 // 융합을 끄기로 했는데 모듈이 아직 융합 중이면 한 번 다시 시작시켜 확실히 끈다
    if (!gpsFusionOn && !fz_done && dr.fusion == 1 && nw > 40000UL && !gps_rst_req) { fz_done = true; gps_rst_req = 2; }
    gpsWeakSky = (t_skyLast && nw - t_skyLast < 90000UL && skyLast <= 3);   // ★v9.9-29 : 신호 30 이상인 위성이 3개 이하 = 하늘이 안 보이는 곳
    static uint32_t stuckMs = 0;                 // ★v9.9-26 : 하늘이 보이는데(센 위성 6개↑) 위성 위치가 안 나오는 시간
    if (gpsFusionOn && !park && !fixOk && skyLast >= 6 && nw - t_skyLast < 60000UL) stuckMs += dtw; else stuckMs = 0;
    if (stuckMs >= 120000UL && !gps_rst_req && !t_gps_recfg_at) { stuckMs = 0; gpsFusionOn = false; gpsFusionAutoOff = true; gps_rst_req = 3; queueEvent("fusion_off");
      Serial.println("[GPS] ★하늘이 보이는데 2분째 위치를 못 잡음 → 추측항법을 끄고 GPS 를 다시 시작 (다음 부팅까지 꺼 둠)"); } }
  { const char* before = mstate;                 // ★v9.9-11 : 움직임 상태 갱신
    if (motionStep(motionPick(gps.fix, gps.fix ? gps.spd : 0.0f, moving, acc_seen != 0, pw.acc, imuQuiet, mstate), millis())) {
      bool cls = motionClass(before) != motionClass(mstate);
      if ((cls || millis() - t_mforce > 60000UL) && millis() - t_last_tel > 5000UL) { t_mforce = millis(); t_last_tel = 0; }   // 상태가 바뀌면 바로 보고 (흔들림↔주차 는 1분에 한 번까지만)
    } }
  meas.skyFreeze(park || (t_unpark && millis() - t_unpark < 60000UL));               // GPS 를 재워 둔 동안(과 깨운 뒤 60초)의 '위성 없음' 은 실내 진입이 아니다
  meas.motion(millis(), carStill, (imu.ok && imu.read_ok) ? yawF : NAN, acc_seen ? (pw.acc ? 1 : 0) : -1);
  meas.update(millis());
  gf_hdgAid = meas.heading;                      // 자이로로 이어 온 방향을 위치 융합에 넘긴다
  tunnelEstTick();
  wifiTick();
  env.alt = meas.alt; env.floor = (int)lroundf(meas.floorCode * 2.0f); env.groundSet = (meas.ctx != caro::CTX_UNKNOWN);   // env.floor = 층×2 (반층 변화도 사건으로 잡게)
  { static bool wasIn = false;                                                       // 주차장 들어감/나옴 사건
    if (meas.inPark != wasIn) { wasIn = meas.inPark; queueEvent(wasIn ? "park_in" : "park_out"); } }
  if (!gps.fix || gps.spd > MOVING_KMH) t_gps_moved = millis();                     // 가속도계가 죽었을 때 쓰는 GPS 전용 정지 판정
  if (acc0 != pw.acc) { if (!pw.acc) act.t_acc_off = millis(); queueEvent(pw.acc ? "acc_on" : "acc_off"); }
  // ★비교 대상은 '직전 값' 이 아니라 '마지막으로 관제에 알린 값' 이어야 한다.
  //   직전 값과 비교하면, 5초 제한에 막힌 변화는 다음 바퀴에 직전 값이 이미 새 값이라 영영 안 나간다.
  //   실제로 문 닫힘 → (3초 뒤) 열림 → (7초 뒤) 닫힘 이면 '닫힘, 닫힘' 만 남아 누가 탄 기록이 사라졌다.
  if (pw.in1 != in1_sent && millis() - t_door_ev > 5000UL) { t_door_ev = millis(); in1_sent = pw.in1; queueEvent(pw.in1 ? "door_open" : "door_close"); }
  // ★입력2도 문과 똑같이 5초에 한 번까지만 — 문턱 근처에서 떨리면 0.75초마다 이벤트가 쏟아져
  //   통신비가 나가고, 보관 큐(12칸)가 순식간에 차서 사고 기록이 밀려 사라진다
  if (pw.in2 != in2_sent && millis() - t_in2_ev > 5000UL) { t_in2_ev = millis(); in2_sent = pw.in2; queueEvent(pw.in2 ? "in2_on" : "in2_off"); }

  // ★충격·과속 감지는 여기(250ms 주기)에서 한다. 예전에는 loop() 안에 있었는데,
  //   통신이 안 될 때 loop() 은 modemBoot() 안에서 최대 2분씩 멈춰 있고 그동안 이 검사가 아예 안 돌았다.
  //   피크 g 는 120초마다 초기화되므로, 그 2분 사이에 난 사고는 흔적조차 남지 않았다.
  //   serviceCritical() 이 이 함수를 계속 불러 주므로 여기서는 통신 중에도 반드시 돈다.
  // ★v9.9-13 : '주차중 충격' 은 차가 가만히 있다가(직전 2초 안에 '전혀 안 흔들림' 상태) 맞았을 때만이다.
  //   시동선이 없거나 지하라서 속도를 모를 때, 달리는 중의 요철이 '주차중 충격(뺑소니 의심)' 으로 기록되던 것을 막는다.
  shock_drive = pw.acc || moving || !(t_quiet_true && millis() - t_quiet_true < 2000UL);
  float shock_th = shock_drive ? SHOCK_G_DRIVE : SHOCK_G;   // 주행 중에는 과속방지턱·요철로 오보되지 않게 문턱을 높인다
  if (isfinite(g) && g > shock_th && millis() - t_impact > 30000UL) {
    t_impact = millis(); imu.peak = g;
    // 이벤트 이름은 언제나 "impact" 로 고정하고, 주차 중이었는지는 parked 값으로 구분한다
    queueEvent("impact", g, shock_drive ? 0 : 1);
    if (!shock_drive) beep_req = 3;   // ★여기서 소리를 내면 0.48초 동안 모뎀 UART 가 막힌다 → loop() 에 맡긴다
  }
  bool ov = gps.fix && (over ? gps.spd > OVERSPEED_KMH - 5.0f : gps.spd > OVERSPEED_KMH);   // 히스테리시스 5km/h
  if (ov && !over && millis() - t_over_ev > 60000UL) { t_over_ev = millis(); queueEvent("overspeed"); }
  over = ov;
  fast_new = true;
}
// 통신이 수십 초 걸리는 동안에도 반드시 돌아야 하는 것들 (비상등 30초 자동 해제·움직임 감지·GPS 버퍼 비우기)
// ★v9.9-8 : 서버에 붙기 전에는 ESP32 의 파란 LED(GPIO2)가 '어디서 멈췄는지' 를 깜빡임 횟수로 알려 준다 (PC 없이 확인)
//   1번 = 모뎀이 대답 없음 / 2번 = 유심을 못 읽음 / 3번 = 통신망을 찾는 중 / 4번 = 망에는 붙었는데 서버 로그인이 안 됨
//   서버에 붙으면 꺼지고, 보고할 때만 짧게 한 번 깜빡인다. (별도 태스크 : 통신을 기다리는 동안에도 박자가 흐트러지지 않게)
void diagTask(void*) {
  bool was = false; uint32_t t0 = millis();
  for (;;) {
    if (fb.ok || park) { if (was) { was = false; digitalWrite(PIN_LED, LOW); } t0 = millis(); }
    else { was = true; uint32_t n = diagCode ? diagCode : 1, ph = millis() - t0, cyc = n * 400UL + 1600UL;
      if (ph >= cyc) { t0 = millis(); ph = 0; }
      digitalWrite(PIN_LED, (ph < n * 400UL && (ph % 400UL) < 200UL) ? HIGH : LOW); }
    vTaskDelay(pdMS_TO_TICKS(40));
  }
}
void serviceCritical() {
  static bool inside = false;
  esp_task_wdt_reset();
  if (inside) return;                       // 재귀 방지 (이벤트 전송 → at() → serviceCritical)
  inside = true;
  bool nb = net_busy; net_busy = true;      // 여기서는 절대 통신하지 않는다 (AT 대기 중에 다른 AT 를 끼워 넣으면 응답이 섞인다)
  gpsPoll(); imuFast();
  if (millis() - t_fast > 250) { t_fast = millis(); sampleFast(); }
  if (act.hazard && (int32_t)(millis() - act.hazard_until) > 0) {
    // ★통신 중에는 0.4초 delay 로 UART 를 막으면 안 된다 → 접점을 붙여만 놓고, 떼는 것은 아래 pulseEnd() 가 처리
    hazardOffStart();
  }
  pulseEnd();
  net_busy = nb; inside = false;
}

bool setCmdStatus(const String& cmdDoc, const char* st, const String& err = "") {
  String e = err; e.replace("\"", "'");   // 따옴표가 들어가면 updateMask 가 깨지므로 미리 바꿔 둔다
  String f = fS("status", st); if (e.length()) f += fS("error", e);
  return fbCommit(wUpdate(cmdDoc, f) + "," + wTransform(cmdDoc, st[0] == 'a' ? "ackedAt" : "doneAt"));
}
// commands 에서 status==pending 인 것 최대 3개 → 실행
void pollCommands() {
  String out; String q = "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"commands\"}],\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"status\"},\"op\":\"EQUAL\",\"value\":{\"stringValue\":\"pending\"}}},\"orderBy\":[{\"field\":{\"fieldPath\":\"__name__\"},\"direction\":\"ASCENDING\"}],\"limit\":3}}";
  if (srvBusy()) return;
  if (!fb.ok && !fbLogin()) return;
  int c = https(FS_HOST, "POST", "/v1/" + docPath(String("devices/") + DEV_ID) + ":runQuery", q, fb.idToken, out);
  srvThrottle(c);
  if (c != 200) { if (c == 401) fb.ok = false; return; }
  // 먼저 3건을 다 읽어서 '만들어진 시각' 순으로 줄을 세운다
  struct { String rel, type, value; int64_t ct, rt; } cq[4]; int cqN = 0;
  int pos = 0; int expired_done = 0;
  while (cqN < 4) {
    int p1 = out.indexOf("\"name\": \"projects/", pos), p2 = out.indexOf("\"name\":\"projects/", pos);
    if (p1 < 0 && p2 < 0) break; pos = (p1 < 0) ? p2 : (p2 < 0 ? p1 : (p1 < p2 ? p1 : p2));
    int a = out.indexOf("projects/", pos), b = out.indexOf("\"", a); String full = out.substring(a, b); pos = b;
    int e = out.indexOf("\"name\"", pos); String docJson = e > 0 ? out.substring(pos, e) : out.substring(pos);
    int di = full.indexOf("/documents/"); if (di < 0) { Serial.println("[CMD] 문서 경로가 이상함 → 건너뜀"); continue; }
    String r_ = full.substring(di + 11); if (r_.length() < 5) continue;
    cq[cqN].rel = r_; cq[cqN].type = fsStr(docJson, "type"); cq[cqN].value = fsStr(docJson, "value");
    cq[cqN].ct = rfcSec(jTime(docJson, "createTime")); cq[cqN].rt = rfcSec(jTime(docJson, "readTime"));
    cqN++;
  }
  for (int i = 1; i < cqN; i++)                    // 생성시각 오름차순 (3건이라 단순 삽입정렬)
    for (int j = i; j > 0 && cq[j].ct < cq[j-1].ct; j--) { auto t_ = cq[j]; cq[j] = cq[j-1]; cq[j-1] = t_; }
  for (int ci = 0; ci < cqN; ci++) {
    String rel = cq[ci].rel, type = cq[ci].type, value = cq[ci].value;
    Serial.printf("[CMD] %s type=%s value=%s\n", rel.c_str(), type.c_str(), value.c_str());
    // ★오래된 명령은 실행하지 않음: 통신이 끊긴 사이 쌓인 '문 열기'가 몇 시간 뒤 아무도 없는 차에서 실행되는 것 방지
    int64_t ct = cq[ci].ct, rt = cq[ci].rt;
    if (ct > 0 && rt > 0 && rt - ct > (int64_t)cmdMaxAgeSec) {
      Serial.printf("[CMD] 만료 (%lld초 전 명령) → 실행 안 함\n", (long long)(rt - ct));
      if (++expired_done <= 1) setCmdStatus(rel, "failed", "expired: stale command (" + String((long)(rt - ct)) + "s)");   // 만료 정리는 한 번에 1건만 (밀린 명령이 통신을 다 잡아먹지 않게)
      continue; }
    if (ct <= 0 || rt <= 0) { Serial.println("[CMD] 시각 정보 없음 → 실행 안 함"); if (++expired_done <= 1) setCmdStatus(rel, "failed", "no timestamp"); continue; }
    if (cmdSeen(rel)) { setCmdStatus(rel, "done", "already executed"); continue; }        // 같은 명령 재실행 방지
    t_last_cmd_seen = millis();
    if (!setCmdStatus(rel, "acked")) { Serial.println("[CMD] ack 실패 → 이번엔 실행하지 않음(다음 폴링에서 다시)"); continue; }   // 서버에 '받았다'가 안 적히면 실행도 하지 않는다
    cmdMark(rel);
    if (act.nvs) prefs.putString("inflight", rel);      // ★실행 도중 리셋되면 다음 부팅 때 '실패' 로 정리해서 관제가 알 수 있게
    bool ok = true; String err;
    if (type == "unlock" || type == "open") { pulse(PIN_OPEN, RELAY_PULSE_MS); beep(1); sendEvent("door", fS("action", "unlock")); }
    else if (type == "lock") { pulse(PIN_LOCK, RELAY_PULSE_MS); beep(2); sendEvent("door", fS("action", "lock")); }
    else if (type == "hazard" || type == "emer") { if (!hazardOn()) { ok = false; err = "hazard state unknown - send hazard_off and confirm the lamps first"; } }
    else if (type == "hazard_off") { if (value == "ack") { act.hazard = false; act.hazard_until = 0; haz_unknown = false; hazPersist(false); Serial.println("[HAZ] 운영자 확인: 꺼짐으로 확정 (누르지 않음)"); } else hazardOff(true); }   // ★value=ack: 눈으로 꺼진 것을 확인했을 때 — 누르지 않고 '모름' 만 푼다 (재검수: 예전엔 모름 상태를 풀 방법이 없었다)
    else if (type == "immobilize" || type == "immob_on") {           // 시동차단 : 정지 + 시동 OFF 일 때만 (안전)
      // ★명령이 오가는 동안(통신 수십 초) 차가 출발했을 수 있다 → 여기서 센서를 새로 읽고, 3초 동안 계속 정지인지 확인한다
      uint32_t tw = millis();
      while (millis() - tw < 3000) { esp_task_wdt_reset(); gpsPoll(); pulseEnd();   // ★붙여 둔 접점이 3초나 눌려 있지 않게
        if (millis() - t_fast > 200) { t_fast = millis(); sampleFast(); }
        delay(20); }
      bool imuAlive   = imu.ok && imu.read_ok;
      bool sensable   = imuAlive || gps.fix;                                       // 정지 여부를 확인할 수단이 하나도 없으면 거부
      bool accOffLong = !pw.acc && (millis() - act.t_acc_off > ACC_OFF_MIN_SEC * 1000UL);   // 시동 끈 지 60초 이상
      bool gpsStopped = !gps.fix || gps.spd <= MOVING_KMH;                         // 위성이 잡히면 속도가 0 이어야 함
      // ★가속도계가 살아 있으면 10초 무진동으로 판정, 죽어 있으면 GPS 가 10초 연속 정지를 보여 주면 인정한다.
      //   (예전에는 가속도계가 죽으면 NaN 때문에 t_last_wobble 이 계속 갱신돼 영영 차단이 안 됐다 — 도난 대응 불가)
      bool stillLong  = imuAlive
          ? ((millis() - t_last_motion > 10000UL) && (millis() - t_last_wobble > 10000UL))
          : (gps.fix && gps.spd <= MOVING_KMH && millis() - t_gps_moved > 10000UL);
      if (!sensable)        { ok = false; err = "cannot confirm stopped (no gps/imu)"; }
      else if (!accOffLong) { ok = false; err = "acc on, or acc off < 60s"; }
      else if (moving || !gpsStopped) { ok = false; err = "gps shows vehicle moving"; }
      else if (!stillLong)  { ok = false; err = imuAlive ? "not stationary for 10s"
                                                        : "imu dead and gps not stationary for 10s (service needed)"; }
      else { setImmob(true); queueEvent("immob_on"); beep(2, 300); } }
    else if (type == "release" || type == "immob_off") { setImmob(false); queueEvent("immob_off"); beep(1); }
    else if (type == "horn") { int ms = value.toInt(); if (ms < 100 || ms > HORN_MAX_MS) ms = HORN_PULSE_MS; pulse(PIN_HORN, ms); sendEvent("horn", fI("ms", ms)); }   // K5: 클락션 스위치선 잠깐 접점
    else if (type == "buzz") { beep(3, 200); }
    else if (type == "setfloor") {                    // 값 = "3" "1.5" "B2" "B1.5" (관제 층 보정 버튼 그대로). ★v9.8 은 "B2" 를 숫자로 못 읽어 1층으로 맞췄다
      float fc = caro::Measure::parseFloorStr(value.c_str());
      if (!isfinite(fc) || !meas.setFloorHere(fc)) { ok = false; err = "floor out of range or sensor not ready"; } else { pk_saved = false; queueEvent("floor"); } }
    else if (type == "resetfloor") { meas.resetGround(); if (act.nvs) prefs.putBool("pkv", false); pk_saved = false; }
    else if (type == "setfloormap") {                 // 값 = "1:0,-1:-4.2,-2:-7.0" (설계도면의 층별 바닥 레벨, 기준층 0)
      if (!meas.parseMap(value.c_str())) { ok = false; err = "floor map must be like 1:0,-1:-4.2,-2:-7.0 (2~14 floors)"; }
      else { if (meas.entValid) { meas.mapLat = meas.entLat; meas.mapLon = meas.entLon; meas.mapHasPos = true; } else meas.mapHasPos = false;   // 표는 '이 건물' 에서만 쓴다
             if (act.nvs) { prefs.putString("flrmap", value); prefs.putBool("fmp", meas.mapHasPos); prefs.putDouble("fmla", meas.mapLat); prefs.putDouble("fmlo", meas.mapLon); }
             queueEvent("floormap");
             Serial.printf("[ENV] 층 표 %d개 적용\n", meas.mapN); } }
    else if (type == "clearfloormap") { meas.clearMap(); if (act.nvs) { prefs.remove("flrmap"); prefs.putBool("fmp", false); } }
    else if (type == "markfloor") {                   // 값 = 지금 차가 서 있는 층. 도면이 없을 때 현장에서 표를 만든다
      if (!meas.markFloor(value.toFloat())) { ok = false; err = "sensor not ready or floor out of range"; }
      else { String m = floorMapStr(); if (act.nvs) { prefs.putString("flrmap", m); prefs.putBool("fmp", meas.mapHasPos); prefs.putDouble("fmla", meas.mapLat); prefs.putDouble("fmlo", meas.mapLon); }
             sendEvent("floormark", fI("floor", value.toInt()) + fD("alt", meas.alt, 2) + fS("map", m)); } }
    else if (type == "setfloorheight") {              // 값 = 층높이(cm). 그 건물 주차장 도면/실측값을 넣는다
      int cm = value.toInt();
      if (cm < 200 || cm > 600) { ok = false; err = "floor height must be 200~600 cm"; }
      else { meas.cfg.floorH = cm / 100.0f; if (act.nvs) prefs.putUInt("flrh", (unsigned)cm); queueEvent("floorheight"); } }
    else if (type == "setinmode") {                   // 값 = "0,0" / "1,0" / "0,1" / "1,1"  (IN1,IN2 : 0=12V 인가식 1=접지식)
      // ★기판의 JP4·JP5 점퍼와 반드시 같이 맞춰야 한다. 점퍼를 잇지 않고 1 로 두면 항상 '열림' 으로 보인다.
      int c = value.indexOf(',');
      int a_ = value.substring(0, c < 0 ? value.length() : c).toInt();
      int b_ = c < 0 ? -1 : value.substring(c + 1).toInt();
      if (c < 0 || a_ < 0 || a_ > 1 || b_ < 0 || b_ > 1) { ok = false; err = "use \"IN1,IN2\" each 0(12V) or 1(ground)"; }
      else { in_pull[0] = (uint8_t)a_; in_pull[1] = (uint8_t)b_;
             if (act.nvs) prefs.putUInt("inpull", (unsigned)(a_ | (b_ << 1)));
             readPower(); in1_sent = pw.in1; in2_sent = pw.in2; queueEvent("inmode"); } }
    else if (type == "setvcal") {                     // 값 = 멀티미터로 잰 배터리(B+) 전압, 예 "12.63". 0 이면 보정 해제
      float meas = value.toFloat();
      if (value == "0") { vcal = 1.0f; if (act.nvs) prefs.putFloat("vcal", 1.0f); readPower(); queueEvent("vcal"); }
      else {
        float raw = readV(PIN_VBAT);                  // 보정 전 읽기값
        if (!(meas >= 6.0f && meas <= 20.0f) || raw < 3.0f) { ok = false; err = "measured volts 6~20 and battery connected"; }
        else { float k = meas / raw; if (k < 0.85f || k > 1.15f) { ok = false; err = "calibration out of range (0.85~1.15) — check divider R5/R6"; }
               else { vcal = k; if (act.nvs) prefs.putFloat("vcal", k); readPower(); queueEvent("vcal"); } } } }
    else if (type == "report" || type == "tel") { reportDevice(true); }
    else if (type == "reboot") { setCmdStatus(rel, "done"); if (act.nvs) { prefs.putString("lastcmd", rel); prefs.putString("inflight", ""); } pulseFinish(); net_busy = false; flushDeferred(); delay(500); ESP.restart(); }
    else if (type == "update") { ok = false; err = "OTA not supported (USB only, by design)"; act.ota = "unsupported"; }
    else { ok = false; err = "unknown type"; }
    bool wrote = setCmdStatus(rel, ok ? "done" : "failed", err);
    if (!wrote) {                                  // ★서버 혼잡 등으로 결과 기록이 실패하면 잠깐 뒤 한 번 더
      delay(300); wrote = setCmdStatus(rel, ok ? "done" : "failed", err);
    }
    if (act.nvs && wrote) prefs.putString("inflight", "");   // 기록이 안 됐으면 남겨 두어 다음 부팅/폴링에서 정리
  }
}

// =====================================================================
// =====================================================================
//  ★v9.9-23 원격 펌웨어 업데이트 — 깃허브(관제 사이트) fw 폴더의 암호화된 펌웨어를 LTE 로 받아 갈아 끼운다
//    · 켠 뒤 90초에 한 번, 그 뒤 OTA_CHECK_SEC(1시간)마다 fw/<기기ID>.txt 를 본다. 버전이 지금과 다르고 서명이 맞으면 받는다.
//    · 차가 서 있고 · 서버에 붙어 있고 · 접점이 움직이는 중이 아닐 때만 한다 (받는 3~6분 동안은 보고·명령이 멈춘다).
//    · 새 펌웨어로 켜진 뒤 서버 보고가 한 번 성공하면 '확정'. 20분 안에 못 하거나 부팅만 4번 되풀이하면 예전 펌웨어로 되돌리고, 그 버전은 다시 받지 않는다.
// =====================================================================
#ifdef OTA_KEY
static int otaFetchCb(const char* path, long r0, long r1, char* out, int cap) {
  String o; if (r0 >= 0) httpsExtraHdr = String("Range: bytes=") + r0 + "-" + r1 + "\r\n";
  int code = https(OTA_HOST, "GET", String(path), "", "", o); httpsExtraHdr = "";
  if (r0 >= 0 ? code != 206 : code != 200) return -1;
  if ((int)o.length() >= cap) return -5;
  memcpy(out, o.c_str(), o.length()); out[o.length()] = 0; return (int)o.length();
}
static bool otaSinkCb(const uint8_t* d, int n) { return Update.write((uint8_t*)d, (size_t)n) == (size_t)n; }
static void otaProgCb(int pct) { otaStat = String("받는 중 ") + pct + "%"; if (pct % 10 == 0) Serial.printf("[OTA] %d%%\n", pct); }
void otaRollback(const char* why) {
  Serial.printf("[OTA] ★새 펌웨어 확정 실패(%s) → 예전 펌웨어로 되돌림\n", why);
  prefs.putString("otabad", FW_VER); prefs.putUChar("otat", 0);
  const esp_partition_t* p = esp_ota_get_next_update_partition(NULL);
  if (p && esp_ota_set_boot_partition(p) == ESP_OK) { delay(200); ESP.restart(); }
  Serial.println("[OTA] 되돌릴 예전 펌웨어가 없음 — 지금 펌웨어로 계속");
}
void otaBoot(bool nvs_ok) {
  if (!nvs_ok || prefs.getUChar("otat", 0) != 1) return;
  uint8_t n = prefs.getUChar("otab", 0) + 1; prefs.putUChar("otab", n); ota_trial = true; otaStat = "새 펌웨어 확인 중";
  Serial.printf("[OTA] 새 펌웨어로 켜짐 (%d번째 부팅) — 서버 보고가 성공하면 확정\n", n);
  if (n >= 4) otaRollback("부팅 반복");
}
void otaTick() {
  uint32_t now = millis();
  if (ota_trial) {
    if (fb.ok && ota_rep_ok) { ota_trial = false; prefs.putUChar("otat", 0); prefs.putUChar("otab", 0); otaStat = String("완료 ") + FW_VER; queueEvent("ota_ok"); Serial.println("[OTA] 새 펌웨어 확정"); }
    else if (now > 20UL * 60000UL) otaRollback("20분 동안 서버 보고 실패");
    return;
  }
  if ((int32_t)(now - t_ota_next) < 0) return;
  if (!fb.ok || net_busy || pulsePin >= 0 || !carStill) { t_ota_next = now + 30000UL; return; }      // 조건이 될 때까지 30초마다 다시 본다
  t_ota_next = now + (uint32_t)OTA_CHECK_SEC * 1000UL;
  uint8_t key[32]; if (strlen(OTA_KEY) != 64 || !otaHex(OTA_KEY, 32, key)) { otaStat = "열쇠 없음"; return; }
  static char mf[420]; int n = otaFetchCb("/fw/" DEV_ID ".txt", -1, -1, mf, sizeof mf);
  if (n <= 0) { return; }                                             // 안내문 없음(404) = 올려 둔 펌웨어 없음
  OtaManifest m; int rc = otaParseManifest(mf, key, m);
  if (rc != 0) { otaStat = String("안내문 오류 ") + rc; Serial.printf("[OTA] 안내문 거부 (%d)\n", rc); return; }
  if (strcmp(m.ver, FW_VER) == 0) { if (otaStat.startsWith("받는") || otaStat.startsWith("실패")) otaStat = ""; return; }   // 이미 그 버전
  if (prefs.getString("otabad", "") == String(m.ver)) { otaStat = String("건너뜀(되돌린 버전) ") + m.ver; return; }
  Serial.printf("[OTA] 새 펌웨어 %s (%ld 바이트) 받기 시작\n", m.ver, m.size);
  if (!Update.begin((size_t)m.size)) { otaStat = "실패: 저장 공간"; Serial.println("[OTA] Update.begin 실패"); return; }
  otaStat = "받는 중 0%";
  rc = otaDownload(m, key, "/fw/" DEV_ID ".b64", otaFetchCb, otaSinkCb, otaProgCb);
  if (rc != 0 || !Update.end(true)) { Update.abort(); otaStat = String("실패 ") + rc + " (지금 펌웨어 유지)"; Serial.printf("[OTA] 실패 (%d) — 지금 펌웨어 그대로\n", rc); t_ota_next = millis() + 600000UL; return; }
  prefs.putUChar("otat", 1); prefs.putUChar("otab", 0);
  Serial.printf("[OTA] %s 받기·검증 완료 → 다시 시작\n", m.ver);
  pulseFinish(); net_busy = false; flushDeferred(); delay(300); ESP.restart();
}
#else
void otaBoot(bool) {}
void otaTick() {}
#endif

// =====================================================================
//  ★v9.9-27 터널 안 위치 이어 가기 (내비게이션 앱이 터널에서 하는 방식)
//    위성도, GPS 모듈의 추측항법도 위치를 못 줄 때 — 터널에 '달리면서' 들어간 경우에 한해 —
//    들어갈 때의 속도로, 자이로가 잰 방향을 따라 위치를 계속 밀어 준다. 시간 제한은 15분(또는 20km).
//    · 차가 서면(진동이 없으면) 그 자리에 세운다. 다시 흔들리면 다시 간다.
//    · 위성이 다시 잡히면 그 순간 실제 위치로 바뀐다.
//    · 주차장 안(천천히 들어간 곳)에서는 쓰지 않는다 — 거기는 입구 위치 + 층으로 표시한다.
//    관제에는 '추측항법(터널)' 으로 표시된다.
// =====================================================================
double te_lat = 0, te_lon = 0; float te_spd = 0; uint32_t te_t0 = 0, te_tLast = 0; float te_dist = 0;
void tunnelEstTick() {
  uint32_t now = millis();
  bool real = gf_real_t && (now - gf_real_t) < 3500UL;                 // 실제 위치가 들어오고 있다
  if (real) { te_on = false; if (gps.fix && !gps_est) { te_lat = gps.lat; te_lon = gps.lon; te_spd = gps.spd; } return; }
  if (!te_on) {
    if (!(meas.ctx == caro::CTX_TUNNEL && te_spd >= 20.0f && gf_real_t && (now - gf_real_t) < 10000UL && (te_lat != 0 || te_lon != 0))) return;
    te_on = true; te_t0 = now; te_tLast = gf_real_t; te_dist = 0;
    Serial.printf("[GPS] 터널 진입 — 시속 %.0fkm 로 위치를 이어 간다\n", te_spd);
  }
  if (meas.ctx != caro::CTX_TUNNEL || (now - te_t0) > 900000UL || te_dist > 20000.0f) { te_on = false; return; }   // 15분·20km 를 넘으면 그만둔다
  float dt = (now - te_tLast) / 1000.0f; if (dt < 0.9f) return; te_tLast = now; if (dt > 12.0f) dt = 12.0f;
  float v = imuQuiet ? 0.0f : te_spd, hdg = meas.heading, d = v / 3.6f * dt;
  te_lat += d * cos(hdg * 0.0174532925) / 111320.0;
  te_lon += d * sin(hdg * 0.0174532925) / (111320.0 * cos(te_lat * 0.0174532925));
  te_dist += d;
  gps.fix = true; gps.lat = te_lat; gps.lon = te_lon; gps.spd = v; gps.hdg = hdg; gps.t_fix = now; gps_est = true;
  if (v > 0) rtPush(te_lat, te_lon, v, hdg, false);                    // 경로에도 이어 그린다
}

// =====================================================================
//  ★v9.9-30 위성이 안 잡히는 곳(실내·지하)의 위치 — 와이파이 측량 (caro_wifi.h)
//    · 하늘이 잘 보일 때 : 주변 공유기와 그때의 GPS 위치를 기억한다 (달릴 때 8초, 서 있을 때 60초마다 훑는다)
//    · 위성 신호가 약하거나 없을 때 : 15초마다 훑어서, 기억해 둔 공유기들로 위치를 계산해 그것을 보고한다
//    · 기억은 플래시에 저장한다(바뀐 것이 있고 서 있을 때, 10분에 한 번) → 껐다 켜도 남는다
//    와이파이에 '접속' 하지는 않는다. 주변 공유기의 고유번호·신호 세기만 듣는다.
// =====================================================================
bool wf_ok = false, wf_scanning = false, wf_have = false; uint32_t t_wf_scan = 0, t_wf_pos = 0, t_wf_save = 0;
void wifiInit(bool nvs_ok) {
  WiFi.persistent(false); WiFi.mode(WIFI_STA); WiFi.disconnect(); wf_ok = true;
  static uint8_t buf[2 + WF_N * sizeof(WfAp)];
  if (nvs_ok) { size_t len = prefs.getBytesLength("wfmap"); if (len > 0 && len <= sizeof buf && prefs.getBytes("wfmap", buf, len) == len && wmap.load(buf, (int)len)) Serial.printf("[WIFI] 기억해 둔 공유기 %d개\n", wmap.n); }
}
void wifiTick() {
  if (!wf_ok) return; uint32_t now = millis();
  bool gnssLive = gf_real_t && (now - gf_real_t) < 5000UL;                 // 위성(또는 모듈 추측항법) 위치가 들어오고 있다
  if (wf_scanning) {
    int n = WiFi.scanComplete();
    if (n == WIFI_SCAN_RUNNING) { if (now - t_wf_scan > 15000UL) { WiFi.scanDelete(); wf_scanning = false; } }
    else { wf_scanning = false;
      if (n >= 0) {
        static WfSeen sn[20]; int k = 0;
        for (int i = 0; i < n && k < 20; i++) { const uint8_t* b = WiFi.BSSID(i); if (!b) continue; memcpy(sn[k].mac, b, 6); int r = WiFi.RSSI(i); sn[k].rssi = (int8_t)(r < -127 ? -127 : (r > 0 ? 0 : r)); k++; }
        WiFi.scanDelete(); wf_seenN = k;
        bool gpsGood = gnssLive && gps.fix && !gps_est && !gps_wifi && !gpsWeakSky && dr.fixType >= 3 && dr.hacc > 0 && dr.hacc <= 10.0f && gps.sat >= 7 && gps.spd < 60.0f;
        if (gpsGood) wmap.learn(sn, k, gps.lat, gps.lon);                  // 배운다
        else if (gpsWeakSky || !gnssLive) {                                // 측량한다
          double la, lo; float acc; int used;
          if (wmap.locate(sn, k, la, lo, acc, used)) {
            if (!wf_have || WifiMap::distM(wf_lat, wf_lon, la, lo) > 60.0) { wf_lat = la; wf_lon = lo; }      // 처음이거나 크게 다르면 그대로, 아니면 부드럽게
            else { wf_lat += (la - wf_lat) * 0.4; wf_lon += (lo - wf_lon) * 0.4; }
            wf_acc = acc; wf_used = used; wf_have = true; t_wf_pos = now;
          }
        }
      }
    }
  } else {
    uint32_t period = (gpsWeakSky || !gnssLive) ? 15000UL : (carStill ? 60000UL : 8000UL);
    if (now - t_wf_scan >= period && !net_busy) { t_wf_scan = now; if (WiFi.scanNetworks(true, false, false, 110) != WIFI_SCAN_FAILED) wf_scanning = true; }
  }
  // 위성이 약하거나 없는 동안 : 와이파이로 잰 위치를 쓴다 (2분 넘게 못 재면 그만둔다). 달리는 중·터널 추정 중에는 쓰지 않는다
  bool useW = wf_have && (now - t_wf_pos) < 120000UL && (gpsWeakSky || !gnssLive) && !te_on && gps.spd < 10.0f;
  if (useW) { gps.fix = true; gps.lat = wf_lat; gps.lon = wf_lon; gps.spd = 0; gps.t_fix = now; if (!gps_wifi) Serial.printf("[WIFI] 위성 대신 와이파이 측량 위치 사용 (공유기 %d개, 약 ±%.0fm)\n", wf_used, wf_acc); gps_wifi = true; }
  else { if (gps_wifi) wf_have = false; gps_wifi = false; }
  if (wmap.dirty && carStill && !net_busy && now - t_wf_save > 600000UL) { t_wf_save = now; wmap.dirty = false;
    static uint8_t buf[2 + WF_N * sizeof(WfAp)]; int len = wmap.save(buf, sizeof buf); if (len) prefs.putBytes("wfmap", buf, len); }
}

void setup() {
  t_boot = millis();
  for (int p : {PIN_OPEN, PIN_LOCK, PIN_EMER, PIN_IMMOB, PIN_HORN, PIN_BUZZ, PIN_LED, PIN_LED2}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  // ★맨 먼저 : 시동차단 상태 복원 (부팅하는 동안 시동이 걸리는 구간을 최소화 — 전에는 2초 가까이 풀려 있었음)
  bool nvs_ok = prefs.begin("caro", false);
  act.nvs = nvs_ok;   // ★여기서 바로 정해야 한다. 예전에는 한참 아래에서 정했는데, 그 사이에 부르는
                      //   setGround(1)(기준 기압 저장)이 act.nvs 를 보고 판단하므로 저장이 조용히 건너뛰어졌다.
                      //   그 결과 통신 두절 재시작 때마다 지하 2층 기압을 '1층' 으로 다시 잡는 일이 반복됐다.
  if (nvs_ok && prefs.getBool("immob", false)) { act.immob = true; relay(PIN_IMMOB, true); }
  if (nvs_ok) { bootSeq = prefs.getUInt("boot", 0) + 1; prefs.putUInt("boot", bootSeq); String lc = prefs.getString("lastcmd", String("")); if (lc.length()) { cmdHist[0] = lc; cmdHistN = 1; } }   // 시동차단 릴레이: 부팅 직후엔 OFF(시동 가능) 상태로 두고, 아래에서 저장값이 있으면 복원
  gpio_deep_sleep_hold_dis(); gpio_hold_dis((gpio_num_t)14); gpio_hold_dis((gpio_num_t)27); gpio_hold_dis((gpio_num_t)PIN_M_ONOFF);   // ★깊은 절전에서 깨면 붙잡아 둔 핀을 풀어야 다시 쓸 수 있다
  pinMode(PIN_M_ONOFF, OUTPUT); digitalWrite(PIN_M_ONOFF, LOW);   // ON_OFF 키는 평소 LOW, 켜고 끌 때만 HIGH 펄스 (modemKey)
  pinMode(PIN_M_DTR, OUTPUT); digitalWrite(PIN_M_DTR, LOW);   // DTR LOW = 모뎀 깨어 있음
  pinMode(PIN_M_RI, INPUT);      // 착신 알림 (지금은 안 씀)
  for (int p : {PIN_VBAT, PIN_ACC, PIN_IN1, PIN_IN2}) analogSetPinAttenuation(p, ADC_11db);
  Serial.begin(115200); delay(300); Serial.printf("\n=== CARO %s %s (Firestore %s) ===\n", DEV_ID, FW_VER, FB_PROJECT);
  xTaskCreatePinnedToCore(diagTask, "diag", 2048, NULL, 1, NULL, 0);   // 파란 LED 진단 깜빡임
  if (esp_reset_reason() == ESP_RST_POWERON) {   // ★전원이 들어오면 부저 삐 5번 (전원·펌웨어 정상 확인용). 절전에서 깰 때·자동 재시작 때는 울리지 않는다
    for (int i = 0; i < 5; i++) { digitalWrite(PIN_BUZZ, HIGH); delay(100); digitalWrite(PIN_BUZZ, LOW); delay(100); } }
  {   // 감시 타이머(워치독) — 설정 실패를 조용히 넘기지 않는다
    int wrc;
#if ESP_ARDUINO_VERSION_MAJOR >= 3
    esp_task_wdt_config_t wc = { .timeout_ms = WDT_SEC * 1000, .idle_core_mask = 0, .trigger_panic = true };
    wrc = esp_task_wdt_reconfigure(&wc);
#else
    wrc = esp_task_wdt_init(WDT_SEC, true);
#endif
#if ESP_ARDUINO_VERSION_MAJOR >= 3
    if (wrc != 0) wrc = esp_task_wdt_init(&wc);             // 아직 초기화 전이면 새로 초기화 (3.x 시그니처)
#endif
    int arc = esp_task_wdt_add(NULL);
    wdt_ok = (wrc == 0 && arc == 0);     // 감시 대상 등록까지 성공해야 '켜짐' (등록 실패면 리셋이 안 걸린다)
    if (!wdt_ok) Serial.printf("[WDT] ★설정 실패 (init %d / add %d) — 감시 타이머 없이 동작\n", wrc, arc);
  }
  Wire.begin(PIN_SDA, PIN_SCL, 100000); imuInit(); bmeInit();
  for (int i = 0; i < 6 && env.ok && !(env.p > 300.0f && env.p < 1200.0f); i++) { delay(300); bmeRead(); }   // ★값이 실제로 나올 때까지 읽는다
  if (env.ok) {
    // ★v9.9 측정 코어 설정 : 센서 종류에 맞는 정밀도, 층 단위, 저장해 둔 층고·층 표·주차장 상태
    meas.cfg.sensSigma = (env.kind == 2) ? (bmpChip == 0x50 ? 0.66f : 0.25f) : 0.60f;   // BMP390 ±0.25m / BMP388 ±0.66m / BME280 ±0.6m (상대 정밀도) ★v9.9-6 : BMP388 을 BMP390 값으로 쓰던 것을 바로잡음
    meas.cfg.floorStep = FLOOR_STEP; meas.cfg.floorH = FLOOR_HEIGHT_M; meas.cfg.selfHeatC = BOARD_SELF_HEAT_C;
    { unsigned fh = nvs_ok ? prefs.getUInt("flrh", 0) : 0;      // 그 건물 층고(cm) — 관제에서 setfloorheight 로 넣어 둔 값
      if (fh >= 200 && fh <= 600) { meas.cfg.floorH = fh / 100.0f; Serial.printf("[ENV] 이 건물 층높이 %.2fm 사용\n", meas.cfg.floorH); }
      String fm = nvs_ok ? prefs.getString("flrmap", "") : String("");
      if (fm.length() && meas.parseMap(fm.c_str())) { Serial.printf("[ENV] 이 건물 층 표 %d개 사용\n", meas.mapN);
        meas.mapHasPos = prefs.getBool("fmp", false); meas.mapLat = prefs.getDouble("fmla", 0); meas.mapLon = prefs.getDouble("fmlo", 0); } }
    if (nvs_ok && prefs.getBool("pkv", false)) {                 // 꺼지기 전 주차장 안에 서 있었다 → 같은 층에서 이어 간다
      meas.restorePark(prefs.getFloat("pka", 0), prefs.getFloat("pkf", 1), prefs.getDouble("pkla", 0), prefs.getDouble("pklo", 0), prefs.getBool("pke", false), prefs.getUShort("pks", 0));
      pk_saved = true; pk_saved_alt = prefs.getFloat("pka", 0);
      Serial.printf("[ENV] 주차장 상태 복원 : 높이 %.1fm\n", pk_saved_alt); }
  }
  GPS.setRxBufferSize(2048);   // 통신(최대 수십 초 차단) 동안 NMEA 가 밀리지 않게
  otaBoot(nvs_ok);
  wifiInit(nvs_ok);
  if (nvs_ok && prefs.getBool("gav", false)) { double a_ = prefs.getDouble("gala", 0), o_ = prefs.getDouble("galo", 0); if (fabs(a_) <= 90.0 && fabs(o_) <= 180.0 && (a_ != 0.0 || o_ != 0.0)) gpsAnchorRestore(a_, o_, prefs.getFloat("gaw", 0.04f)); }   // 저장해 둔 정차 위치
  GPS.setRxBufferSize(1024);   // ★v9.9-17 : 기본 256바이트는 통신이 0.3초만 길어져도 넘쳐서 위치 메시지가 깨진다
  gpsWireCheck(nvs_ok);        // ★v9.9 : GPS 수신선이 어느 쪽인지 듣기만 해서 확인 (송신은 하지 않음 — 출력끼리 부딪히지 않는다)
  GPS.begin(9600, SERIAL_8N1, PIN_G_RX, PIN_G_TX);
  gpsConfig();                 // 쓰지 않는 문장(GSV·GSA·VTG·GLL) 끄기 → 통신 중 유실 최소화
  { float k = nvs_ok ? prefs.getFloat("vcal", 1.0f) : 1.0f; vcal = (k >= 0.85f && k <= 1.15f) ? k : 1.0f; }   // 전압 보정 계수 복원(범위 밖이면 무시)
  { unsigned ip = nvs_ok ? prefs.getUInt("inpull", 0) : 0;      // 입력 극성 (JP4·JP5 점퍼와 맞춘 값)
    in_pull[0] = ip & 1; in_pull[1] = (ip >> 1) & 1;
    if (ip) Serial.printf("[IN] 접지식 입력 : IN1=%d IN2=%d\n", in_pull[0], in_pull[1]); }
  readPower(); pw.acc = pw.vacc > ACC_ON_V;
  pw.in1 = in_pull[0] ? !(pw.vin1 > IN_ON_V) : (pw.vin1 > IN_ON_V);
  pw.in2 = in_pull[1] ? !(pw.vin2 > IN_ON_V) : (pw.vin2 > IN_ON_V);   // 첫 판정은 즉시(디바운스 때문에 부팅 직후 가짜 acc_on 이 나가지 않게)
  in1_sent = pw.in1; in2_sent = pw.in2;   // 부팅 당시 상태를 '이미 알린 값' 으로 둔다 (켜자마자 가짜 문열림이 나가지 않게)
  act.t_acc_off = millis(); t_last_motion = millis() - 31000UL; t_last_cmd_seen = millis();   // ★부팅 직후 10분은 3초 주기 (설치 직후 첫 명령이 60초 걸리던 것)   // 부팅 직후엔 "최근 움직임 없음"으로 시작 (판단은 ACC·가속도계가 한다)
  // ★이벤트 제한 타이머를 '이미 그 시간만큼 지난' 것으로 시작. 0 으로 두면 부팅 직후 창 안에서는 사건이 묻힌다
  //   (예: 저전압은 한 시간에 한 번 제한이라, 0 이면 부팅 후 한 시간 동안 저전압 경보가 아예 안 나갔음)
  t_lowbat_ev = millis() - 3600000UL; t_impact = millis() - 30000UL;
  t_over_ev = millis() - 60000UL; t_floor_ev = millis() - 60000UL; t_door_ev = millis() - 5000UL; t_temp_ev = millis() - 3600000UL;
  if (!nvs_ok) Serial.println("[NVS] 저장영역 열기 실패 — 시동차단·비상등 상태가 재부팅 후 유지되지 않음");
  if (prefs.getBool("haz", false)) {
    esp_reset_reason_t rr = esp_reset_reason();
    if (rr == ESP_RST_TASK_WDT || rr == ESP_RST_SW || rr == ESP_RST_PANIC || rr == ESP_RST_INT_WDT || rr == ESP_RST_WDT || rr == ESP_RST_BROWNOUT || rr == ESP_RST_DEEPSLEEP) {
      act.hazard = true; act.hazard_until = millis() + 3000;   // 전원은 살아 있었고 우리만 재시작 → 비상등은 아직 켜져 있다 → 3초 뒤 정상 해제 절차
    } else {
      hazPersist(false);   // 전원이 끊겼다 들어온 경우 : 차량 쪽 비상등 상태를 알 수 없으므로 임의로 누르지 않는다(누르면 오히려 켜질 수 있음)
      haz_unknown = true;   // 관제에 알려서 운영자가 눈으로 확인하게
      Serial.println("[HAZ] 정전 후 부팅 — 비상등 상태 알 수 없음, 관제에서 확인 후 '비상등 해제' 사용");
    }
  }
  const char*& rstName = g_rst;
  { esp_reset_reason_t rr = esp_reset_reason();
    rstName = rr == ESP_RST_BROWNOUT ? "brownout" : rr == ESP_RST_TASK_WDT || rr == ESP_RST_INT_WDT || rr == ESP_RST_WDT ? "wdt" : rr == ESP_RST_PANIC ? "panic" : rr == ESP_RST_SW ? "sw" : rr == ESP_RST_DEEPSLEEP ? "sleep" : rr == ESP_RST_POWERON ? "poweron" : "other"; }
  // ★재시작 원인을 관제에 남긴다 — 시동 걸 때 전압이 6V 대로 내려가면(크랭킹) 5V 변환기(6.5V 하한)가 잠깐 떨어져 brownout 재시작이 날 수 있다.
  //   이 값이 자주 brownout 이면 그 차의 배터리·배선을 봐야 한다는 뜻이다.
  if (modemBoot() && fbLogin()) { sendEvent("boot", fS("fw", FW_VER) + fS("imei", mdm.imei) + fB("immob", act.immob) + fS("rst", rstName)); reportDevice(true); beep(1); }
}

void loop() {
  esp_task_wdt_reset(); gpsPoll(); imuFast(); pulseEnd(); flushDeferred();
  { static uint32_t t_stat = 0;                    // ★v9.9-6 : 10초마다 상태 한 줄 (USB 로 볼 때 정상 동작 확인용)
    if (millis() - t_stat > 10000UL) { t_stat = millis();
      Serial.printf("[상태] LTE 신호 %d | GPS 종류 %d 위성 %d개 오차 %.1fm %s(버림 %lu·재시작 %lu·증폭 %d) %.7f,%.7f | 경로 대기 %d점 | 가속 %.2fg(정지기준 %.3f) %s | 고도 %.2fm 층 %.1f | 서버 %s | %.1fV\n",
        mdm.csq, (int)dr.fixType, gps.sat, dr.hacc, gps.fix ? "잡힘" : "없음", (unsigned long)gps_rej, (unsigned long)gwd.resets, gAgc, gps.lat, gps.lon, rtPending(),
        isfinite(imu.g) ? imu.g : 0.0f, imuG0, mstate, meas.alt, meas.floorCode, fb.ok ? "연결" : "끊김", pw.vbat); } }
  if (beep_req > 0 && !net_busy) { int n = beep_req; beep_req = 0; beep(n, 80); }   // 주차 중 충격 알림음 (통신이 한가할 때)
  static int fast_w = 1;                                                     // ★이번 표본이 대표하는 250ms 칸 수
  { uint32_t el = millis() - t_fast; if (el > 250) { fast_w = (int)(el / 250); if (fast_w > 40) fast_w = 40; t_fast = millis(); sampleFast(); } }
  if (fast_new) {
    fast_new = false;
    float g = imu.g;
    static int sensFail = 0; static uint32_t t_sens_re = 0;
    // ★10초에 한 번은 설정 레지스터까지 확인한다 (응답은 하는데 설정만 날아간 경우를 잡기 위함)
    static uint32_t t_cfg = 0; bool cfgBad = false;
    if (imu.ok && millis() - t_cfg > 10000UL) { t_cfg = millis(); cfgBad = !imuCfgOk(); }
    if (!imu.read_ok || cfgBad || !i2cOk(0x68) || (bmeA && !i2cOk(bmeA))) {       // 센서가 응답을 안 하면 버스를 풀고 다시 초기화 (10초 간격)
      if (++sensFail > 20 && millis() - t_sens_re > 10000) { t_sens_re = millis(); sensFail = 0; i2cRecover(); imuInit(); bmeInit(); }
    } else sensFail = 0;
    static uint32_t t_env_re = 0;      // ★기압센서가 빠지면 bmeA=0 이 되어 위 조건에 안 걸린다 → 따로 1분마다 다시 찾는다
    // ★'응답은 하는데 값이 굳은' 경우도 여기서 되살린다 (env.ok 는 true 라 옛 조건에는 안 걸렸다)
    if ((!env.ok || !envFresh()) && millis() - t_env_re > 60000UL) {
      t_env_re = millis(); bmeInit(); bmeRead();
      if (envFresh()) Serial.println("[ENV] 기압센서 다시 인식");
      else Serial.println("[ENV] ★기압센서 값이 멈춤 — 고도·층 보고 중단");
    }
    int sw = park_napped ? parkSampleWeightMs(park_slept_ms) : fast_w; park_napped = 0; fast_w = 1;   // ★[최종검수] 모뎀 응답 대기(최장 3초)로 표본이 늦으면 그만큼 무겁게 — 전에는 1 로 세어 600초가 실제로는 더 길어졌다   // ★잠에서 깬 직후 표본은 실제로 잔 시간만큼 무겁게 센다
    if (park) park_awake_n++;
    if (pw.vbat > 5.0f && pw.vbat < VBAT_LOW_V) {   // ★5V 이하 = 12V 가 안 들어온 상태(USB 로만 켠 시험) → 저전압으로 보지 않는다 (배터리 차단 판정과 같은 기준)
      if (lowbat_cnt < 30000) lowbat_cnt += sw;
      if (lowbat_cnt >= 12 && !lowbat_sent && millis() - t_lowbat_ev > 3600000UL) {   // 한 시간에 한 번까지만
        t_lowbat_ev = millis(); lowbat_sent = true;
        if (!(fb.ok && sendEvent("lowbat", fD("vbat", pw.vbat, 2)))) queueEvent("lowbat");   // 통신이 끊겨 있으면 큐에 담아 두었다가 복구되면 보냄
      }
    } else if (pw.vbat > VBAT_LOW_V + 0.5f || pw.vbat <= 5.0f) { lowbat_cnt = 0; lowbat_sent = false; }   // 0.5V 올라와야 해제 (문턱에서 왔다갔다 하지 않게)
    static uint32_t t_env = 0;
    if (millis() - t_env > 5000) { t_env = millis();   // (기압 읽기·날씨 흡수는 v9.9 부터 sampleFast + 측정 코어가 한다)
      // 층이 바뀌면 알림 — 층 경계에서 기압이 흔들려도 1분에 1번까지만
      // ★부팅 때 센서 값이 늦게 나와 기준층을 못 잡았으면 여기서 다시 잡는다.
      //   단, 플래시에 쓸 만한 기준 기압이 이미 남아 있으면 건드리지 않는다 (운영자 보정값 보호)
      if (envFresh() && env.groundSet && env.floor != env.lastFloor && millis() - t_floor_ev > 10000UL)   /* ★v9.9 : 층은 주차장 안에서만 바뀌므로 10초 제한이면 충분 */ { env.lastFloor = env.floor; t_floor_ev = millis(); queueEvent("floor"); }
      // ★v9.7 차량 환경 : 기판 온도 감시. 여름 대시보드 아래는 70℃ 를 넘을 수 있다 — 릴레이(SRD 70℃)·PETG 케이스의 한계 근처면 관제에 알린다
      if (envFresh()) {
        if (!overtemp && env.t > OVERTEMP_C && millis() - t_temp_ev > 3600000UL) { overtemp = true; t_temp_ev = millis(); queueEvent("overtemp"); }
        else if (overtemp && env.t < OVERTEMP_C - 10.0f) overtemp = false;
      }
    }
    // (상태 변화·충격·과속 기록 = sampleFast 안에서 처리 — 통신이 오래 걸려도, 모뎀 재기동으로 loop 이 멈춰 있어도 놓치지 않게)
    if (fb.ok) flushEvents();
    // 배터리 방전 보호 : 시동 꺼진 채 전압이 계속 낮으면 모뎀을 끄고 깊은 절전 (차가 안 걸리는 사태 방지)
    // ★예전에는 '600초 연속' 을 요구했는데, 모뎀이 1분마다 0.3~0.5A 를 당길 때마다 전압이 잠깐 내려갔다 올라오면서
    //   타이머가 매번 0 으로 돌아가 조건이 영영 안 찼다. 즉 배터리 보호가 사실상 동작하지 않았다.
    //   저전압 경보와 같은 방식(샘플 세기 + 복귀 여유)으로 바꾼다. 250ms 주기이므로 4샘플 = 1초.
    // ★★이 세는 일은 반드시 이 블록(250ms 주기) 안에 있어야 한다. 밖에 두면 loop() 한 바퀴(5~8ms)마다 세어
    //   600초로 정해 둔 값이 실제로는 15초가 된다 — 모뎀 송신으로 전압이 잠깐 처지기만 해도 차가 잠들어
    //   손님이 문을 못 여는 사고가 난다. (v9.6 에서 잡음)
    if (!pw.acc && pw.vbat > 5.0f && pw.vbat < VBAT_CUT_V) { if (cut_cnt < 100000) cut_cnt += sw; }
    else if (pw.acc || pw.vbat > VBAT_CUT_V + 0.3f) cut_cnt = 0;
  }
  if (cut_cnt >= (int)(VBAT_CUT_SEC * 4)) {
    {
      cut_cnt = 0;
      if (act.hazard) hazardOff();        // ★절전 들어가기 전에 비상등부터 끈다 (예전에는 켜진 채로 30분 잠들었음)
      sendEvent("lowbat_sleep", fD("vbat", pw.vbat, 2) + fB("immob", act.immob));
      setImmob(act.immob);                       // 현재 상태를 플래시에 다시 확실히 기록
      modemPower(false); delay(200);
      gpsSleep();                                 // ★GPS 도 재운다 (재검수: 모뎀만 끄고 GPS 수십 mA 는 켜 둔 채 30분 잤다)
      flushDeferred();                            // 미뤄 둔 비상등 기록을 잠들기 전에 반드시 쓴다
      esp_sleep_enable_timer_wakeup(30ULL * 60 * 1000000ULL);
      if (act.immob) {                           // ★시동차단 중 : 깊은 절전은 GPIO5 가 풀려 K4 가 떨어진다 → 얕은 절전으로 접점 유지
        Serial.println("[PWR] 배터리 보호 — 시동차단 유지(얕은 절전) 30분");
        pulseFinish();                        // ★붙여 둔 접점을 확실히 떼고 잠든다
        esp_task_wdt_delete(NULL);            // ★감시 타이머를 떼지 않으면 60초 만에 깨거나 리셋된다
        esp_light_sleep_start();
        // ★다시 붙일 때 실패하면 감시 타이머가 없는 상태 → 관제에 wdt:false 로 알려 눈에 띄게 한다
        if (esp_task_wdt_add(NULL) != 0) { wdt_ok = false; Serial.println("[WDT] ★절전에서 깬 뒤 감시 타이머 재등록 실패"); }
        esp_task_wdt_reset(); cut_cnt = 0; fb.ok = false; mdm.net = false; sslHost = ""; fbResetBackoff(); gpsWake();   // ★모뎀을 껐으므로 net 도 false — 안 그러면 복구 판단이 3분 늦는다   // 깨어나면 모뎀부터 다시 (연결 감시가 재기동함)
        relay(PIN_IMMOB, true);                  // 혹시 모를 상태 흐트러짐 대비 재확인
      } else {
        Serial.println("[PWR] 배터리 보호 — 30분 깊은 절전 후 다시 확인");
        pulseFinish();                        // ★붙여 둔 접점을 확실히 떼고 잠든다
        // ★[최종검수] 깊은 절전 중 핀이 떠서 GPS TX 가 Low 로 보이면 GPS 가 'UART 깨우기' 로 깨어 30분 동안 수십 mA 를 먹고,
        //   ON_OFF 가 떠서 High 로 보이면 모뎀이 켜질 수 있다 → 지금 레벨(UART 유휴 High / ON_OFF Low)을 잠든 동안 붙잡아 둔다
        gpio_hold_en((gpio_num_t)PIN_G_TX); gpio_hold_en((gpio_num_t)PIN_M_ONOFF); gpio_deep_sleep_hold_en();
        esp_deep_sleep_start();
      }
    }
  }
  otaTick();
  if (ESP.getFreeHeap() < 40000) { Serial.println("[MEM] 여유 메모리 부족 → 재시작"); pulseFinish(); net_busy = false; flushDeferred(); delay(100); ESP.restart(); }   // 메모리 조각이 심해지면 조용히 이상해지므로 차라리 재시작
  if (act.hazard && (int32_t)(millis() - act.hazard_until) > 0) hazardOff();   // 30초 뒤 자동 해제
  bool drive = pw.acc || moving;
  bool lowbat = (!pw.acc && pw.vbat < VBAT_LOW_V && lowbat_cnt >= 12);
  uint32_t period = (drive ? TEL_PERIOD_MOVING : (lowbat ? TEL_PERIOD_LOWBAT : (park ? PARK_REPORT_SEC : TEL_PERIOD_PARKED))) * 1000UL;
  bool garageMove = (meas.ctx == caro::CTX_CAND || meas.ctx == caro::CTX_PARK) && !carStill && meas.inSec < 1200;   // ★v9.9-17 : 주차장 안 3초 보고는 들어온 뒤 20분까지만 (오판 때 몇 시간씩 5초마다 보고하던 것)
  if ((garageMove || meas.trackPending() > 20 || rtPending() > 60) && period > TEL_PERIOD_GARAGE * 1000UL) period = TEL_PERIOD_GARAGE * 1000UL;   // 밀린 궤적이 있으면 그것부터 3초 간격으로 내보낸다
  if (millis() - t_last_tel > period) {
    String c = at("AT+CSQ", 1500); { String q = between(c, "+CSQ: ", ","); mdm.csq = q.length() ? q.toInt() : 99; }   // 99 = 모름 (0 은 '최악 신호' 라는 뜻이라 구분해야 함)
    bool withTel = drive || garageMove || rtPending() > 0 || (++parkedCount % TEL_LOG_PARKED_EVERY == 0);   // 보낼 경로가 남아 있으면 기록 문서를 만든다
    if (!reportDevice(withTel)) { uint32_t retry = period > 15000UL ? 15000UL : period; if (lowbat) retry = period; t_last_tel = millis() - (period - retry); }   // 실패 시 재시도 간격(저전압일 땐 그대로 길게)
  }
  {   // 명령 확인 주기 : 평소 CMD_POLL_SEC, 시동 꺼진 채 오래 조용하면 CMD_POLL_IDLE_SEC 로 늘림 (통신량·대기전류 절감)
    bool idle = !drive && (millis() - t_last_cmd_seen > CMD_IDLE_AFTER_SEC * 1000UL);
    uint32_t pollMs = (park ? PARK_CMD_SEC : (idle ? CMD_POLL_IDLE_SEC : CMD_POLL_SEC)) * 1000UL;
    cmdMaxAgeSec = CMD_MAX_AGE_SEC + pollMs / 1000UL + (park ? PARK_NAP_SEC : 0) + 5;   // 확인 주기만큼 늦게 본 명령은 '오래된 명령' 이 아니다
      if (fb.ok) {   // ★실행 도중 리셋된 명령이 '접수됨' 에서 멈춰 있지 않게 정리
      static bool inflight_done = false;
      if (!inflight_done && act.nvs) { String fl = prefs.getString("inflight", String(""));
        if (fl.length() > 4) { setCmdStatus(fl, "failed", "device reset during execution"); }
        prefs.putString("inflight", ""); inflight_done = true; }
    }
    if (fb.ok && millis() - t_last_cmd > pollMs) { t_last_cmd = millis(); pollCommands(); }
  }
  // 연결 감시 : 30분 연속 실패 → 모뎀 재기동, 2시간 → 재부팅
  static uint32_t t_fail0 = 0, t_down0 = 0;   // t_fail0 = 모뎀 재기동용, t_down0 = 재부팅용(모뎀 재기동으로 초기화되지 않음)
  if (!fb.ok) {
    if (!t_fail0) { t_fail0 = millis(); if (!t_down0) t_down0 = millis(); }
    digitalWrite(PIN_LED2, LOW);
    if (millis() - t_down0 > 7200000UL) { pulseFinish(); net_busy = false; flushDeferred(); ESP.restart(); }                     // 2시간 내내 연결 실패 → 무조건 재부팅 (먼저 판단해야 아래에서 빠져나가도 실행됨)
    static uint32_t t_retry = 0;
    if (millis() - t_retry > 30000) { t_retry = millis();
      uint32_t reboot_after = mdm.net ? 180000UL : 60000UL;   // 3분 이상 연결이 안 되면 모뎀을 다시 켠다 (예전 30분 → 문 열기 명령이 그동안 만료됨)
      if (millis() - t_fail0 > reboot_after) {
        // ★v9.9-8 : 망을 '찾는 중' 인 모뎀을 껐다 켜면 찾기가 처음부터 다시 시작된다.
        //   로밍 유심은 전원을 넣고 처음 붙는 데 몇 분이 걸릴 수 있는데, 예전에는 2분 기다리고 1분 뒤에 꺼 버려서 영영 못 붙었다.
        //   모뎀이 대답하고 아직 망에 못 붙은 상태면 끄지 않고 이어서 기다린다 (최대 5번 ≈ 15분, 그래도 안 되면 그때 껐다 켠다).
        static uint8_t soft_n = 0;
        bool searching = !mdm.net && atOk("AT", 500);
        if (searching && soft_n < 5) { soft_n++; Serial.printf("[MDM] 통신망 찾는 중 — 끄지 않고 계속 기다림 (%d/5)\n", soft_n); }
        else { soft_n = 0; modemPower(false); delay(2000); }
        mdm.net = false;
        bool booted = modemBoot();
        if (booted) soft_n = 0;
        t_fail0 = millis();          // ★재기동이 끝난 뒤에 시각을 찍는다 (예전엔 시작 시각이라 4분 걸리면 곧바로 또 재기동)
        fbResetBackoff();
        if (!booted) Serial.println("[MDM] 재기동 실패 — 로그인은 한 번 시도해 본다(늦게 등록됐을 수 있음)");
      }
      if (fbLogin()) { t_fail0 = 0; t_down0 = 0; sendEvent("reconnect"); reportDevice(true); } }
  } else { t_fail0 = 0; t_down0 = 0; }
  // ★v9.9 : 주차장 안에 세워 둔 상태를 플래시에 남긴다 — 전원이 끊겼다 켜져도(배터리 보호 절전 포함) 같은 층에서 이어 간다
  if (act.nvs && !net_busy && millis() - t_pk_chk > 15000UL) { t_pk_chk = millis();
    if (ga_clear) { ga_clear = false; if (ga_pok) { prefs.putBool("gav", false); ga_pok = false; } }   // ★v9.9-14 : 떠났으면 저장해 둔 정차 위치를 지운다
    if (ga_dirty && ga_on) { ga_dirty = false;            // 정차 위치(닻) 저장 — 재부팅 뒤에도 같은 자리. 1.5m 넘게 달라졌을 때만 적는다(플래시 수명)
      if (!ga_pok || gpsDistM(ga_plat, ga_plon, ga_lat, ga_lon) > 1.5) {
        prefs.putDouble("gala", ga_lat); prefs.putDouble("galo", ga_lon); prefs.putFloat("gaw", (float)(gf_w > 4.0 ? 4.0 : gf_w)); prefs.putBool("gav", true);
        ga_pok = true; ga_plat = ga_lat; ga_plon = ga_lon; } }
    if (meas.inPark && carStill && (!pk_saved || fabsf(meas.alt - pk_saved_alt) > 0.3f)) {
      prefs.putFloat("pka", meas.alt); prefs.putFloat("pkf", meas.floorCode); prefs.putDouble("pkla", meas.entLat); prefs.putDouble("pklo", meas.entLon);
      prefs.putBool("pke", meas.entValid); prefs.putUShort("pks", meas.session); prefs.putBool("pkv", true); pk_saved = true; pk_saved_alt = meas.alt;
    } else if (!meas.inPark && meas.ctx == caro::CTX_OUT && pk_saved) { prefs.putBool("pkv", false); pk_saved = false; }
  }
#if PARK_ENABLE
  parkService();
#endif
  delay(2);
}

// =====================================================================
//  ★v9.7 주차 절전 — 차량 배터리 방전 방지
//    절전 없이 두면 약 0.1A 가 계속 흘러(2.4Ah/일) 2주 주차한 차의 배터리가 위험하다.
//    GPS 백업모드 + ESP32 얕은 잠(20초 단위, 타이머로 깸) + 모뎀 eDRX 로 대기전류를 1/3 이하로 줄인다.
//    얕은 잠이라 릴레이 출력(시동차단 K4 포함)은 그대로 유지되고, 깨면 millis() 도 이어진다.
// =====================================================================
void parkEnter() {
  park = true; t_park = millis(); park_awake_n = 0;
  t_last_tel = 0;                             // ★[최종검수] 들어가자마자 park:true 를 보고 — 안 하면 관제가 150~300초 동안 '오프라인' 으로 본다
  gps_recfg = false;                          // ★같은 바퀴에서 세워진 재설정 요청이 잠든 GPS 를 다시 깨우지 않게
  gpsSleep();
  led(0); digitalWrite(PIN_LED2, LOW);
  Serial.println("[PARK] 주차 절전 시작 (GPS 백업모드, 20초 단위 얕은 잠)");
  queueEvent("park");
}
void parkExit(const char* why) {
  park = false; park_napped = 0; t_unpark = millis() | 1;
  gpsWake();
  Serial.printf("[PARK] 절전 해제 (%s)\n", why);
  queueEvent("unpark");
  t_last_tel = 0; t_last_cmd = 0;   // 깨자마자 보고·명령 확인
}
void parkNap() {
  pulseFinish();                              // 붙여 둔 접점이 있으면 정해진 시간을 채우고 뗀다
  Serial.flush();
  esp_sleep_enable_timer_wakeup((uint64_t)PARK_NAP_SEC * 1000000ULL);
  esp_task_wdt_delete(NULL);                  // 감시 타이머는 잠자는 동안 멈춘다 (안 떼면 60초 만에 리셋)
  uint32_t t0 = millis();
  esp_light_sleep_start();
  park_slept_ms = millis() - t0;              // 실제 잔 시간 (거부되면 0 근처)
  if (esp_task_wdt_add(NULL) != 0) wdt_ok = false;
  esp_task_wdt_reset();
  park_napped = 1; park_awake_n = 0; t_fast = 0;   // 깬 직후 바로 전압·가속도를 읽는다
  imuMotionLatched();                         // ★잠자는 동안 가속도계가 스스로 잡아 둔 움직임(문콕·견인)을 회수한다
}
void parkService() {
  uint32_t now = millis();
  uint32_t motionAge = now - t_last_motion, cmdAge = now - t_last_cmd_seen;
  if (!park) {
    if (parkShouldEnter(pw.acc, motionAge, cmdAge, act.hazard, pulsePin >= 0, evqN, fb.ok)) parkEnter();
    return;
  }
  if (parkShouldExit(pw.acc, motionAge, cmdAge, fb.ok)) { parkExit(pw.acc ? "ACC" : (motionAge < 2000UL ? "motion" : (!fb.ok ? "link" : "cmd"))); return; }
  // 할 일이 코앞이면 자지 않는다 (명령 확인·상태 보고·보관 사건·소리·접점)
  bool cmdDue = now - t_last_cmd > (uint32_t)PARK_CMD_SEC * 1000UL - 1000UL;
  bool lowb = (!pw.acc && pw.vbat < VBAT_LOW_V && lowbat_cnt >= 12);
  uint32_t repSec = lowb ? TEL_PERIOD_LOWBAT : PARK_REPORT_SEC;                   // loop() 의 보고 주기와 같은 값 (저전압이면 10분)
  bool repDue = now - t_last_tel > repSec * 1000UL - 1000UL;
  if (park_awake_n < 3) return;                                 // ★ACC 디바운스(3회 연속)가 끝나기 전에는 다시 자지 않는다 — 시동 켜짐을 3번 잠(60초) 뒤에 알던 결함
  if (cmdDue || repDue || evqN > 0 || beep_req > 0 || pulsePin >= 0 || net_busy || gps_recfg || haz_nvs >= 0) return;
  parkNap();
}
