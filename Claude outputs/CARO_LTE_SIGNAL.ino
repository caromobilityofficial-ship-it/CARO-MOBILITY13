// CARO v9.8 기판 — LTE 신호 측정기 (안테나·단자 고를 때 쓴다)
// 시리얼 모니터 115200. 2초마다 신호 세기를 한 줄씩 보여 준다.
// 안테나를 다른 단자로 옮기거나 다른 안테나로 바꿔 가며, 숫자가 가장 좋은 조합을 찾는다. 서버 접속·계정 필요 없음.
#include <Arduino.h>
const int PIN_LED = 2, PIN_M_RX = 16, PIN_M_TX = 17, PIN_M_ONOFF = 4;
HardwareSerial MODEM(2);

String at(const char* cmd, uint32_t ms = 1500) {
  while (MODEM.available()) MODEM.read();
  MODEM.print(cmd); MODEM.print("\r");
  String r; uint32_t t0 = millis();
  while (millis() - t0 < ms) { while (MODEM.available()) r += (char)MODEM.read();
    if (r.indexOf("\r\nOK\r\n") >= 0 || r.indexOf("ERROR") >= 0) break; delay(5); }
  r.replace("\r", ""); r.trim(); return r;
}
String lineOf(const String& r, const char* key) {            // 응답에서 key 로 시작하는 줄
  int i = r.indexOf(key); if (i < 0) return ""; int e = r.indexOf('\n', i); return (e < 0 ? r.substring(i) : r.substring(i, e));
}
String field(const String& s, int n) {                       // 쉼표로 나눈 n번째 칸 (0부터)
  int p = 0; for (int i = 0; i < n; i++) { p = s.indexOf(',', p); if (p < 0) return ""; p++; }
  int e = s.indexOf(',', p); String f = (e < 0 ? s.substring(p) : s.substring(p, e)); f.trim(); f.replace("\"", ""); return f;
}
bool modemOn() { for (int i = 0; i < 4; i++) if (at("AT", 300).indexOf("OK") >= 0) return true; return false; }

void setup() {
  pinMode(PIN_LED, OUTPUT); pinMode(PIN_M_ONOFF, OUTPUT); digitalWrite(PIN_M_ONOFF, LOW);
  Serial.begin(115200); delay(500);
  Serial.println("\n===== CARO LTE 신호 측정기 =====");
  MODEM.begin(115200, SERIAL_8N1, PIN_M_RX, PIN_M_TX);
  bool on = false;
  for (int i = 0; i < 50 && !on; i++) { on = at("AT", 300).indexOf("OK") >= 0; }     // 스스로 켜지는 것을 15초까지 기다림
  if (!on) { Serial.println("모뎀 응답 없음 → 전원 버튼 5초 누름"); digitalWrite(PIN_M_ONOFF, HIGH); delay(5000); digitalWrite(PIN_M_ONOFF, LOW);
    for (int i = 0; i < 80 && !on; i++) { on = at("AT", 250).indexOf("OK") >= 0; } }
  Serial.println(on ? "모뎀 켜짐" : "★모뎀이 대답하지 않습니다 (쉴드에 끝까지 꽂혔는지 확인)");
  at("ATE0"); at("AT+CMEE=2");
  Serial.println("모델 : " + at("AT+CGMM") + "  /  펌웨어 : " + at("AT+CGMR"));
  Serial.println("유심 : " + lineOf(at("AT+CPIN?"), "+CPIN"));
  Serial.println("쓸 수 있는 밴드 설정 : " + lineOf(at("AT#BND?"), "#BND"));
  Serial.println("--------------------------------------------------------------");
  Serial.println("신호(CSQ) : 0~31, 클수록 좋음.  10 미만 = 약함 / 10~14 = 보통 / 15 이상 = 좋음");
  Serial.println("RSRP(dBm) : 0 에 가까울수록 좋음. -100 이상 = 좋음 / -110 = 보통 / -120 이하 = 매우 약함");
  Serial.println("--------------------------------------------------------------");
}

int best = -1;
void loop() {
  if (!modemOn()) { Serial.println("★모뎀 응답 없음"); delay(2000); return; }
  String csqL = lineOf(at("AT+CSQ"), "+CSQ");              // +CSQ: 9,4
  String regL = lineOf(at("AT+CEREG?"), "+CEREG");         // +CEREG: 0,5
  String rf   = lineOf(at("AT#RFSTS", 3000), "#RFSTS");    // #RFSTS: "450 08",1550,-108,-78,-13,....,ABND,...
  String sg   = lineOf(at("AT#SGACT?"), "#SGACT");
  int csq = -1; { int k = csqL.indexOf(':'); if (k >= 0) csq = csqL.substring(k + 1).toInt(); }
  int reg = -1; { int k = regL.indexOf(','); if (k >= 0) reg = regL.substring(k + 1).toInt(); }
  String body = rf.substring(rf.indexOf(':') + 1); body.trim();
  String plmn = field(body, 0), earfcn = field(body, 1), rsrp = field(body, 2), rsrq = field(body, 4), band = field(body, 15), sinr = field(body, 18);
  const char* grade = (csq < 0 || csq == 99) ? "★신호 없음" : csq < 10 ? "약함" : csq < 15 ? "보통" : "좋음";
  const char* regS = reg == 1 ? "붙음(국내)" : reg == 5 ? "붙음(로밍)" : reg == 2 ? "찾는 중" : reg == 3 ? "★거부됨" : "★안 붙음";
  if (csq >= 0 && csq != 99 && csq > best) best = csq;
  String bar; for (int i = 0; i < 31; i++) bar += (csq != 99 && i < csq) ? '#' : '.';
  Serial.printf("신호 %2d [%s] %s | RSRP %s dBm | 품질 RSRQ %s SINR %s | 밴드 B%s (채널 %s, 망 %s) | %s | 데이터 통로 %s | 지금까지 최고 %d\n",
    csq, bar.c_str(), grade, rsrp.length() ? rsrp.c_str() : "?", rsrq.length() ? rsrq.c_str() : "?", sinr.length() ? sinr.c_str() : "?",
    band.length() ? band.c_str() : "?", earfcn.length() ? earfcn.c_str() : "?", plmn.length() ? plmn.c_str() : "?", regS,
    sg.indexOf("1,1") >= 0 ? "열림" : "닫힘", best);
  static int n = 0; if (++n % 10 == 1) Serial.println("   (원본) " + rf);
  digitalWrite(PIN_LED, csq >= 10 && csq != 99);            // 파란 LED : 신호 10 이상이면 켜짐
  delay(1500);
}
