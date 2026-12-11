// CARO IoT v9.8 기판 점검용 스케치 (USB-C 만 꽂고 시험) — 서버 접속·계정 필요 없음
// 시리얼 모니터 115200 으로 보면 3초마다 GPS / 자이로 / 기압센서 / LTE 모뎀 상태가 한 줄씩 나온다.
// 릴레이·CAN 은 건드리지 않는다 (U2, U3 이 없어도 됨).
#include <Arduino.h>
#include <Wire.h>

const int PIN_LED = 2, PIN_LED2 = 12, PIN_SDA = 21, PIN_SCL = 22, PIN_BUZZ = 15;
const int PIN_M_RX = 16, PIN_M_TX = 17, PIN_M_ONOFF = 4;
int PIN_G_RX = 14, PIN_G_TX = 27;
HardwareSerial GPS(1);
HardwareSerial MODEM(2);

// ---------- GPS ----------
int gpsHear(int rxPin, uint32_t ms) {            // 듣기만 해서 글자가 들어오는 핀을 찾는다
  GPS.end(); GPS.begin(9600, SERIAL_8N1, rxPin, -1);
  uint32_t t0 = millis(); int n = 0;
  while (millis() - t0 < ms && n < 24) { while (GPS.available()) { GPS.read(); n++; } delay(2); }
  GPS.end(); return n;
}
String gline; uint32_t gBytes = 0, gLines = 0, gBad = 0;
bool gFix = false; int gSat = 0; double gLat = 0, gLon = 0; float gHdop = 0, gSpd = 0; String gTime = "";
bool nmeaOk(const String& s) {                   // $....*HH 체크섬 확인
  int st = s.indexOf('*'); if (s.length() < 9 || s[0] != '$' || st < 0 || st + 2 >= (int)s.length()) return false;
  uint8_t c = 0; for (int i = 1; i < st; i++) c ^= (uint8_t)s[i];
  return c == (uint8_t)strtol(s.substring(st + 1, st + 3).c_str(), nullptr, 16);
}
double dm2deg(const String& v, const String& h) {
  if (v.length() < 4) return 0; double x = v.toDouble(); int d = (int)(x / 100); double r = d + (x - d * 100) / 60.0;
  return (h == "S" || h == "W") ? -r : r;
}
void gpsParse(String s) {
  if (!nmeaOk(s)) { gBad++; return; }
  gLines++; s = s.substring(0, s.indexOf('*'));
  String f[20]; int n = 0, p = 0;
  while (n < 20) { int c = s.indexOf(',', p); if (c < 0) { f[n++] = s.substring(p); break; } f[n++] = s.substring(p, c); p = c + 1; }
  String id = f[0].substring(3);
  if (id == "GGA" && n > 8) { gSat = f[7].toInt(); gHdop = f[8].toFloat(); gFix = f[6].toInt() > 0;
    if (gFix) { gLat = dm2deg(f[2], f[3]); gLon = dm2deg(f[4], f[5]); } if (f[1].length() >= 6) gTime = f[1].substring(0, 6); }
  if (id == "RMC" && n > 7) { if (f[2] == "A") { gFix = true; gLat = dm2deg(f[3], f[4]); gLon = dm2deg(f[5], f[6]); gSpd = f[7].toFloat() * 1.852f; } }
}
void gpsPump() {
  while (GPS.available()) { char c = GPS.read(); gBytes++;
    if (c == '\n') { gline.trim(); if (gline.length()) gpsParse(gline); gline = ""; }
    else if (gline.length() < 120) gline += c; else gline = ""; }
}

// ---------- 센서 ----------
bool i2cOk(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }
bool rdN(uint8_t a, uint8_t r, uint8_t* b, int n) {
  Wire.beginTransmission(a); Wire.write(r); if (Wire.endTransmission(false)) return false;
  if (Wire.requestFrom((int)a, n) != n) return false; for (int i = 0; i < n; i++) b[i] = Wire.read(); return true;
}
void wr8(uint8_t a, uint8_t r, uint8_t v) { Wire.beginTransmission(a); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
bool imuOk = false; uint8_t bmpA = 0, bmpId = 0;
void sensInit() {
  uint8_t who = 0; imuOk = i2cOk(0x68) && rdN(0x68, 0x75, &who, 1) && (who == 0x68 || who == 0x70 || who == 0x72 || who == 0x98);
  if (imuOk) { wr8(0x68, 0x6B, 0x00); wr8(0x68, 0x1C, 0x08); }               // 깨우기, ±4g
  bmpA = 0;
  for (uint8_t a : {0x77, 0x76}) { uint8_t id = 0;
    if (i2cOk(a) && rdN(a, 0x00, &id, 1) && (id == 0x60 || id == 0x50)) { bmpA = a; bmpId = id; break; } }
}
String imuLine() {
  uint8_t b[6]; if (!imuOk || !rdN(0x68, 0x3B, b, 6)) return "자이로(MPU) : ★응답 없음";
  float x = (int16_t)(b[0] << 8 | b[1]) / 8192.0f, y = (int16_t)(b[2] << 8 | b[3]) / 8192.0f, z = (int16_t)(b[4] << 8 | b[5]) / 8192.0f;
  char t[96]; snprintf(t, sizeof t, "자이로(MPU) : OK  x=%.2f y=%.2f z=%.2f  합=%.2fg (가만히 두면 1.00 근처)", x, y, z, sqrtf(x * x + y * y + z * z));
  return t;
}
String bmpLine() {
  if (!bmpA) return "기압센서(BMP390) : ★응답 없음";
  char t[80]; snprintf(t, sizeof t, "기압센서(BMP390) : OK  주소 0x%02X  칩ID 0x%02X", bmpA, bmpId); return t;
}

// ---------- 모뎀 ----------
String at(const char* cmd, uint32_t ms = 1500) {
  while (MODEM.available()) MODEM.read();
  MODEM.print(cmd); MODEM.print("\r");
  String r; uint32_t t0 = millis();
  while (millis() - t0 < ms) { while (MODEM.available()) r += (char)MODEM.read(); gpsPump();
    if (r.indexOf("\r\nOK\r\n") >= 0 || r.indexOf("ERROR") >= 0) break; delay(5); }
  r.replace("\r", ""); r.replace("\n\n", "\n"); r.trim(); r.replace("\n", " | "); return r;
}
bool mdmOn = false; uint32_t tMdm = 0;
void modemStart() {
  for (int i = 0; i < 10 && !mdmOn; i++) { mdmOn = at("AT", 300).indexOf("OK") >= 0; }
  if (!mdmOn) { Serial.println("[모뎀] 응답 없음 → 전원 버튼 5초 누름"); digitalWrite(PIN_M_ONOFF, HIGH);
    uint32_t t = millis(); while (millis() - t < 5000) { gpsPump(); delay(20); } digitalWrite(PIN_M_ONOFF, LOW);
    for (int i = 0; i < 60 && !mdmOn; i++) { mdmOn = at("AT", 250).indexOf("OK") >= 0; } }
  Serial.println(mdmOn ? "[모뎀] 켜짐 (AT OK)" : "[모뎀] ★AT 응답 없음");
  if (mdmOn) { at("ATE0"); Serial.println("[모뎀] 모델 : " + at("AT+CGMM")); }
}
void modemStatus() {
  if (!mdmOn) { modemStart(); if (!mdmOn) return; }
  String sim = at("AT+CPIN?"), csq = at("AT+CSQ"), reg = at("AT+CEREG?"), op = at("AT+COPS?", 3000);
  Serial.println("[모뎀] 유심 : " + String(sim.indexOf("READY") >= 0 ? "OK (READY)" : ("★" + sim).c_str()));
  int q = -1; int k = csq.indexOf("+CSQ:"); if (k >= 0) q = csq.substring(k + 5).toInt();
  Serial.printf("[모뎀] 신호 : %s  (%s)\n", csq.c_str(), q == 99 || q < 0 ? "★신호 없음 — 안테나 확인" : (q >= 10 ? "좋음" : "약함"));
  int r = -1; k = reg.indexOf(','); if (k >= 0) r = reg.substring(k + 1).toInt();
  Serial.printf("[모뎀] 망 등록 : %s  (%s)\n", reg.c_str(), r == 1 ? "OK 국내망" : r == 5 ? "OK 로밍" : r == 2 ? "찾는 중" : r == 3 ? "★거부됨" : "★미등록");
  Serial.println("[모뎀] 통신사 : " + op);
}

void setup() {
  for (int p : {PIN_LED, PIN_LED2, PIN_BUZZ, PIN_M_ONOFF}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  Serial.begin(115200); delay(500);
  Serial.println("\n===== CARO v9.8 기판 점검 =====");
  for (int i = 0; i < 5; i++) { digitalWrite(PIN_BUZZ, HIGH); delay(100); digitalWrite(PIN_BUZZ, LOW); delay(100); }   // 부저 삐 5번 (U2 칩이 꽂혀 있어야 소리가 난다)
  for (int i = 0; i < 3; i++) { digitalWrite(PIN_LED, 1); digitalWrite(PIN_LED2, 1); delay(150); digitalWrite(PIN_LED, 0); digitalWrite(PIN_LED2, 0); delay(150); }
  Wire.begin(PIN_SDA, PIN_SCL, 100000); sensInit();
  Serial.println(imuOk ? "[센서] 자이로(MPU) 인식 OK" : "[센서] ★자이로(MPU) 안 보임");
  Serial.println(bmpA ? "[센서] 기압센서(BMP390) 인식 OK" : "[센서] ★기압센서(BMP390) 안 보임");
  int a = gpsHear(14, 1500), b = gpsHear(27, 1500);
  if (a < 24 && b >= 24) { PIN_G_RX = 27; PIN_G_TX = 14; }
  Serial.printf("[GPS] GPIO14 쪽 %s / GPIO27 쪽 %s → %s\n", a >= 24 ? "데이터 들림" : "조용함", b >= 24 ? "데이터 들림" : "조용함",
                (a >= 24 || b >= 24) ? "GPS 모듈 살아 있음" : "★GPS 에서 아무것도 안 옴 (전원·꽂힌 방향 확인)");
  GPS.begin(9600, SERIAL_8N1, PIN_G_RX, PIN_G_TX);
  MODEM.begin(115200, SERIAL_8N1, PIN_M_RX, PIN_M_TX); modemStart();
}

uint32_t tRep = 0, lastBytes = 0;
void loop() {
  gpsPump();
  if (millis() - tRep >= 3000) { tRep = millis();
    digitalWrite(PIN_LED, gFix); digitalWrite(PIN_LED2, !digitalRead(PIN_LED2));
    Serial.println("----------------------------------------");
    uint32_t d = gBytes - lastBytes; lastBytes = gBytes;
    if (d == 0) Serial.println("GPS : ★데이터 없음");
    else if (!gFix) Serial.printf("GPS : 데이터 들어옴(%lu자/3초, 문장 %lu, 깨짐 %lu) · 위성 %d개 · 아직 위치 못 잡음 — 창가/밖에서 1~5분 기다림\n", (unsigned long)d, (unsigned long)gLines, (unsigned long)gBad, gSat);
    else Serial.printf("GPS : ★위치 잡힘  위성 %d개  위도 %.6f  경도 %.6f  속도 %.1fkm/h  HDOP %.1f  UTC %s\n", gSat, gLat, gLon, gSpd, gHdop, gTime.c_str());
    if (!imuOk || !bmpA) sensInit();
    Serial.println(imuLine()); Serial.println(bmpLine());
    if (millis() - tMdm >= 15000 || tMdm == 0) { tMdm = millis(); modemStatus(); }
  }
}
