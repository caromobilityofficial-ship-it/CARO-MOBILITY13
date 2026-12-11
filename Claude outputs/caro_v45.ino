/* ============================================================
   ★★ CARO v45 (정밀 측정판, 시험기용) — v44_3 에서 바뀐 것 ★★
     1. 층은 주차장 안에서만 센다 (caro_measure.h). v44_3 은 위성이 약해 좌표를 버리는 순간을 '실내' 로 봐서
        골목 언덕·빌딩 숲에서 층이 올라갔다. 이제 '위치 정확도' 와 '하늘이 보이는가' 를 따로 판단한다.
     2. 기압 100ms 마다 읽기 + 16배 오버샘플링 + 온도 보정 고도식 + 정지 중 기압 흐름 제거
     3. 자이로 : 센서가 어떤 자세로 붙어 있어도 수직축 회전을 구한다 (예전엔 gz 만 → 눕혀 달았을 때만 맞음)
     4. GPS : 문장 체크섬 확인(깨진 문장이 위치를 튀게 함), 주행 중 HDOP 4 / 정차 중 2.5, 추측항법(품질 6) 위치 사용,
              차량용 모델·고도각 10° 설정 전송(ESP32 D17 → GPS RX 를 이으면 적용)
     5. 주차장 안 1초 간격 궤적(ptrk)·입구 기준 위치·정밀 고도(±오차)·신뢰도 전송 → 관제 '주차장 원기둥'
     6. 주차장 상태 플래시 보관 (재부팅해도 같은 층)
     7. 주행 중 언덕은 층이 아니라 '주행 고도(roadAlt)·경사(grade)' 로 따로 보고
   ※ 이 폴더에 caro_measure.h 가 같이 있어야 컴파일된다.
   ------------------------------------------------------------
   CARO v44_3 (v30 기반) — GPS 정확도 강화: 위성5+·HDOP≤2.5만 채택, 정차 중 위치 고정 / 실외/실내 자동판별 + 실시간 관제 + LTE 원격OTA
   ------------------------------------------------------------
   [v30 핵심]
     · 실외(GPS fix)=항상 지상, 실내(GPS 끊김)에서만 층 측정 → 도로 주행을 '16층'으로 오인 안 함
     · 충격 오탐 정리: 정지 0.45g/주행 1.5g, 재무장 3초, 진짜 최대세기(g) 기록
     · 주행 중 1초 단위 리포트 + 속도 항상 전송 → 지도·속도 실시간 갱신
     · 층보정(setfloor)·기준초기화(resetfloor) 즉시 반영
     · LTE 무선 펌웨어 업데이트(OTA): 대시보드 update 명령 → .bin 자가 다운로드·재부팅
     · 듀얼코어: 센서=코어1(안 멈춤) / 모뎀=코어0
   ------------------------------------------------------------
   CARO — 원격제어 + GPS + 고도/층수 + 자이로 + 관제전송 (통합)
   ------------------------------------------------------------
   한 펌웨어에서 전부 동시에:
     ① 모뎀 자동전원(PWRKEY 자동) → LTE → Firebase 로그인
     ② 앱 버튼 → 릴레이 (unlock D25 / lock D26 / hazard D33 3회)
     ③ 관제 대시보드로 전송(devices/CARO-001):
        · lat/lng (GPS 위치)  · alt (기압계 고도=층수/높이)
        · fuel (※데모용 고정값 — 실제는 OBD-II 필요) · status/lastSeen
     ④ 자이로(MPU6050) 시리얼 출력(살아있는지 확인)
   ------------------------------------------------------------
   [라이브러리] Adafruit BME280 Library (+ Adafruit Unified Sensor)
   ------------------------------------------------------------
   [배선]
     LTE   : TEL0124 데이터 → D27(RX)/D14(TX), IOREF→3V3, GND공유, 2A전원
     PWRKEY: ESP32 D13 → TEL0124 PWRKEY 버튼 신호쪽
     릴레이: D25/D26/D33 → 817 → 릴레이
     I2C   : SDA=21, SCL=22 (MPU6050 0x68 · 기압계 0x76)
     GPS   : GPS TX → ESP32 D16(RX2), VCC 5V, GND
   [주의] GPS는 실내/지하 위성 못잡음 → 창가/실외에서 fix 확인!
   ============================================================ */

#define TINY_GSM_MODEM_SIM7600
#define SerialAT Serial1
#define SerialMon Serial
#define TINY_GSM_RX_BUFFER 1024
#include <TinyGsmClient.h>
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BME280.h>
#include <Update.h>          // ★ LTE 원격 OTA(펌웨어 무선 업데이트)
#include <Preferences.h>     // ★v45 주차장 상태 보관
#include "caro_measure.h"    // ★v45 정밀 측정 코어

#define FW_VERSION "caro-v45.1"  // ★ 펌웨어 버전(대시보드 표시·업데이트 판단용). 새로 구울 때마다 올려주세요.
// [v43] ①지하차도/터널 구분: 빠르게 달리다 GPS 끊기면 도로로 보고 1F 유지(대심도 지하도로를 '지하10층'으로 오인하던 문제 차단).
//       ②추측항법(dead reckoning): 터널 안에서도 마지막 방향·속도로 위치를 이어 추정 → 와드가 차량 네비처럼 계속 이동. gsrc="dr".
// [v41] 충격/기록 이벤트에 moving(주행중=true/주차중=false) 플래그 기록 → 대시보드가 '주차중 충격=뺑소니 의심' 구분.
// [v42] 층 오탐 차단: ①주행 관성 홀드(최근 45초 움직였으면 GPS 끊겨도 1F) ②층 변화 5초당 1층 제한 → 도로 '7층/B1' 허깨비 제거.

const char APN[]="lte.ktfwing.com";
#define MODEM_RX 27
#define MODEM_TX 14
#define MODEM_BAUD 115200

const char* FB_API_KEY="AIzaSyBSFjVMeA0-7Y5OvITqIRtLpho-wH_YqTk";
const char* FB_PROJECT="caro-mobility-prod";
const char* DEV_EMAIL="device-caro001@caro.local";
const char* DEV_PASS ="CaroDevice2026!1";
const char* DEVICE_ID="CARO-001";
const char* H_AUTH="identitytoolkit.googleapis.com";
const char* H_FS ="firestore.googleapis.com";

// ── 릴레이 ──
#define PIN_OPEN   25
#define PIN_LOCK   26
#define PIN_HAZARD 33
#define RELAY_ON  HIGH
#define RELAY_OFF LOW
// ── PWRKEY 자동제어 ──
#define PIN_PWRKEY 13
// ── 센서 ──
#define GPS_RX 16          // GPS TX → ESP32 D16 (RX2)
HardwareSerial GPS(2);
const int MPU=0x68;

// ── 연료량 (데모용) ──
// ※ 실제 차량 연료는 ESP32가 못 읽음 → OBD-II/연료센더선 필요.
//   데모에서 연료칸 채우려는 고정값. 필요없으면 SEND_FUEL 0 으로.
#define SEND_FUEL   1
#define FUEL_DEMO   72     // % (데모용 고정)

Adafruit_BME280 bme;
caro::Measure      meas;      // ★v45 정밀 측정 코어 (센서코어만 쓴다)
caro::YawEstimator yawEst;    // ★v45 수직축 회전 (장착 자세 무관)
Preferences prefs; bool nvsOK=false; bool pkSaved=false; float pkSavedAlt=0; uint32_t tPkChk=0;
volatile uint32_t trkAckSeq=0; volatile bool trkAckReq=false;   // 모뎀코어 → 센서코어 : 궤적 전송 완료 알림
bool   bmeOK=false;
float  baseP=0;            // 부팅지점 기준 기압
double altRel=0;           // 부팅지점 대비 상대 고도(m)
// ── 지상 기준 자동 학습(지하/지상 자동 판별) ──
//   GPS는 실외(지상)에서만 잡힘 → 처음 fix되는 순간의 고도를 '진짜 지상(1F)'으로 기준삼아,
//   부팅을 지하에서 했어도 절대 층수를 자동 보정. 부팅 후 한동안 GPS 못 잡으면 지하로 추정.
uint32_t _gpsRawMs=0;          // ★v45 마지막으로 GGA 를 받은 시각
uint32_t bootMs=0;             // 부팅 시각(지하 추정 타이머)

TinyGsm modem(SerialAT);
String idToken="";
String lastCmdId="";
bool  netReady=false, fsOpen=false, gPeerClosed=false;
int   failStreak=0;
uint32_t lastReport=0, lastPoll=0, lastSensorPrint=0, lastBme=0;
uint32_t cmdPollEvery=4000;   // ★ 명령 폴링 간격(적응형): 정상 4초, 429/실패 시 백오프로 늘어남
int      g_lastPollHttp=200;  // ★ 마지막 명령폴링 HTTP 상태(429 백오프 판단용)

// ── 센서 상태 ──
bool   mpuOK=false;
String gline="";
double gpsLat=0, gpsLng=0;
int    gpsSats=0, gpsQual=0;
double gpsHdop=99.0;        // ★v44_3 수평정밀도(HDOP) — 작을수록 정확(1 이하 우수, 2.5 넘으면 버림)
bool   gpsDrOnly=false;     // ★v45 지금 좌표가 추측항법(위성 없이 NEO-M8U 가 계산)인가
int    gpsRawQual=0;        // ★v45 GGA 품질 그대로 (0 없음 / 1·2 위성 / 6 추측항법)
double gpsAltMsl=NAN;       // ★v45 위성 해발고도(m)
double gpsRawLat=0, gpsRawLng=0, gpsRawSpeed=0;   // ★v45 걸러내기 전 값 — 실외/실내 판단용 (위치 보고에는 걸러낸 값만 쓴다)

// ── 자이로 방향(회전) ──
//   램프 돌면서 오르내릴 때 회전을 관제에 보여주기 위함.
//   gz(수직축) 적분 → heading(0~360°), yawRate(현재 회전속도 °/s)
double heading=0;          // 누적 방위(시작=0)
float  yawRate=0;          // 현재 회전속도 °/s
float  gzBias=0;           // 자이로 Z 영점(정지 때 평균)
uint32_t lastGyroMs=0;
double lastRepAlt=0;       // 직전 리포트 때 고도(움직임 감지용)

// ── 충격(진동)·과속 감지 ──
float  prevAccMag=1.0;     // 직전 가속도 크기(g)
float  shockPeak=0;        // 최근 충격 세기(g) — 관제에 전송
bool   impactFlag=false;   // 충격 감지 래치(리포트 시 전송 후 해제)
float  lastJerk=0;         // 직전 가속도 변화량(움직임 판단용)
#define SHOCK_G   0.45     // 이 이상 순간 변화(g)면 충격으로 간주(값↓ = 민감도↑). 0.8→0.45 상향
double gpsSpeed=0;         // GPS 속도(km/h, 5km/h미만은 0처리)
double lastMoveSpeed=0;    // ★ v43: 마지막으로 GPS가 잡혔을 때의 속도(km/h). GPS 끊긴 뒤 '지하차도(빠름) vs 주차램프(느림)' 판별 + 추측항법 속도에 사용.
#define TUNNEL_SPD_KMH 25  // 이 속도 이상으로 달리다 GPS가 끊기면 = 도로/지하차도로 간주(층수 안 셈, 1F 유지). 주차램프는 보통 20km/h 미만 서행.
double gpsCourse=0;        // GPS 진행방향(도, 참북 기준) — 자이로 드리프트 보정용
bool   gpsCourseValid=false;
#define SPEED_LIMIT 80     // km/h 이상이면 과속 플래그(도로/구역 맞게 조정)
#define SPEED_DEADBAND 5   // km/h 미만은 정지로 간주(GPS 노이즈 제거)

// ── 정지 감지(드리프트 제거 핵심) ──
bool     stationary=true;      // 정지 상태면 방향적분 멈춤 + 기압 재영점
uint32_t lastMotionMs=0;       // 마지막 '진짜 움직임' 시각
uint32_t lastRezeroMs=0;       // 자이로 영점 재보정 시각
#define  STILL_MS 3000         // 이 시간 움직임 없으면 정지로 판정

// ── 데이터 수집(기록) ──
uint32_t lastLogMs=0;          // telemetry 주기기록 타이머
uint32_t logSeq=0;             // 로그 문서 ID 시퀀스
#define  LOG_EVERY 60000       // 60초마다 주기 기록(telemetry)
float    lastFloorLogged=-999; // 층 변화 감지용(반층 0.5단위 포함)
bool     wasOver=false;        // 과속 진입 감지용
bool     impactLogged=false;   // 충격 중복기록 방지

// ============ 듀얼코어 공유상태: 모뎀=코어0(netTask) / 센서=코어1(loop) ============
//   원칙: 센서 관련 변수(고도·좌표·방향·층·충격…)는 '센서코어만 쓰기(single-writer)'.
//   모뎀코어는 스냅샷(g_snap)을 스핀락으로 원자적으로 복사해 읽기만 한다 → double 값 찢김(tearing) 원천봉쇄.
//   층보정 같은 모뎀코어→센서코어 지시는 우편함(calReq/resetReq)으로 넘겨 센서코어가 실제 변수에 반영.
portMUX_TYPE telMux = portMUX_INITIALIZER_UNLOCKED;
struct Telem {
  double gpsLat, gpsLng, absAlt, heading, gpsSpeed, lastMoveSpeed;
  // ★v45 정밀 측정값
  float  altErr, vz, relE, relN, pathM, turnDeg, hdop, roadAlt, grade, elev;
  int    floorConf; uint32_t inSec, trkEnd; uint16_t psess;
  bool   inPark, relOk, entOk, lift, gpsDr; double entLat, entLng;
  char   ctx[10]; char trk[420];
  float  yawRate, shockPeak, evtPeak;
  uint32_t impactCount;         // 충격 상승엣지마다 +1 (감소 안 함 → 유실 없는 ack 기반 전송)
  int    gpsQual, gpsSats;
  float  floor;                 // ★ 반층(0.5단위) 지원 위해 float. 정수층=1.0/2.0…, 반층=1.5/-0.5 등
  bool   bmeOK, mpuOK, groundSet, stationary;
  char   env[24];               // "지하(추정)"=14바이트 등 한글 다바이트 안전하게 담도록 넉넉히
} g_snap;                       // 센서코어가 발행 → 모뎀코어가 복사해서 사용
volatile bool calReq=false, resetReq=false;   // 모뎀→센서 층보정 우편함
volatile float calFloor=1;    // ★ 반층 지원: 관리자가 "1.5F","B1.5" 보정 시 0.5단위 값
uint32_t g_impactCount=0;       // 센서코어 전용 카운터
bool     _impPrev=false;        // 충격 상승엣지 검출용
uint32_t _lastImpactMs=0;       // 마지막 충격 확정 시각(재무장 간격용)
float    g_evtPeak=0;           // 최근 확정된 충격의 '진짜 최대 세기'(감쇠 안 함, 이벤트 기록용)

// ============ PWRKEY ============
void modemPress(uint32_t ms){
  pinMode(PIN_PWRKEY, OUTPUT_OPEN_DRAIN);
  digitalWrite(PIN_PWRKEY, LOW);   delay(ms);
  digitalWrite(PIN_PWRKEY, HIGH);
  pinMode(PIN_PWRKEY, INPUT);
}

// ============ 센서 (GPS · 자이로) ============
// ★ 바이트 순서 보장: 예전 'Wire.read()<<8 | Wire.read()'는 두 read의 평가순서가 미정의(UB)라
//   컴파일러에 따라 상/하위 바이트가 뒤집혀 센서값이 통째로 깨질 수 있었음 → 명시적으로 상위 먼저 읽음
static inline int16_t rd16(){ uint8_t h=Wire.read(); uint8_t l=Wire.read(); return (int16_t)((h<<8)|l); }
// ★ 층수 번호(히스테리시스): 지상=1,2,3…  지하는 0=B1, -1=B2 … (대시보드 floorCode 규약과 일치).
//   기압계 미세 노이즈로 경계(예: 4F/5F=11.55m) 근처에서 층이 튀던 문제를 막음 —
//   현재 층에서 경계를 0.6m 이상 '확실히' 넘어야 다음 층으로 바뀜(빠른 다층 이동은 while로 따라감).
//   예전 시리얼이 1층을 '0층'으로 찍던 +1 누락도 이 함수로 통일 해결.
// ★v45 : 층 판정·층고 학습·지상 기준은 전부 caro_measure.h 가 한다. 아래 세 함수는 예전 이름 그대로 남긴 창구.
double absAltNow(){ return meas.alt; }              // 입구(지상) 대비 높이(m). 실외에서는 0
float  floorNum(){ return meas.floorCode; }         // 1=1F … / 0=B1, -1=B2 …  (주차장 안에서만 1 이 아닌 값)
const char* envStr(){ return meas.envStr(); }       // 실외 / 실내 확인중 / 주차장 / 터널·지하차도
// 센서코어(코어1)가 매 루프 최신 텔레메트리를 스냅샷으로 '발행'. floorNum/absAltNow/envStr 모두 코어1에서 계산.
void publishSnap(){
  Telem s;
  s.gpsLat=gpsLat; s.gpsLng=gpsLng; s.absAlt=absAltNow(); s.heading=heading; s.gpsSpeed=gpsSpeed; s.lastMoveSpeed=lastMoveSpeed;
  s.yawRate=yawRate; s.shockPeak=shockPeak; s.evtPeak=g_evtPeak; s.impactCount=g_impactCount;
  s.gpsQual=gpsQual; s.gpsSats=gpsSats; s.floor=floorNum();
  s.bmeOK=bmeOK; s.mpuOK=mpuOK; s.groundSet=(meas.ctx!=caro::CTX_UNKNOWN); s.stationary=stationary;
  const char* e=envStr(); strncpy(s.env,e,23); s.env[23]=0;
  s.heading=meas.heading;
  s.altErr=meas.altErr; s.vz=meas.vz; s.floorConf=meas.floorConf; s.inPark=meas.inPark; s.relE=meas.relE; s.relN=meas.relN; s.relOk=meas.relValid;
  s.pathM=meas.pathM; s.turnDeg=meas.turnDeg; s.inSec=meas.inSec; s.psess=meas.session; s.lift=meas.lift; s.hdop=(float)gpsHdop; s.gpsDr=gpsDrOnly;
  s.entOk=meas.entValid; s.entLat=meas.entLat; s.entLng=meas.entLon;
  s.roadAlt=meas.roadAlt; s.grade=meas.grade; s.elev=meas.elev;
  strncpy(s.ctx,meas.ctxStr(),9); s.ctx[9]=0;
  s.trkEnd=meas.trackSeqEnd(); meas.trackTake(s.trk,sizeof s.trk);
  taskENTER_CRITICAL(&telMux); g_snap=s; taskEXIT_CRITICAL(&telMux);
}
// 모뎀코어(코어0)가 스냅샷을 원자적으로 복사해 사용(찢김 없는 일관된 한 장).
Telem snapT(){ Telem s; taskENTER_CRITICAL(&telMux); s=g_snap; taskEXIT_CRITICAL(&telMux); return s; }
void mpuInit(){
  // 깨우기
  Wire.beginTransmission(MPU); Wire.write(0x6B); Wire.write(0x00);
  mpuOK=(Wire.endTransmission()==0);
  if(!mpuOK) return;
  // ★ 하드웨어 저역통과필터(DLPF): 기본은 필터가 거의 없어 고주파 진동 노이즈가 심함.
  //   0x1A=0x03 → 대역폭 ~44Hz로 낮춰 자이로·가속도 노이즈를 센서 단에서 대폭 제거.
  Wire.beginTransmission(MPU); Wire.write(0x1A); Wire.write(0x03); Wire.endTransmission();
  Wire.beginTransmission(MPU); Wire.write(0x19); Wire.write(0x04); Wire.endTransmission(); // 샘플레이트 200Hz
  Wire.beginTransmission(MPU); Wire.write(0x1B); Wire.write(0x00); Wire.endTransmission(); // 자이로 ±250°/s(÷131 일치)
  Wire.beginTransmission(MPU); Wire.write(0x1C); Wire.write(0x00); Wire.endTransmission(); // 가속도 ±2g(÷16384 일치)
}
void mpuPrint(){
  if(!mpuOK){ SerialMon.println("[자이로] MPU6050 없음(0x68)"); return; }
  Wire.beginTransmission(MPU); Wire.write(0x3B); Wire.endTransmission(false);
  Wire.requestFrom(MPU,14,true);
  int16_t ax=rd16(), ay=rd16(), az=rd16();
  Wire.read(); Wire.read();
  int16_t gx=rd16(), gy=rd16(), gz=rd16();
  SerialMon.print("[자이로] 가속("); SerialMon.print(ax/16384.0,2); SerialMon.print(",");
  SerialMon.print(ay/16384.0,2); SerialMon.print(","); SerialMon.print(az/16384.0,2);
  SerialMon.print("g) 회전("); SerialMon.print(gx/131.0,1); SerialMon.print(",");
  SerialMon.print(gy/131.0,1); SerialMon.print(","); SerialMon.print(gz/131.0,1); SerialMon.println("°/s)");
}
// ── 자이로 Z 영점 잡기(정지 상태에서 호출) ──
void gyroCal(){
  if(!mpuOK){ gzBias=0; return; }
  double sum=0, sx=0, sy=0; int n=0;
  for(int i=0;i<30;i++){                 // 60→30 (영점용 충분, 부팅 0.3s 단축)
    Wire.beginTransmission(MPU); Wire.write(0x43); Wire.endTransmission(false);   // ★v45 세 축 모두
    Wire.requestFrom(MPU,6,true);
    int16_t gx=rd16(), gy=rd16(), gz=rd16();
    sx+=gx/131.0; sy+=gy/131.0; sum+=gz/131.0; n++; delay(10);
  }
  gzBias=(n>0)? (float)(sum/n) : 0;
  if(n>0){ yawEst.gx0=(float)(sx/n); yawEst.gy0=(float)(sy/n); yawEst.gz0=gzBias; }
}
// ── IMU 1회 샘플: 회전각 적분 + 충격(진동) 감지 (loop마다 호출) ──
void imuSample(){
  if(!mpuOK) return;
  uint32_t now=millis();
  Wire.beginTransmission(MPU); Wire.write(0x3B); Wire.endTransmission(false);  // ACCEL_XOUT부터
  Wire.requestFrom(MPU,14,true);
  if(Wire.available()<14) return;
  int16_t ax=rd16(), ay=rd16(), az=rd16();
  Wire.read(); Wire.read();                 // 온도 skip
  int16_t gx=rd16(), gy=rd16(), gz=rd16();
  // ★v45 : 수직축 회전 = 자이로 벡터를 중력 방향에 투영. 센서가 세워져 있든 눕혀 있든 맞다 (예전: gz 만 → 눕혔을 때만 맞음)
  static uint32_t _yawMs=0; float _ydt=_yawMs?(now-_yawMs)/1000.0f:0.02f; _yawMs=now; if(_ydt<=0||_ydt>0.5f)_ydt=0.02f;
  float rate=yawEst.update(ax/16384.0f,ay/16384.0f,az/16384.0f, gx/131.0f,gy/131.0f,gz/131.0f, stationary, _ydt);
  // (0) 충격·진동 감지 먼저 (움직임 판단에 사용)
  float mag=sqrt((ax/16384.0)*(ax/16384.0)+(ay/16384.0)*(ay/16384.0)+(az/16384.0)*(az/16384.0));
  float jerk=fabs(mag-prevAccMag); prevAccMag=mag; lastJerk=jerk;
  // ★ 상황별 충격 문턱 (실측 오탐 정리):
  //   정지/주차 중: 0.45g — 접촉·견인·침입 감지(미세 노이즈·바람은 무시).
  //   주행 중: 1.5g — 진짜 충돌만. 노면 요철·과속방지턱(대략 0.5~1g)은 걸러 오탐 제거.
  //   또한 한 번 확정되면 3초간 재무장 안 함 → 진동이 이어져도 1건으로(스팸 방지).
  //   그리고 이벤트엔 감쇠 전 '진짜 최대치(g_evtPeak)'를 기록 → 0.00g 같은 허깨비 기록 사라짐.
  float shThr = stationary ? 0.45f : 1.5f;
  bool  imp = jerk>shThr;
  if(imp){
    if(jerk>shockPeak)  shockPeak=jerk;     // 실시간 표시용(감쇠함)
    if(jerk>g_evtPeak)  g_evtPeak=jerk;     // 이번 충격의 최대 세기(기록용)
    if(!_impPrev && (now-_lastImpactMs > 3000)){   // 상승엣지 + 재무장 3초 경과 → 새 충격 확정
      g_evtPeak=jerk; g_impactCount++; _lastImpactMs=now;
    }
    impactFlag=true;
  } else { impactFlag=false; shockPeak*=0.95; if(shockPeak<0.02) shockPeak=0; }
  _impPrev=imp;
  // (1) 정지/움직임 판정: 속도·회전·진동 중 하나라도 있으면 움직임
  bool moving = (gpsQual>0 && gpsSpeed>=SPEED_DEADBAND) || fabs(rate)>3.0 || jerk>0.12;
  if(moving) lastMotionMs=now;
  stationary = (now-lastMotionMs > STILL_MS);
  // (2) ★v45 : 회전각 적분·GPS 방향 보정·영점 추적은 측정 코어와 yawEst 가 한다 (heading = meas.heading)
  if(fabs(rate)<0.8) rate=0;
  meas.motion(now, stationary, rate, -1);   // 시동선은 이 시험기에 없다 → -1(모름)
  heading = meas.heading;
  yawRate = stationary?0:rate;              // 정지면 회전속도 0으로 표시
  lastGyroMs=now;
  lastGyroMs=now;
}
// ── 기압계(BME280) → 입구 대비 고도(층수/높이) ──
void bmeInit(){
  bmeOK = bme.begin(0x76) || bme.begin(0x77);
  if(bmeOK){
    // ★ 최고정밀 모드: 압력 8배 오버샘플링 + 하드웨어 IIR 필터(계수4) → 노이즈를 센서 단에서 제거.
    //   (반응속도와 노이즈의 균형점 — 램프에서 층 추적 지연 없이 깨끗한 고도)
    bme.setSampling(Adafruit_BME280::MODE_NORMAL,
                    Adafruit_BME280::SAMPLING_X2,    // 온도
                    Adafruit_BME280::SAMPLING_X16,   // ★v45 압력 16배 오버샘플링 (잡음 ±1m → ±0.3m 급)
                    Adafruit_BME280::SAMPLING_NONE,  // 습도 불필요
                    Adafruit_BME280::FILTER_X4,      // IIR 필터
                    Adafruit_BME280::STANDBY_MS_0_5);
    delay(100);   // 필터 안정화
    // 입구 기준 기압 평균
    float sum=0; int n=0;
    for(int i=0;i<12;i++){ sum+=bme.readPressure()/100.0; n++; delay(35); }
    baseP = sum/n;
    // ★ begin()은 성공했지만 배선불량 등으로 읽힌 기압이 쓰레기(0/범위밖)면 계산붕괴 → 센서 비활성화
    if(baseP<300 || baseP>1200){ bmeOK=false; }
  }
}
void bmeRead(){
  if(!bmeOK) return;
  // ★v45 : 100ms 마다 한 번 읽어 측정 코어에 넣는다. 중앙값·평활·온도 보정 고도식·입구 기준·정지 중 기압 흐름 제거는 코어가 한다.
  //   (v44_3 은 부팅 때의 기준 기압과 표준대기 고정식으로 계산 → 날씨·계절·지형이 그대로 고도 오차가 됐다)
  float p=bme.readPressure()/100.0f, tc=bme.readTemperature();
  if(p<300||p>1200) return;                // 이상값 무시
  uint32_t ms=millis();
  meas.baro(ms, p, tc);
  // 위성 상태를 코어에 넘긴다 : '걸러내기 전' 값 그대로 (위치가 부정확해도 하늘이 보이면 실외다)
  static uint32_t _gFeed=0;
  if(ms-_gFeed>=500){ _gFeed=ms;
    caro::Gnss g; bool fresh=(_gpsRawMs && ms-_gpsRawMs<2500);
    g.valid = fresh && gpsRawQual>0;
    g.fixType = !g.valid ? 0 : (gpsRawQual==6 ? 1 : (gpsSats>=4 ? 3 : 2));
    g.numSV = (uint8_t)(gpsSats<0?0:(gpsSats>99?99:gpsSats)); g.hdop=(gpsHdop>0&&gpsHdop<90)?(float)gpsHdop:-1;
    g.lat=gpsRawLat; g.lon=gpsRawLng; g.speedKmh=(float)gpsRawSpeed; g.headDeg=gpsCourseValid?(float)gpsCourse:-1;
    g.altMSL=(float)gpsAltMsl;
    meas.gnss(ms, g);
  }
  if(!mpuOK) meas.motion(ms, (gpsQual>0 && gpsRawSpeed<2.0), NAN, -1);   // 자이로가 없으면 GPS 속도로만 정지 판단 (모르면 '움직임' 으로 둔다 → 높이가 얼어붙지 않게)
  meas.update(ms);
  altRel = meas.alt;
}
double nmeaToDeg(const String& v, const String& hemi){
  int dot=v.indexOf('.'); if(dot<3) return 0;
  double deg=v.substring(0,dot-2).toDouble();
  double mn =v.substring(dot-2).toDouble();
  double d=deg+mn/60.0;
  if(hemi=="S"||hemi=="W") d=-d;
  return d;
}
// ===== GPS 불량좌표 필터 =====
//   약한 안테나에서 위성 3개짜리 fix가 위치를 수 km씩 튀게 보내던 문제 차단.
double _gpsLastLat=0,_gpsLastLng=0; bool _gpsHasLast=false; uint32_t _gpsLastFixMs=0;
uint32_t gpsRejects=0, gpsBadSum=0;
#define GPS_MIN_SATS 5        // ★v44_3: 4→5. 위성 5개 미만 fix는 위치 신뢰 불가 → 좌표 버림(fix 없음 취급)
#define GPS_MAX_HDOP 2.5      // ★v44_3: HDOP 2.5 초과(위성 배치 나쁨·창가·빌딩숲) → 좌표 버림
#define GPS_HOLD_M   35.0     // ★v44_3: 정차 중 이 거리 안의 흔들림은 위치를 고정(천천히 평균)
#define GPS_MAX_MPS  55.0     // 직전 위치 대비 ~200km/h 초과로 튀면 물리적 불가능 → 글리치로 버림
// 두 좌표 사이 거리(m) — 하버사인 간이식(짧은 거리에서 충분히 정확)
double gpsDistM(double la1,double lo1,double la2,double lo2){
  double dLa=(la2-la1)*111320.0;
  double dLo=(lo2-lo1)*111320.0*cos(la1*0.0174532925);
  return sqrt(dLa*dLa+dLo*dLo);
}
void parseGGA(const String& s){
  int idx=0, from=0, comma; String f[11];
  while(idx<11 && (comma=s.indexOf(',',from))>=0){ f[idx++]=s.substring(from,comma); from=comma+1; }
  if(idx<8) return;
  int qraw=f[6].toInt(); gpsSats=f[7].toInt();               // 위성수는 항상 표시(진단용)
  gpsHdop = (f[8].length()>0) ? f[8].toDouble() : 99.0;      // ★v44_3 HDOP
  bool hasCoord = (f[2].length()>0 && f[4].length()>0);
  _gpsRawMs=millis();
  if(qraw<=0 || !hasCoord){ gpsQual=0; gpsRawQual=0; gpsDrOnly=false; return; }              // 애초에 fix 없음
  double cLat=nmeaToDeg(f[2],f[3]), cLng=nmeaToDeg(f[4],f[5]);
  if(fabs(cLat)>90 || fabs(cLng)>180 || (cLat==0 && cLng==0)){ gpsQual=0; gpsRawQual=0; return; }
  gpsRawQual=qraw; gpsRawLat=cLat; gpsRawLng=cLng;            // ★v45 실외/실내 판단용 원본 (아래 필터와 무관)
  gpsAltMsl = (idx>9 && f[9].length()>0 && qraw!=6) ? f[9].toDouble() : NAN;   // 해발고도(주행 고도 참고값)
  // ★v45 추측항법(품질 6) : NEO-M8U 가 위성 없이 관성센서로 이어 계산한 위치 → 지하주차장 안 궤적에 쓴다
  if(qraw==6){ gpsLat=cLat; gpsLng=cLng; gpsQual=6; gpsDrOnly=true; return; }
  gpsDrOnly=false;
  // ① 위성 수·배치 : 정차 중에는 엄격(위성5+·HDOP≤2.5 → 주차 위치가 안 흔들림), 주행 중에는 조금 느슨(위성4+·HDOP≤4 → 빌딩 숲에서도 지도가 끊기지 않음)
  int    minS = stationary ? GPS_MIN_SATS : 4;
  double maxH = stationary ? GPS_MAX_HDOP : 4.0;
  if(gpsSats < minS){ gpsQual=0; gpsRejects++; return; }
  if(gpsHdop<=0 || gpsHdop > maxH){ gpsQual=0; gpsRejects++; return; }
  // ② 물리적으로 불가능한 점프 → 글리치(단, 오래 끊겼다 재획득하는 건 정상이라 검사 제외)
  uint32_t now=millis();
  if(_gpsHasLast){
    double dt=(now-_gpsLastFixMs)/1000.0; if(dt<0.2) dt=0.2;
    if(dt < 30.0){
      double d=gpsDistM(_gpsLastLat,_gpsLastLng,cLat,cLng);
      if(d/dt > GPS_MAX_MPS){ gpsQual=0; gpsRejects++;
        SerialMon.println("  [GPS필터] 튐 무시: "+String(d,0)+"m/"+String(dt,1)+"s (위성"+String(gpsSats)+")");
        return; }
    }
  }
  // 통과 → 좌표 채택
  // ★v44_3 정차 중(차가 안 움직임)이면 작은 흔들림은 무시하고 위치를 천천히 평균 → 주차 위치가 이리저리 안 튐
  if(_gpsHasLast && stationary && gpsSpeed < SPEED_DEADBAND && gpsDistM(gpsLat,gpsLng,cLat,cLng) < GPS_HOLD_M){
    cLat = gpsLat*0.9 + cLat*0.1;  cLng = gpsLng*0.9 + cLng*0.1;
  }
  gpsLat=cLat; gpsLng=cLng; gpsQual=qraw;
  _gpsLastLat=cLat; _gpsLastLng=cLng; _gpsLastFixMs=now; _gpsHasLast=true;
}
// $GxRMC → 속도(knots, 필드7) → km/h : 과속 판단용
void parseRMC(const String& s){
  int idx=0, from=0, comma; String f[13];
  while(idx<13 && (comma=s.indexOf(',',from))>=0){ f[idx++]=s.substring(from,comma); from=comma+1; }
  if(idx<8) return;
  if(f[2]=="A" && f[7].length()>0){            // A=유효 fix
    double kmh = f[7].toDouble() * 1.852;      // knots → km/h
    if(kmh>=0 && kmh<=220){                     // 물리적 범위 밖(글리치)은 버림
      gpsRawSpeed = kmh;                        // ★v45 측정 코어용(평활·불감대 없는 값)
      if(kmh < SPEED_DEADBAND) gpsSpeed = 0;
      else gpsSpeed = gpsSpeed*0.35 + kmh*0.65; // 약한 스무딩(지터 제거, 지연 최소)
      lastMoveSpeed = gpsSpeed;   // ★ v43: GPS 유효할 때의 속도 저장(끊긴 뒤 지하차도/주차 판별·추측항법용)
    }
    // GPS 진행방향(course, 필드8) — 자이로 드리프트 보정에 사용
    if(idx>8 && f[8].length()>0){ double crs=f[8].toDouble();
      if(crs>=0 && crs<360){ gpsCourse=crs; gpsCourseValid=true; } else gpsCourseValid=false; }
    else gpsCourseValid=false;
  } else if(f[2]=="V"){ gpsSpeed=0; gpsRawSpeed=0; gpsCourseValid=false; }   // 무효면 0
}
void gpsDrain(){
  while(GPS.available()){
    char c=GPS.read();
    if(c=='\n'){
      // ★v45 체크섬 확인 : $…*XX. 통신 잡음으로 숫자 하나가 바뀐 문장이 그대로 들어와 위치가 튀던 것을 막는다
      int st=gline.lastIndexOf('*'); bool okc=false;
      if(gline.length()>8 && gline.charAt(0)=='$' && st>0 && st+2<(int)gline.length()){
        uint8_t cs=0; for(int i=1;i<st;i++) cs^=(uint8_t)gline.charAt(i);
        okc = (cs==(uint8_t)strtol(gline.substring(st+1,st+3).c_str(),nullptr,16)); }
      if(okc){
        if(gline.indexOf("GGA")>=0) parseGGA(gline);
        else if(gline.indexOf("RMC")>=0) parseRMC(gline);   // 속도
      } else if(gline.length()>8) gpsBadSum++;
      gline="";
    }
    else if(c!='\r'){ if(gline.length()<120) gline+=c; }
  }
}

// ============ AT/읽기 헬퍼 ============
//   ※ 모뎀은 코어0 전용 태스크(netTask)에서만 돌고, 센서(GPS·자이로·기압계)는 코어1 loop에서
//     독립적으로 돌기 때문에, AT 대기 중에도 센서는 절대 굶지 않는다. 여기선 delay(1)로 IDLE만 양보.
String readIdle(uint32_t maxMs, uint32_t idleMs){
  uint32_t s=millis(), last=millis(); String r=""; r.reserve(2048);
  while(millis()-s<maxMs){ while(SerialAT.available()){ r+=(char)SerialAT.read(); last=millis(); }
    if(r.length()>0 && millis()-last>idleMs) break;
    delay(1); }                      // 워치독/IDLE 태스크 양보
  return r;
}
String readMark(const char* m, uint32_t maxMs){
  uint32_t s=millis(); String r=""; r.reserve(2048);
  while(millis()-s<maxMs){ while(SerialAT.available()) r+=(char)SerialAT.read();
    if(r.indexOf(m)>=0){ delay(60); while(SerialAT.available()) r+=(char)SerialAT.read(); break; }
    if(r.indexOf("ERROR")>=0) break;
    delay(1); }                      // 워치독/IDLE 태스크 양보
  return r;
}
String at(const String& c, uint32_t maxMs){ while(SerialAT.available()) SerialAT.read(); SerialAT.println(c); return readIdle(maxMs,400); }
String clean(String s){ int p; while((p=s.indexOf("+CCHRECV: DATA,"))>=0){ int e=s.indexOf('\n',p); if(e<0){ s=s.substring(0,p); break; } s=s.substring(0,p)+s.substring(e+1); } return s; }
String dechunk(const String& body){
  String out=""; out.reserve(body.length()); int i=0,n=body.length();
  while(i<n && (body[i]=='\r'||body[i]=='\n')) i++;
  while(i<n){ int nl=body.indexOf("\r\n", i); if(nl<0) break;
    String hex=body.substring(i,nl); hex.trim(); if(hex.length()==0){ i=nl+2; continue; }
    long sz=strtol(hex.c_str(),NULL,16); if(sz<=0) break; int ds=nl+2; if(ds+sz>n) sz=n-ds;
    out+=body.substring(ds,ds+sz); i=ds+sz; while(i<n && (body[i]=='\r'||body[i]=='\n')) i++; }
  return out;
}
String jval(const String& src, const String& key){
  int k=src.indexOf("\""+key+"\""); if(k<0) return ""; int col=src.indexOf(':',k); if(col<0) return "";
  int q1=src.indexOf('"',col+1); if(q1<0) return ""; int q2=src.indexOf('"',q1+1); if(q2<0) return "";
  return src.substring(q1+1,q2);
}
String cleanJWT(const String& t){ String o=""; o.reserve(t.length());
  for(int i=0;i<(int)t.length();i++){ char c=t[i]; if((c>='A'&&c<='Z')||(c>='a'&&c<='z')||(c>='0'&&c<='9')||c=='-'||c=='_'||c=='.') o+=c; } return o; }
String fieldStr(const String& src, const String& field){
  int f=src.indexOf("\""+field+"\""); if(f<0) return "";
  int sv=src.indexOf("stringValue", f); if(sv<0) return "";
  int q1=src.indexOf('"', src.indexOf(':',sv)+1); if(q1<0) return "";
  int q2=src.indexOf('"', q1+1); if(q2<0) return "";
  return src.substring(q1+1,q2);
}

// ============ SSL / firestore ============
// 신호세기(CSQ): 0~31 (높을수록 좋음), 99=신호없음. <10=매우약함
int csqNow(){
  String r=at("AT+CSQ",2000); int p=r.indexOf("+CSQ:");
  if(p<0) return -1; return r.substring(p+5).toInt();
}
void netDiag(const char* tag){
  int q=csqNow();
  String reg=at("AT+CEREG?",2000); reg.replace("\r",""); reg.replace("\n"," ");
  int rp=reg.indexOf("+CEREG:"); String regs=(rp>=0)?reg.substring(rp,rp+16):"?";
  SerialMon.println(String("   [진단]")+tag+" 신호CSQ="+String(q)+"/31"+
    (q>=0&&q<10?"(매우약함!)":(q==99?"(신호없음!)":"(양호)"))+"  "+regs);
}
void sslInit(){
  at("AT+CCHSTOP",3000); delay(300);
  String st=at("AT+CCHSTART",12000);
  if(st.indexOf("OK")<0 && st.indexOf("already")<0){   // 시작 실패면 한 번 더
    at("AT+CCHSTOP",3000); delay(500); at("AT+CCHSTART",12000);
  }
  at("AT+CSSLCFG=\"sslversion\",0,4",3000);
  at("AT+CSSLCFG=\"authmode\",0,0",3000);
  at("AT+CSSLCFG=\"ignorelocaltime\",0,1",3000);   // 모뎀 시계 안맞아도 SSL 진행(핵심)
  at("AT+CCHSSLCFG=0,0",3000);
}
bool cchOpen(const char* host){
  while(SerialAT.available()) SerialAT.read();
  SerialAT.println(String("AT+CCHOPEN=0,\"")+host+"\",443,2");
  String r=readMark("+CCHOPEN:",30000);
  bool ok=r.indexOf("+CCHOPEN: 0,0")>=0;
  if(!ok){ int p=r.indexOf("+CCHOPEN:");
    String why=(p>=0)?r.substring(p,p+16):(r.length()?r.substring(0,30):"응답없음");
    why.replace("\r"," "); why.replace("\n"," ");
    SerialMon.println("   CCHOPEN 실패 → "+why); }
  return ok;
}
void cchClose(){ at("AT+CCHCLOSE=0",2500); }
int cchPost(const char* host, const String& path, const String& body, const String& auth, bool keepAlive, String& out){
  out=""; gPeerClosed=false;
  String req=String("POST ")+path+" HTTP/1.1\r\nHost: "+host+"\r\nContent-Type: application/json\r\n";
  if(auth.length()) req+="Authorization: Bearer "+auth+"\r\n";
  req+="Content-Length: "+String(body.length())+"\r\n";
  req+= keepAlive ? "Connection: keep-alive\r\n\r\n" : "Connection: close\r\n\r\n";
  req+=body;
  // ★★ 조각 전송(CHUNK) — 큰 요청(리포트 ~1.3KB)을 한 번의 CCHSEND로 보내면 이 모뎀이
  //    '>' 프롬프트를 안 주고 -11로 죽던 문제 해결. 512B씩 같은 SSL 소켓으로 나눠 보낸다.
  //    (작은 telemetry는 원래 잘 됐고, 조각내도 동일하게 안전.)
  const int CHUNK=512;
  int total=req.length(), sent=0;
  while(sent<total){
    int n = (total-sent < CHUNK) ? (total-sent) : CHUNK;
    // '>' 프롬프트 대기(재전송 안 함 — 재전송하면 앞 조각 데이터로 오인돼 세션이 깨짐)
    while(SerialAT.available()) SerialAT.read();
    SerialAT.println("AT+CCHSEND=0,"+String(n));
    String pr=""; uint32_t ps=millis(); bool ready=false;
    while(millis()-ps<6000){
      while(SerialAT.available()) pr+=(char)SerialAT.read();
      if(pr.indexOf(">")>=0){ ready=true; break; }
      if(pr.indexOf("ERROR")>=0) break;
      delay(2);
    }
    if(!ready){                                     // ★ 실패 시 모뎀이 실제로 뭐라 답했는지 그대로 출력
      String w=pr; w.replace("\r"," "); w.replace("\n"," "); w.trim();
      SerialMon.println("   CCHSEND '>' 안옴 (요청"+String(total)+"B·조각"+String(n)+"B) → 응답:["+(w.length()?w:"무응답")+"]");
      return -11;
    }
    SerialAT.write((const uint8_t*)req.c_str()+sent, n); SerialAT.flush();   // 조각 데이터 전송
    sent += n;
    if(sent<total){                                 // 중간 조각: OK 확인 후 다음 조각
      String ok=""; uint32_t os=millis();
      while(millis()-os<4000){
        while(SerialAT.available()) ok+=(char)SerialAT.read();
        if(ok.indexOf("OK")>=0 || ok.indexOf("+CCHSEND")>=0) break;
        if(ok.indexOf("ERROR")>=0){ SerialMon.println("   CCHSEND 조각전송 ERROR"); return -11; }
        delay(2);
      }
    }
  }
  String resp=""; resp.reserve(4000);
  uint32_t s=millis(), last=millis(); bool got=false;
  while(millis()-s<12000){
    if(SerialAT.available()){ resp+=(char)SerialAT.read(); last=millis(); got=true; }
    else{
      if(resp.indexOf("+CCH_PEER_CLOSED")>=0){ gPeerClosed=true; break; }
      if(got && resp.indexOf("HTTP/1.1")>=0){
        if(resp.indexOf("0\r\n\r\n")>=0) break;
        if(millis()-last>700) break;
      }
      if(millis()-last>3000) break;
      delay(1);   // ★★ 워치독(IDLE0) 굶김 방지 — 응답 대기 중 CPU 양보 (이게 재부팅 원인이었음)
    }
  }
  String c=clean(resp); int h=c.indexOf("HTTP/1.1 ");
  int status=(h>=0)? c.substring(h+9,h+12).toInt() : -12;
  int bs=c.indexOf("\r\n\r\n"); String rbody=(bs>=0)? c.substring(bs+4):c;
  int cc=rbody.indexOf("+CCH"); if(cc>=0) rbody=rbody.substring(0,cc);
  String dec=dechunk(rbody); out=dec.length()>0?dec:rbody;
  return status;
}
int fsReq(const String& path, const String& body, String& out){
  // ★ 매 요청마다 '새 연결'로 처리(Connection: close). Firestore가 응답 후 연결을 닫아버려서
  //   keep-alive 재사용 시 두 번째 요청부터 CCHSEND가 죽던(FS-11) 문제를 원천 제거.
  for(int a=0;a<2;a++){
    cchClose(); delay(120);
    if(!cchOpen(H_FS)){
      sslInit();                                    // 소켓 못 열면 SSL 스택 재초기화 후 한 번 더
      if(!cchOpen(H_FS)){ SerialMon.println("   FS 열기 실패"); delay(200); continue; }
    }
    delay(200);                                     // SSL 핸드셰이크 안정화 후 전송(‘>’ 놓침 방지)
    int st=cchPost(H_FS,path,body,idToken,false,out);   // keepAlive=false → 새 연결
    cchClose();
    if(st>0) return st;
    SerialMon.println("   FS "+String(st)+" → 재시도");
    delay(150);
  }
  return -12;
}
int loginRounds=0;
bool login(){
  netDiag("로그인전");                 // 신호·등록상태 먼저 보여줌
  loginRounds++;
  for(int a=1;a<=3;a++){
    SerialMon.println("[로그인] 시도 "+String(a));
    fsOpen=false; cchClose(); delay(150);
    if(!cchOpen(H_AUTH)){ sslInit(); if(!cchOpen(H_AUTH)){ sslInit(); continue; } }
    String path=String("/v1/accounts:signInWithPassword?key=")+FB_API_KEY;
    String body=String("{\"email\":\"")+DEV_EMAIL+"\",\"password\":\""+DEV_PASS+"\",\"returnSecureToken\":true}";
    String out; int st=cchPost(H_AUTH,path,body,"",false,out);
    cchClose(); delay(150);
    if(st==200){ idToken=cleanJWT(jval(out,"idToken"));
      SerialMon.println("  ✓ 토큰 "+String(idToken.length())+"자");
      if(idToken.length()>800){ loginRounds=0; return true; } }
    else SerialMon.println("  실패 "+String(st));
    sslInit(); delay(300);
  }
  // 3라운드(=9회 시도)째도 실패면 모뎀을 완전히 리셋해서 깨끗하게 다시 붙기
  if(loginRounds>=3){
    SerialMon.println("!! SSL 계속 실패 → 모뎀 완전 리셋(CFUN) 후 재접속");
    loginRounds=0; modem.restart(); delay(3000);
    netReady=false; fsOpen=false;      // loop가 bringUp부터 다시 진행
  }
  return false;
}

// ===== 모뎀 내장 GPS (SIM7600 GNSS) — 별도 모듈이 못 잡을 때 폴백 위치원 =====
//   AT+CGPS=1로 켜고 AT+CGPSINFO로 좌표를 읽는다. 모뎀 GPS 안테나가 연결돼 있어야 값이 나옴.
//   (안테나 없으면 항상 빈 응답 → 무해하게 모듈 GPS로 폴백. netTask(코어0)에서만 호출.)
#define USE_MODEM_GPS 1
double mLat=0,mLng=0,mSpeed=0; bool mFixValid=false; uint32_t mFixMs=0;
double _mLastLat=0,_mLastLng=0; bool _mHasLast=false; uint32_t lastMGps=0;
// ★ v43 추측항법(dead reckoning): GPS 끊긴 터널 안에서도 마지막 방향·속도로 위치를 이어 추정 → 와드가 계속 이동(차량 네비처럼)
double drLat=0, drLng=0; uint32_t drLastMs=0, drAnchorMs=0; bool drHasAnchor=false;
#define DR_MAX_MS 180000   // GPS 끊긴 뒤 최대 3분까지만 추측항법(그 이상은 오차 커져 중단)
#if USE_MODEM_GPS
void pollModemGps(){
  String r=at("AT+CGPSINFO",1500);
  int p=r.indexOf("+CGPSINFO:"); if(p<0) return;
  String line=r.substring(p+10); int nl=line.indexOf('\n'); if(nl>=0) line=line.substring(0,nl);
  String f[9]; int idx=0,from=0,comma;
  while(idx<9){ comma=line.indexOf(',',from); if(comma<0){ f[idx++]=line.substring(from); break; } f[idx++]=line.substring(from,comma); from=comma+1; }
  f[0].trim();
  if(idx<4 || f[0].length()<4){ mFixValid=false; return; }          // 빈 응답 = fix 없음
  double cLat=nmeaToDeg(f[0],f[1]), cLng=nmeaToDeg(f[2],f[3]);
  if(cLat==0 && cLng==0){ mFixValid=false; return; }
  uint32_t now=millis();                                            // 점프 필터(모듈과 동일 기준)
  if(_mHasLast){ double dt=(now-mFixMs)/1000.0; if(dt<0.2)dt=0.2;
    if(dt<30.0){ double d=gpsDistM(_mLastLat,_mLastLng,cLat,cLng);
      if(d/dt>GPS_MAX_MPS){ SerialMon.println("  [모뎀GPS] 튐 무시 "+String(d,0)+"m/"+String(dt,1)+"s"); return; } } }
  mLat=cLat; mLng=cLng; mFixValid=true; mFixMs=now; _mLastLat=cLat; _mLastLng=cLng; _mHasLast=true;
  if(idx>=8){ double kn=f[7].toDouble(); if(kn>=0&&kn<130) mSpeed=kn*1.852; }
  SerialMon.println("  [모뎀GPS] fix "+String(cLat,6)+","+String(cLng,6));
}
#endif

// ── 하트비트 + 위치전송 통합 (한 요청) ── (모뎀코어 실행: 센서값은 스냅샷으로만 읽음)
uint32_t lastImpactSent=0;      // 여기까지의 충격 카운트를 전송 완료함(ack)
int      repFail=0;             // 리포트 연속 실패 횟수(pollCommand가 못 가리도록 별도 추적 → 모뎀 재시작 백스톱)
bool     netForceReport=false;  // 층보정 등 즉시 반영이 필요할 때 → 다음 순간 바로 리포트
String   otaState="";           // OTA 진행 상태(리포트로 대시보드에 표시)
void report(){
  Telem t=snapT();              // 일관된 텔레메트리 한 장 (찢김 없음)
  bool impactPending = (t.impactCount != lastImpactSent);
  String path=String("/v1/projects/")+FB_PROJECT+"/databases/(default)/documents:commit";
  String doc=String("projects/")+FB_PROJECT+"/databases/(default)/documents/devices/"+DEVICE_ID;
  String fields="\"status\":{\"stringValue\":\"online\"}";
  String mask="\"status\"";
  fields+=String(",\"fw\":{\"stringValue\":\"")+FW_VERSION+"\"}";        // 펌웨어 버전
  mask+=",\"fw\"";
  if(otaState.length()){ fields+=String(",\"ota\":{\"stringValue\":\"")+otaState+"\"}"; mask+=",\"ota\""; }
  // ★ 위치 소스 선택: 별도 모듈(위성4+)이 우선, 없으면 모뎀 내장 GPS 폴백
  double useLat=t.gpsLat, useLng=t.gpsLng, useSpd=(t.gpsQual>0?t.gpsSpeed:0.0);
  bool useFix=(t.gpsQual>0); int useSats=t.gpsSats; bool modemSrc=false;
#if USE_MODEM_GPS
  if(!useFix && mFixValid && (millis()-mFixMs<15000)){        // 모듈 fix 없고 모뎀 fix가 최신이면 폴백
    if(t.stationary && _gpsHasLast && gpsDistM(t.gpsLat,t.gpsLng,mLat,mLng) < 80.0){
      // ★v44_3 정차 중이고 모뎀 위치가 마지막 정확한 위치 근처면 → 더 정확한 마지막 모듈 위치를 그대로 유지
      useLat=t.gpsLat; useLng=t.gpsLng; useSpd=0; useFix=true; modemSrc=false;
    } else {
      useLat=mLat; useLng=mLng; useSpd=mSpeed; useFix=true; modemSrc=true;
    }
  }
#endif
  // ★ v43 추측항법: 모듈·모뎀 GPS 다 없을 때, 마지막 위치에서 '마지막 방향+속도'로 위치를 이어 추정.
  //   → 지하차도/터널 안에서도 와드가 차량 네비처럼 계속 이동. GPS 복귀 시 실제 좌표로 다시 스냅.
  bool drSrc=false;
  if(useFix){                                        // 진짜 좌표가 있으면 추측항법 기준점 갱신
    drLat=useLat; drLng=useLng; drLastMs=millis(); drAnchorMs=millis(); drHasAnchor=true;
  } else if(drHasAnchor && (millis()-drAnchorMs < DR_MAX_MS) && !t.stationary && t.lastMoveSpeed > 5){
    uint32_t nowr=millis(); double dt=(nowr-drLastMs)/1000.0; if(dt<0)dt=0; if(dt>10)dt=10; drLastMs=nowr;
    double distM=(t.lastMoveSpeed/3.6)*dt;           // 이번 구간 추정 이동거리(m)
    double hr=t.heading*3.14159265/180.0;
    drLat += (distM*cos(hr))/111320.0;               // 위도 1도 ≈ 111.32km
    drLng += (distM*sin(hr))/(111320.0*cos(drLat*3.14159265/180.0));
    useLat=drLat; useLng=drLng; useSpd=t.lastMoveSpeed; useFix=true; drSrc=true;
  }
  if(useFix){               // 좌표 확보됐을 때만 전송
    fields+=",\"lat\":{\"doubleValue\":"+String(useLat,6)+"}";
    fields+=",\"lng\":{\"doubleValue\":"+String(useLng,6)+"}";
    mask+=",\"lat\",\"lng\"";
  }
  fields+=",\"sats\":{\"integerValue\":\""+String(useSats)+"\"}";
  mask+=",\"sats\"";
  fields+=String(",\"gsrc\":{\"stringValue\":\"")+((drSrc||(useFix&&!modemSrc&&t.gpsDr))?"dr":(modemSrc?"modem":(useFix?"module":"none")))+"\"}";  // 위치 출처(dr=추측항법)
  mask+=",\"gsrc\"";
  if(t.hdop>0 && t.hdop<90){ fields+=",\"hdop\":{\"doubleValue\":"+String(t.hdop,1)+"},\"posAcc\":{\"doubleValue\":"+String(t.hdop*5.0f,0)+"}"; mask+=",\"hdop\",\"posAcc\""; }   // ★v45 위치 정확도(대략 HDOP×5m)
  if(t.bmeOK){                // 기압계 있을 때만 고도(층수/높이) 전송 — 절대고도(지상=0m)로 전송
    fields+=",\"alt\":{\"doubleValue\":"+String(t.absAlt,2)+"}";       // ★v45 cm 단위까지
    fields+=",\"floor\":{\"doubleValue\":"+String(t.floor,1)+"}";   // ★ 반층 지원: 정수→double(1.5 전송 가능)
    fields+=String(",\"env\":{\"stringValue\":\"")+t.env+"\"}";           // 지하/지상/확인중
    fields+=String(",\"groundSet\":{\"booleanValue\":")+(t.groundSet?"true":"false")+"}";
    mask+=",\"alt\",\"floor\",\"env\",\"groundSet\"";
    // ★v45 정밀 측정값 : 고도 오차(±m)·수직속도·층 신뢰도·상태(out/cand/park/tunnel)
    fields+=",\"altErr\":{\"doubleValue\":"+String(t.altErr,2)+"},\"vz\":{\"doubleValue\":"+String(t.vz,2)+"}";
    fields+=",\"floorConf\":{\"integerValue\":\""+String(t.floorConf)+"\"}";
    fields+=String(",\"ctx\":{\"stringValue\":\"")+t.ctx+"\"},\"inPark\":{\"booleanValue\":"+(t.inPark?"true":"false")+"}";
    mask+=",\"altErr\",\"vz\",\"floorConf\",\"ctx\",\"inPark\"";
    // ★주행 고도·경사 : 층과 따로. 실외 언덕은 층이 아니라 여기로 나온다 (출발점 대비 높이 m · 경사 % · 위성 해발 m)
    fields+=",\"roadAlt\":{\"doubleValue\":"+String(t.roadAlt,1)+"},\"grade\":{\"doubleValue\":"+String(t.grade,1)+"}"; mask+=",\"roadAlt\",\"grade\"";
    if(isfinite(t.elev)){ fields+=",\"elev\":{\"doubleValue\":"+String(t.elev,0)+"}"; mask+=",\"elev\""; }
    if(!strcmp(t.ctx,"cand") || !strcmp(t.ctx,"park")){      // 주차장 안 위치·궤적 (관제 원기둥)
      fields+=",\"psess\":{\"integerValue\":\""+String(t.psess)+"\"},\"inSec\":{\"integerValue\":\""+String(t.inSec)+"\"}";
      fields+=",\"pathM\":{\"doubleValue\":"+String(t.pathM,0)+"},\"turn\":{\"doubleValue\":"+String(t.turnDeg,0)+"}";
      fields+=String(",\"relOk\":{\"booleanValue\":")+(t.relOk?"true":"false")+"},\"relE\":{\"doubleValue\":"+String(t.relE,1)+"},\"relN\":{\"doubleValue\":"+String(t.relN,1)+"}";
      fields+=String(",\"lift\":{\"booleanValue\":")+(t.lift?"true":"false")+"}";
      mask+=",\"psess\",\"inSec\",\"pathM\",\"turn\",\"relOk\",\"relE\",\"relN\",\"lift\"";
      if(t.entOk){ fields+=",\"entLat\":{\"doubleValue\":"+String(t.entLat,6)+"},\"entLng\":{\"doubleValue\":"+String(t.entLng,6)+"}"; mask+=",\"entLat\",\"entLng\""; }
      if(t.trk[0]){ fields+=String(",\"ptrk\":{\"stringValue\":\"")+t.trk+"\"}"; mask+=",\"ptrk\""; }
    }
  }
  if(t.mpuOK){                // 자이로 있을 때만 회전(방향) 전송
    fields+=",\"heading\":{\"doubleValue\":"+String(t.heading,1)+"}";
    fields+=",\"yaw\":{\"doubleValue\":"+String(t.yawRate,1)+"}";
    mask+=",\"heading\",\"yaw\"";
    // 충격(진동)·충돌 감지
    fields+=",\"shock\":{\"doubleValue\":"+String(t.shockPeak,2)+"}";
    fields+=String(",\"impact\":{\"booleanValue\":")+(impactPending?"true":"false")+"}";
    mask+=",\"shock\",\"impact\"";
  }
  // 속도는 '항상' 전송(GPS 없거나 정지면 0) → 대시보드 속도가 옛값에 고정되지 않고 실시간 반영
  double spd = useFix ? useSpd : 0.0;
  fields+=",\"speed\":{\"doubleValue\":"+String(spd,1)+"}";
  fields+=String(",\"over\":{\"booleanValue\":")+((useFix && spd>SPEED_LIMIT)?"true":"false")+"}";
  mask+=",\"speed\",\"over\"";
  fields+=String(",\"moving\":{\"booleanValue\":")+(t.stationary?"false":"true")+"}";  // 정지/주행
  mask+=",\"moving\"";
#if SEND_FUEL
  fields+=",\"fuel\":{\"integerValue\":\""+String(FUEL_DEMO)+"\"}";   // ※데모용
  mask+=",\"fuel\"";
#endif
  String body=String("{\"writes\":[")+
    "{\"update\":{\"name\":\""+doc+"\",\"fields\":{"+fields+"}},\"updateMask\":{\"fieldPaths\":["+mask+"]}},"+
    "{\"transform\":{\"document\":\""+doc+"\",\"fieldTransforms\":[{\"fieldPath\":\"lastSeen\",\"setToServerValue\":\"REQUEST_TIME\"}]}}]}";
  String resp; int st=fsReq(path,body,resp);
  SerialMon.println("[리포트] "+String(st)+"  위성"+String(useSats)+(useFix?(modemSrc?"  좌표O(모뎀)":"  좌표O"):"  좌표X")
    +(t.bmeOK?("  고도"+String(t.absAlt,1)+"m"):"  고도X")
    +(t.mpuOK?("  방향"+String(t.heading,0)+"°"):"  방향X")
    +(useFix?("  속도"+String(spd,0)+"km/h"+(spd>SPEED_LIMIT?"(과속!)":"")):"")
    +(impactPending?"  ⚠충격!":""));
  if(st>0){ lastImpactSent=t.impactCount; repFail=0;      // 전송 성공 시 ack + 리포트 실패카운트 리셋
    if(t.trk[0]){ taskENTER_CRITICAL(&telMux); trkAckSeq=t.trkEnd; trkAckReq=true; taskEXIT_CRITICAL(&telMux); } }   // ★v45 보낸 궤적은 지워도 된다고 센서코어에 알림
  if(st==401){ idToken=""; login(); }
  else if(st<=0){ failStreak++; repFail++; } else failStreak=0;
}

// ── 데이터 수집(기록): sub=telemetry(주기) 또는 events(이벤트) ──
//   devices/CARO-001/{sub}/{id} 에 한 건 기록 + 서버시각(ts) 저장.
void logHistory(const String& sub, const String& evType, const Telem& t){
  if(idToken.length()<800) return;
  String id = String(millis())+"-"+String(logSeq++);
  String doc=String("projects/")+FB_PROJECT+"/databases/(default)/documents/devices/"+DEVICE_ID+"/"+sub+"/"+id;
  String f = "\"floor\":{\"doubleValue\":"+String(t.floor,1)+"}";   // ★ 반층 지원: 정수→double
  f += ",\"alt\":{\"doubleValue\":"+String(t.absAlt,1)+"}";
  f += String(",\"env\":{\"stringValue\":\"")+t.env+"\"}";
  // 충격 이벤트는 감쇠 전 '진짜 최대 세기'(evtPeak)를 기록 → 0.00g 허깨비 기록 방지
  float shockRec = (evType=="impact") ? t.evtPeak : t.shockPeak;
  if(t.mpuOK) f += ",\"heading\":{\"doubleValue\":"+String(t.heading,1)+"},\"shock\":{\"doubleValue\":"+String(shockRec,2)+"}";
  f += String(",\"ctx\":{\"stringValue\":\"")+t.ctx+"\"}";
  f += ",\"roadAlt\":{\"doubleValue\":"+String(t.roadAlt,1)+"},\"grade\":{\"doubleValue\":"+String(t.grade,1)+"}";
  if(t.inPark) f += ",\"psess\":{\"integerValue\":\""+String(t.psess)+"\"},\"relE\":{\"doubleValue\":"+String(t.relE,1)+"},\"relN\":{\"doubleValue\":"+String(t.relN,1)+"}";
  if(t.gpsQual>0){
    f += ",\"lat\":{\"doubleValue\":"+String(t.gpsLat,6)+"},\"lng\":{\"doubleValue\":"+String(t.gpsLng,6)+"}";
    f += ",\"speed\":{\"doubleValue\":"+String(t.gpsSpeed,1)+"}";
  }
  if(evType.length()) f += ",\"event\":{\"stringValue\":\""+evType+"\"}";
  // ★ v41: 이 기록 시점의 이동상태 저장. moving=true(주행중) / false(주차·정지중).
  //   충격 이벤트에서 이 값으로 '주행중 충격 vs 주차중 충격(뺑소니 의심)'을 대시보드가 구분한다.
  f += String(",\"moving\":{\"booleanValue\":")+(t.stationary?"false":"true")+"}";
  String path=String("/v1/projects/")+FB_PROJECT+"/databases/(default)/documents:commit";
  String body=String("{\"writes\":[")+
    "{\"update\":{\"name\":\""+doc+"\",\"fields\":{"+f+"}}},"+
    "{\"transform\":{\"document\":\""+doc+"\",\"fieldTransforms\":[{\"fieldPath\":\"ts\",\"setToServerValue\":\"REQUEST_TIME\"}]}}]}";
  String resp; int st=fsReq(path,body,resp);
  SerialMon.println("  [기록] "+sub+(evType.length()?("/"+evType):"")+" → "+String(st));
}
// 이벤트 감지 → 기록해야 하는지 판단(충격·과속진입·층변화) — 모뎀코어 실행, 스냅샷 기준
uint32_t lastImpactLogged=0;   // 여기까지의 충격 카운트를 기록 완료함
void logCheck(){
  Telem t=snapT();
  float fl = t.floor;
  // 충격: 새 충격(카운트 증가)마다 각각 한 건씩 기록 (합쳐지거나 유실되지 않게 카운트만큼 반복)
  while(lastImpactLogged != t.impactCount){ lastImpactLogged++; logHistory("events","impact",t); }
  // 과속 진입 순간만 기록
  bool over = (t.gpsQual>0 && t.gpsSpeed>SPEED_LIMIT);
  if(over && !wasOver){ logHistory("events","overspeed",t); }
  wasOver = over;
  // 층 변화 순간 기록
  if(lastFloorLogged==-999) lastFloorLogged=fl;
  else if(fl!=lastFloorLogged){ logHistory("events","floor",t); lastFloorLogged=fl; }
  // 주기 기록(telemetry) 60초마다
  if(millis()-lastLogMs > LOG_EVERY){ lastLogMs=millis(); logHistory("telemetry","",t); }
}

void pulse(int pin,int ms){ digitalWrite(pin,RELAY_ON); delay(ms); digitalWrite(pin,RELAY_OFF); }
void executeRelay(const String& type){
  SerialMon.println("  ▶ 실행: "+type);
  if(type=="unlock")      pulse(PIN_OPEN,600);
  else if(type=="lock")   pulse(PIN_LOCK,600);
  else if(type=="hazard"){ for(int i=0;i<5;i++){ pulse(PIN_HAZARD,300); delay(300); } }   // 3→5회
}
void markDone(const String& cmdId){
  String path=String("/v1/projects/")+FB_PROJECT+"/databases/(default)/documents:commit";
  String doc=String("projects/")+FB_PROJECT+"/databases/(default)/documents/devices/"+DEVICE_ID+"/commands/"+cmdId;
  String body=String("{\"writes\":[{\"update\":{\"name\":\"")+doc+
    "\",\"fields\":{\"status\":{\"stringValue\":\"done\"}}},\"updateMask\":{\"fieldPaths\":[\"status\"]}}]}";
  String resp; int st=fsReq(path,body,resp);
  SerialMon.println("  ✓ done "+String(st));
}

// ============ LTE 원격 OTA (무선 펌웨어 업데이트) ============
//   SIM7600 내장 HTTPS로 .bin을 조각조각 받아 ESP32 Update에 흘려넣고, 검증 성공 시에만 재부팅.
//   ★ 안전: 다운로드가 끊기거나 이미지가 깨지면 Update가 활성화하지 않아 '기존 펌웨어 그대로' 유지(벽돌 X).
//   ★ 전제: OTA 파티션으로 USB에서 1회 선(先)기록 필요(예: "Minimal SPIFFS 1.9MB APP with OTA").
//   대시보드가 devices/{id}/commands 에 {type:"update", url:"<firebase storage .bin URL>"} 를 넣으면 실행.
// HTTPREAD로 off 위치에서 want 바이트를 정확히 읽어 buf에 담음(바이너리 안전)
// off부터 want바이트 읽기. 모뎀별 HTTPREAD 형식차를 흡수:
//   시도1: AT+HTTPREAD=<off>,<want> (2-파라미터/랜덤액세스)
//   시도2: AT+HTTPREAD=<want>       (1-파라미터/순차) — 항상 앞에서부터 읽으므로 순차도 OK
//   응답 헤더도 "+HTTPREAD: DATA,<n>" / "+HTTPREAD,<n>" / "+HTTPREAD: <n>" 모두 허용
bool otaReadChunk(long off, int want, uint8_t* buf, int& got){
  got=0;
  for(int attempt=0; attempt<2; attempt++){
    delay(8);                            // 이전 응답 꼬리가 모뎀에서 빠질 짧은 틈
    while(SerialAT.available()) SerialAT.read();
    if(attempt==0) SerialAT.println("AT+HTTPREAD="+String(off)+","+String(want));
    else           SerialAT.println("AT+HTTPREAD="+String(want));
    uint32_t s=millis(); String hdr=""; int n=-1; bool err=false; int scanFrom=0;
    while(millis()-s<6000){
      if(SerialAT.available()){ hdr+=(char)SerialAT.read();
        int p=hdr.indexOf("+HTTPREAD", scanFrom);
        if(p>=0){ int e=hdr.indexOf('\n',p);
          if(e>0){
            // "+HTTPREAD" 뒤 첫 숫자 뭉치를 길이로 파싱(DATA, 콜론, 콤마 무시)
            String seg=hdr.substring(p+9,e); String digits="";
            for(unsigned i=0;i<seg.length();i++){ char cc=seg[i];
              if(cc>='0'&&cc<='9') digits+=cc; else if(digits.length()) break; }
            if(digits.length()){ int nn=digits.toInt();
              if(nn>0){ n=nn; break; }
              else scanFrom=e+1;         // "+HTTPREAD: 0"(직전 청크 꼬리) → 건너뛰고 계속 탐색
            }
          }
        }
        if(hdr.indexOf("ERROR")>=0){ err=true; break; }
      } else delay(1);
    }
    if(n>0){
      if(n>want) n=want;                 // 버퍼 넘침 방지
      int idx=0; uint32_t t=millis();
      while(idx<n && millis()-t<12000){
        if(SerialAT.available()){ buf[idx++]=(uint8_t)SerialAT.read(); t=millis(); }
        else delay(1);
      }
      got=idx;                            // 꼬리 대기 제거 → 다음 호출 시작의 버퍼클리어가 처리(속도↑)
      return idx==n;
    }
    // 첫 청크 실패 시 모뎀 원응답을 로그로(진단용)
    if(off==0){ String d=hdr; d.replace("\r","\\r"); d.replace("\n","\\n");
      if(d.length()>150) d=d.substring(0,150);
      SerialMon.println("[OTA] HTTPREAD"+String(attempt==0?"(2p)":"(1p)")+" 응답: ["+d+"]"); }
    if(!err) break;    // 타임아웃(응답없음)이면 형식 바꿔도 무의미 → 중단
  }
  return false;
}
void otaFromUrl(String url){
  if(url.length()<12){ SerialMon.println("[OTA] URL 없음"); return; }
  SerialMon.println("[OTA] 시작: "+url);
  otaState="downloading";
  cchClose(); at("AT+CCHSTOP",3000);           // Firestore SSL 세션 정리(모뎀 HTTP와 충돌 방지)
  at("AT+HTTPTERM",2000);
  if(at("AT+HTTPINIT",6000).indexOf("OK")<0){ SerialMon.println("[OTA] HTTPINIT 실패"); otaState="fail-init"; return; }
  at("AT+HTTPPARA=\"URL\",\""+url+"\"",5000);
  at("AT+HTTPPARA=\"SSLCFG\",0",3000);
  while(SerialAT.available()) SerialAT.read();
  SerialAT.println("AT+HTTPACTION=0");           // GET
  String act=readMark("+HTTPACTION:",90000);
  int p=act.indexOf("+HTTPACTION:"); long total=0; int code=0;
  if(p>=0){ String s=act.substring(p+12); s.trim();
    int c1=s.indexOf(','), c2=s.indexOf(',',c1+1);
    if(c1>0&&c2>0){ code=s.substring(c1+1,c2).toInt(); total=s.substring(c2+1).toInt(); } }
  SerialMon.println("[OTA] HTTP "+String(code)+" 크기="+String(total)+"B");
  if(code!=200 || total<100000){ SerialMon.println("[OTA] 다운로드 불가(코드/크기)"); at("AT+HTTPTERM",2000); otaState="fail-http"; return; }
  if(!Update.begin(total)){ SerialMon.println("[OTA] Update.begin 실패 — OTA 파티션 확인"); at("AT+HTTPTERM",2000); otaState="fail-part"; return; }
  const int CHUNK=4096;                   // 1KB→4KB: 왕복 1/4로 줄여 다운로드 2~3배 빠르게
  uint8_t* buf=(uint8_t*)malloc(CHUNK);   // 큰 버퍼는 힙에(태스크 스택 부담 방지)
  if(!buf){ SerialMon.println("[OTA] 메모리 부족"); Update.abort(); at("AT+HTTPTERM",2000); otaState="fail-mem"; return; }
  long off=0; int fails=0; int lastPct=-1;
  while(off<total){
    int want=(total-off>CHUNK)?CHUNK:(int)(total-off); int got=0;
    if(otaReadChunk(off,want,buf,got) && got>0){
      if(Update.write(buf,got)!=(size_t)got){ SerialMon.println("[OTA] write 실패"); Update.abort(); free(buf); at("AT+HTTPTERM",2000); otaState="fail-write"; return; }
      off+=got; fails=0;
      int pct=(int)(off*100/total);
      if(pct!=lastPct && pct%10==0){ lastPct=pct; SerialMon.println("[OTA] "+String(pct)+"%"); otaState="dl-"+String(pct); }
    } else if(++fails>6){ SerialMon.println("[OTA] 청크 연속실패 → 중단(기존 펌웨어 유지)"); Update.abort(); free(buf); at("AT+HTTPTERM",2000); otaState="fail-net"; return; }
  }
  free(buf);
  at("AT+HTTPTERM",2000);
  if(Update.end(true)){ SerialMon.println("[OTA] ✅ 검증완료 → 재부팅"); otaState="ok"; delay(1000); ESP.restart(); }
  else { SerialMon.println("[OTA] 검증 실패(기존 펌웨어 유지): "+String(Update.errorString())); otaState="fail-verify"; }
}
void pollCommand(){
  String path=String("/v1/projects/")+FB_PROJECT+"/databases/(default)/documents/devices/"+DEVICE_ID+":runQuery";
  String body="{\"structuredQuery\":{\"from\":[{\"collectionId\":\"commands\"}],"
              "\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"status\"},\"op\":\"EQUAL\","
              "\"value\":{\"stringValue\":\"pending\"}}},\"limit\":1}}";
  String resp; int st=fsReq(path,body,resp);
  g_lastPollHttp=st;                                   // ★ 백오프 판단용
  if(st!=200 && st!=401)                               // 문제일 때만 로그(정상 200은 조용히)
    SerialMon.println("[명령폴링] HTTP "+String(st)+(st==429?" · 할당량 초과(Firestore quota)":" · 통신실패")+" → 폴링 "+String(cmdPollEvery/1000.0,0)+"초로 늦춤");
  if(st==401){ idToken=""; login(); return; }
  if(st<=0){ failStreak++; return; } failStreak=0;
  if(st!=200) return;
  if(resp.indexOf("\"document\"")<0) return;
  String name=jval(resp,"name");
  String type=fieldStr(resp,"type");
  if(name.length()==0||type.length()==0) return;
  int sl=name.lastIndexOf('/'); String cmdId=name.substring(sl+1);
  if(cmdId==lastCmdId){ markDone(cmdId); return; }
  SerialMon.println("[명령] "+type+" ("+cmdId+")");
  lastCmdId=cmdId;
  // ★ 층 보정 명령: 건물마다 지하 시작층·층고가 달라서, 관리자가 '지금 이 차는 B3' 하고 알려주면
  //   그 지점을 기준으로 층을 재설정 → 어느 건물이든 정확. (value 예: "B3","B1","3","1")
  if(type=="setfloor"){
    String v=fieldStr(resp,"value"); v.trim();
    // ★ 입력 검증: 빈값·비정상 문자열이 조용히 1F로 오보정되는 걸 방지 (B/숫자 + 자릿수만 허용)
    bool ok=false; float fn=0; String digits = (v.length()>0 && (v[0]=='B'||v[0]=='b')) ? v.substring(1) : v;
    digits.trim();
    // ★ 반층 지원: 숫자 + (선택)소수점 한 개만 허용. 예) "3","B2","1.5","B1.5"
    bool numeric = digits.length()>0; int dots=0;
    for(unsigned i=0;i<digits.length();i++){ char c=digits[i];
      if(c=='.'){ if(++dots>1) numeric=false; }
      else if(!((c>='0'&&c<='9')||(i==0&&(c=='-'||c=='+')))) numeric=false; }
    if(numeric){
      float d = digits.toFloat();
      if(v[0]=='B'||v[0]=='b') fn = 1 - d;                 // B2→-1, B1.5→-0.5
      else { fn = d; if(fn==0) fn=1; }                     // 3→3F, 1.5→1.5F, "0"은 1F로
      fn = round(fn*2)/2.0f;                               // ★ 0.5단위로 정규화(반층 허용, 그 외 소수는 버림)
      if(fn>=-10 && fn<=200) ok=true;                      // 상식 범위 밖이면 거부
    }
    if(!ok){ SerialMon.println("  [층보정] 잘못된 값 무시: '"+v+"'"); markDone(cmdId); return; }
    // ★ 센서코어에 위임(groundAlt/_repFloor는 센서코어만 씀). 스핀락으로 코어간 쓰기순서 보장.
    taskENTER_CRITICAL(&telMux); calFloor=fn; calReq=true; taskEXIT_CRITICAL(&telMux);
    netForceReport=true;                              // 보정 즉시 대시보드에 반영
    SerialMon.println("  [층보정] 현재층="+v+" 요청 접수(센서코어 반영)");
  }
  else if(type=="resetfloor"){ taskENTER_CRITICAL(&telMux); resetReq=true; taskEXIT_CRITICAL(&telMux);
    netForceReport=true;
    SerialMon.println("  [층보정] 기준 초기화 요청 → GPS로 재학습"); }
  else if(type=="update"){                          // ★ LTE 원격 펌웨어 업데이트
    String url=fieldStr(resp,"url");
    markDone(cmdId);                                 // 재부팅 전에 먼저 done 처리(부팅 후 재실행 방지)
    otaFromUrl(url);                                 // 성공 시 내부에서 재부팅, 실패 시 기존 유지
    sslInit();                                       // 실패로 돌아온 경우 Firestore SSL 재초기화(즉시 복구)
    return;                                          // markDone 이미 함
  }
  else executeRelay(type);
  markDone(cmdId);
}

bool bringUp(){
  if(!modem.testAT(2000)){
    SerialMon.println("모뎀 꺼짐 → PWRKEY 자동 누름");
    modemPress(1200);
    bool ok=false; uint32_t s=millis();
    while(millis()-s<25000){ if(modem.testAT(800)){ ok=true; break; } delay(200); }  // 더 자주 확인 → 켜지자마자 진행
    if(!ok){ SerialMon.println("모뎀 부팅 안됨 — 전원/배선(D13·PWRKEY) 확인"); return false; }
    SerialMon.println("  ✓ 모뎀 자동부팅 완료");
  }
  modem.init();
  // ★★ 망 등록 대기: modem.waitForNetwork(60초)는 코어0을 통째로 붙잡아 IDLE0가 못 돌고
  //    워치독이 급식을 못 받아 리셋(=부팅 22초쯤 CPU0:net 재부팅)됐다.
  //    → 짧게 상태만 확인하고 매번 delay(300)으로 IDLE0에 양보(워치독 정상 급식).
  {
    bool netok=false; uint32_t s0=millis();
    while(millis()-s0 < 60000L){
      if(modem.isNetworkConnected()){ netok=true; break; }
      delay(300);                                  // ≥1틱 → IDLE0 실행 → 워치독 급식(리셋 방지)
    }
    if(!netok){ SerialMon.println("통신망 실패 — 잠시후 재시도"); return false; }
  }
  if(!modem.gprsConnect(APN,"","")){ SerialMon.println("데이터 실패 — 잠시후 재시도"); return false; }
  SerialMon.println("인터넷 IP="+modem.getLocalIP());
  sslInit();
#if USE_MODEM_GPS
  at("AT+CGPS=1",1500);        // 모뎀 내장 GNSS 켜기(GPS 안테나 있으면 위치 폴백으로 사용, 없으면 무해)
#endif
  netReady=true; failStreak=0;
  return true;
}

void netTask(void* pv);       // 모뎀 태스크(코어0) 전방 선언
void setup(){
  bootMs=millis();            // 부팅 시각(지하 추정 타이머 기준)
  pinMode(PIN_OPEN,OUTPUT);   digitalWrite(PIN_OPEN,RELAY_OFF);
  pinMode(PIN_LOCK,OUTPUT);   digitalWrite(PIN_LOCK,RELAY_OFF);
  pinMode(PIN_HAZARD,OUTPUT); digitalWrite(PIN_HAZARD,RELAY_OFF);

  SerialMon.begin(115200); delay(1000);
  SerialMon.println("\n=== CARO v45 정밀 측정판 (층은 주차장 안에서만) ===");

  // 센서 시작
  Wire.begin(21,22);
  mpuInit();
  SerialMon.println(mpuOK ? "MPU6050(자이로) OK" : "MPU6050 없음(배선확인)");
  if(mpuOK){
    SerialMon.println("자이로 영점 잡는 중… (차량 정지 상태 유지)");
    gyroCal();
    SerialMon.println("  ✓ 자이로 영점 완료 bias="+String(gzBias,2)+"°/s");
  }
  bmeInit();
  SerialMon.println(bmeOK ? ("BME280(기압계) OK  입구기압="+String(baseP,1)+"hPa") : "BME280 없음(배선확인)");
  // ★v45 측정 코어 설정 : BME280 상대 정밀도 ±0.6m, 층 단위 반층(0.5), 층고 3.3m 에서 시작(주차하며 학습)
  meas.cfg.sensSigma=0.60f; meas.cfg.floorStep=0.5f; meas.cfg.floorH=3.3f;
  nvsOK=prefs.begin("caro45",false);
  if(nvsOK && prefs.getBool("pkv",false)){
    meas.restorePark(prefs.getFloat("pka",0),prefs.getFloat("pkf",1),prefs.getDouble("pkla",0),prefs.getDouble("pklo",0),prefs.getBool("pke",false),prefs.getUShort("pks",0));
    pkSaved=true; pkSavedAlt=prefs.getFloat("pka",0);
    SerialMon.println("  주차장 상태 복원: 높이 "+String(pkSavedAlt,1)+"m");
  }
  lastMotionMs=millis();                   // 부팅 직후 정지차가 3초간 '이동중'으로 오판되지 않도록
  GPS.setRxBufferSize(2048);
  GPS.begin(9600, SERIAL_8N1, GPS_RX, 17);
  // ★v45 GPS 항법 설정(UBX-CFG-NAV5) : 차량용 모델 + 고도각 10° 아래 위성 제외. ESP32 D17 → GPS RX 선이 이어져 있을 때만 적용된다(없어도 무해)
  { uint8_t pl[36]={0}; pl[0]=0x03; pl[2]=4; pl[12]=10;
    uint8_t h[6]={0xB5,0x62,0x06,0x24,36,0}; uint8_t ca=0,cb=0;
    for(int i=2;i<6;i++){ ca+=h[i]; cb+=ca; } for(int i=0;i<36;i++){ ca+=pl[i]; cb+=ca; }
    delay(200); GPS.write(h,6); GPS.write(pl,36); GPS.write(ca); GPS.write(cb); }

  // LTE 시작
  SerialAT.setRxBufferSize(8192);
  SerialAT.begin(MODEM_BAUD, SERIAL_8N1, MODEM_RX, MODEM_TX);

  // ★ 센서를 한 번 발행해 두면(모뎀코어 첫 report가 빈 스냅샷을 쓰지 않음)
  gpsDrain(); imuSample(); publishSnap();

  // ★ 모뎀(LTE/Firebase)은 코어0 전용 태스크로 분리 → 망 대기(최대 60초) 중에도
  //   코어1의 센서 루프(GPS·자이로·기압계·충격)는 한 순간도 멈추지 않는다.
  //   스택은 SSL/JSON 문자열을 넉넉히 감당하도록 16KB.
  xTaskCreatePinnedToCore(netTask, "net", 16384, NULL, 1, NULL, 0);
  SerialMon.println("=== 듀얼코어 가동: 센서=코어1 / 모뎀=코어0 ===");
}

// ================= 모뎀 태스크 (코어0) =================
//   LTE 연결·로그인·리포트·명령폴링·기록. 센서값은 스냅샷(snapT)으로만 읽는다.
void netTask(void* pv){
  // ※ 워치독은 기본값 그대로 둔다. (disableCore0WDT()는 이 코어 버전에서 IDLE 훅이 사라진 태스크를
  //   계속 리셋하려다 "task not found" 로그를 폭주시킴.) netTask는 매 반복 delay()로 IDLE0에 양보하므로
  //   워치독은 정상 급식됨. 긴 모뎀 호출도 분리 전 단일코어에서 문제없이 돌던 코드라 그대로 안전.
  delay(800);                                // 모뎀 UART 안정 대기
  if(bringUp()){ if(login()) report();
    SerialMon.println("=== 준비완료! 앱 버튼→릴레이 / GPS→위치전송 ==="); }
  else SerialMon.println("=== PWRKEY 누르면 자동으로 이어서 연결됩니다 ===");
  for(;;){
    if(!netReady){ bringUp(); delay(500); continue; }
    if(failStreak>=5){                     // 연속실패가 지속되면 모뎀 재부팅(응답없음 먹통 상태를 빨리 복구)
      SerialMon.println("!! 통신 연속실패 → 모뎀 재부팅 시도");
      netReady=false; fsOpen=false; idToken=""; repFail=0; failStreak=0;
      modemPress(2600); delay(3000); continue;
    }
    if(idToken.length()<800){ if(!login()){ delay(1000); } continue; }
    uint32_t now=millis();
#if USE_MODEM_GPS
    if(now-lastMGps > 5000){ lastMGps=now; pollModemGps(); }   // 모뎀 GPS 5초마다(SSL 세션 열기 전 안전구간)
#endif
    // 명령 폴링 (★ 1.5초→4초: 폴링마다 SSL 접속을 새로 열기 때문에, 1.5초는 1분에 40번 핸드셰이크로
    //   모뎀을 과부하시켜 '응답없음' 먹통을 유발했음. 4초여도 원격 잠금/해제 반응은 충분히 빠름.)
    if(now-lastPoll > cmdPollEvery){ lastPoll=now; pollCommand();
      // ★ 적응형 백오프: 429(할당량초과)·통신실패면 간격을 2배씩(최대 60초) 늘려 부담↓, 정상(200)이면 4초로 복귀.
      if(g_lastPollHttp==429 || g_lastPollHttp<=0){ if(cmdPollEvery<60000) cmdPollEvery*=2; }
      else if(g_lastPollHttp==200){ cmdPollEvery=4000; }
    }
    if(netForceReport){ netForceReport=false; delay(250);              // 센서코어가 보정 반영·발행할 틈
      lastReport=millis(); report(); }                                 // 층보정 즉시 전송
    // 데이터 수집: 이벤트(충격·과속·층변화)와 60초 주기 기록
    logCheck();
    // 리포트 주기: 정지 12초, 움직임(주행/회전/오르내림)이면 2초, 충격이면 즉시
    Telem t=snapT();
    uint32_t repEvery = 12000;
    if(!t.stationary || t.gpsSpeed>SPEED_DEADBAND) repEvery = 2000;   // 주행 중 2초(새 연결 방식이라 여유 있게)
    if(t.impactCount != lastImpactSent) repEvery = 500;
    if(millis()-lastReport > repEvery){ lastReport=millis(); report(); }
    delay(20);
  }
}

// ================= 센서 루프 (코어1) =================
//   GPS·자이로·기압계·충격·층 추적만. 통신은 전혀 건드리지 않아 절대 멈추지 않는다.
void loop(){
  // 모뎀코어→센서코어 층보정 우편함 반영 (groundAlt/_repFloor는 이 코어만 씀).
  //   스핀락 안에선 플래그만 회수(짧게 유지), 실제 계산은 밖에서.
  bool doCal=false, doReset=false; float cf=1;
  taskENTER_CRITICAL(&telMux);
  if(calReq){ doCal=true; cf=calFloor; calReq=false; }
  if(resetReq){ doReset=true; resetReq=false; }
  taskEXIT_CRITICAL(&telMux);
  if(doCal){ bool okc=meas.setFloorHere(cf); pkSaved=false;
    SerialMon.println(okc ? ("  [층보정] 적용됨 → 현재 "+String(cf,1)+"층(관제 규약) 기준") : String("  [층보정] 실패(기압계 준비 안 됨)")); }
  if(doReset){ meas.resetGround(); pkSaved=false; if(nvsOK) prefs.putBool("pkv",false);
    SerialMon.println("  [층보정] 기준 초기화됨 → GPS로 재학습"); }
  { bool ak=false; uint32_t sq=0; taskENTER_CRITICAL(&telMux); if(trkAckReq){ ak=true; sq=trkAckSeq; trkAckReq=false; } taskEXIT_CRITICAL(&telMux);
    if(ak) meas.trackAckTo(sq); }                              // 전송 끝난 궤적 지우기
  // ★v45 주차장 안에 세워 둔 상태 보관 (재부팅해도 같은 층에서 이어 감)
  if(nvsOK && millis()-tPkChk>15000){ tPkChk=millis();
    if(meas.inPark && stationary && (!pkSaved || fabs(meas.alt-pkSavedAlt)>0.3)){
      prefs.putFloat("pka",meas.alt); prefs.putFloat("pkf",meas.floorCode); prefs.putDouble("pkla",meas.entLat); prefs.putDouble("pklo",meas.entLon);
      prefs.putBool("pke",meas.entValid); prefs.putUShort("pks",meas.session); prefs.putBool("pkv",true); pkSaved=true; pkSavedAlt=meas.alt;
    } else if(!meas.inPark && meas.ctx==caro::CTX_OUT && pkSaved){ prefs.putBool("pkv",false); pkSaved=false; }
  }

  gpsDrain();                                  // GPS 계속 읽기 (버퍼 넘침 방지)
  imuSample();                                 // 회전각 적분 + 충격 감지 계속
  uint32_t now=millis();
  // 고도(층수)를 자주 읽어 램프·엘리베이터에서도 부드럽게 추적
  if(now-lastBme >= 100){ lastBme=now; bmeRead(); }   // ★v45 600ms → 100ms
  // 센서 값 5초마다 시리얼 출력 (살아있는지 눈으로 확인)
  if(now-lastSensorPrint > 5000){ lastSensorPrint=now;
    mpuPrint();
    SerialMon.println("[GPS] 위성 "+String(gpsSats)+"개 HDOP "+String(gpsHdop,1)+" fix="+String(gpsQual>0?(gpsDrOnly?"O(추측항법)":"O"):(gpsSats>0?"X(정확도 낮아 버림)":"X(실외에서)"))+" 체크섬오류 "+String(gpsBadSum)
      +"  "+(gpsQual>0?(String(gpsLat,6)+","+String(gpsLng,6)):String("좌표 탐색중")));
    SerialMon.println("[고도] "+(bmeOK?(String(meas.alt,2)+"m ±"+String(meas.altErr,2)+"  층 "+String(meas.floorCode,1)+" (신뢰 "+String(meas.floorConf)+"%) ["+String(envStr())+"] 수직 "+String(meas.vz,2)+"m/s 층고"+String(meas.cfg.floorH,2)+"m  | 주행고도 "+String(meas.roadAlt,1)+"m 경사 "+String(meas.grade,1)+"%"):String("기압계 없음"))
      +"  [방향] "+(mpuOK?(String(heading,0)+"°"):"X")
      +"  [속도] "+(gpsQual>0?(String(gpsSpeed,0)+"km/h"+(gpsSpeed>SPEED_LIMIT?" 과속!":"")):"탐색중")
      +"  [충격] "+(mpuOK?(String(shockPeak,2)+"g"+(impactFlag?" ⚠":"")):"X")
      +"  ["+(stationary?"정지":"이동중")+"]");
  }
  publishSnap();                               // 최신 텔레메트리 스냅샷 발행(모뎀코어가 읽음)
  delay(20);                                   // ~50Hz 유지 (충격/jerk 임계값 튜닝 그대로 — 이제 통신 중에도 안 굶음)
}
