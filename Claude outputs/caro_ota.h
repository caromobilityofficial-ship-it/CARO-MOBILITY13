// =====================================================================
//  caro_ota.h — 원격 펌웨어 업데이트 (v9.9-23)
// ---------------------------------------------------------------------
//  방식 : 깃허브(관제 사이트)의 fw 폴더에 올려 둔 '암호화된 펌웨어' 를 기기가 LTE 로 받아 스스로 갈아 끼운다.
//    fw/<기기ID>.txt  : 안내문 한 줄  "v1|버전|크기|SHA256|IV|HMAC"
//    fw/<기기ID>.b64  : 펌웨어를 AES-256-CTR 로 암호화한 뒤 base64 글자로 바꾼 것 (줄바꿈 없음)
//  안전 :
//    · 열쇠(OTA_KEY, config.h)가 없으면 안내문을 만들 수도, 펌웨어를 풀 수도 없다 → 사이트가 털려도 가짜 펌웨어는 안 들어간다.
//      펌웨어 안의 서버 비밀번호도 암호화돼 있어서 공개 저장소에 올려도 읽을 수 없다.
//    · 다 받은 뒤 SHA256 이 맞을 때만 갈아 끼운다. 받다가 끊기면 지금 펌웨어 그대로 돈다.
//    · 새 펌웨어가 서버에 한 번도 붙지 못하면(20분) 또는 부팅을 4번 되풀이하면 예전 펌웨어로 되돌아간다.
//  이 파일은 모뎀·플래시를 직접 만지지 않는다(받기·쓰기는 함수로 넘겨받는다) → PC 에서 그대로 시험한다.
// =====================================================================
#pragma once
#include <string.h>
#include <stdlib.h>
#include <stdint.h>
#ifndef OTA_HOST_TEST
#include "mbedtls/aes.h"
#include "mbedtls/md.h"
#include "mbedtls/base64.h"
#endif

#define OTA_CHUNK 3600                      // 한 번에 받는 원본 크기 (16 과 3 의 배수 → 암호 블록·base64 경계가 딱 맞는다). base64 로 4800 글자

struct OtaManifest { char ver[32]; long size; uint8_t sha[32]; uint8_t iv[16]; };
// 받기 : path 의 [r0, r1] 바이트(둘 다 포함, r0 < 0 이면 전체)를 out 에 담고 길이를 돌려준다. 실패는 음수
typedef int  (*OtaFetch)(const char* path, long r0, long r1, char* out, int cap);
typedef bool (*OtaSink)(const uint8_t* d, int n);          // 플래시에 쓰기
typedef void (*OtaProgress)(int pct);

static inline int otaHexVal(char c) { return (c >= '0' && c <= '9') ? c - '0' : (c >= 'a' && c <= 'f') ? c - 'a' + 10 : (c >= 'A' && c <= 'F') ? c - 'A' + 10 : -1; }
static inline bool otaHex(const char* s, int n, uint8_t* out) {          // 16진 글자 2n 개 → n 바이트
  for (int i = 0; i < n; i++) { int a = otaHexVal(s[2 * i]), b = otaHexVal(s[2 * i + 1]); if (a < 0 || b < 0) return false; out[i] = (uint8_t)(a * 16 + b); }
  return true;
}
static inline bool otaHmac(const uint8_t key[32], const char* msg, int len, uint8_t out[32]) {
  const mbedtls_md_info_t* inf = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256); if (!inf) return false;
  mbedtls_md_context_t c; mbedtls_md_init(&c); bool ok = mbedtls_md_setup(&c, inf, 1) == 0 && mbedtls_md_hmac_starts(&c, key, 32) == 0
    && mbedtls_md_hmac_update(&c, (const unsigned char*)msg, len) == 0 && mbedtls_md_hmac_finish(&c, out) == 0;
  mbedtls_md_free(&c); return ok;
}
// 안내문 해석 + 서명 확인.  0 = 정상 / -1 형식 / -2 서명 틀림 / -3 크기 이상
static inline int otaParseManifest(const char* txt, const uint8_t key[32], OtaManifest& m) {
  char b[400]; int n = 0; while (txt[n] && txt[n] != '\r' && txt[n] != '\n' && n < (int)sizeof(b) - 1) { b[n] = txt[n]; n++; } b[n] = 0;
  char* f[6]; int k = 0; f[k++] = b; for (char* p = b; *p && k < 6; p++) if (*p == '|') { *p = 0; f[k++] = p + 1; }
  if (k != 6 || strcmp(f[0], "v1") != 0) return -1;
  if (strlen(f[1]) == 0 || strlen(f[1]) >= sizeof m.ver || strlen(f[3]) != 64 || strlen(f[4]) != 32 || strlen(f[5]) != 64) return -1;
  uint8_t mac[32], want[32]; if (!otaHex(f[3], 32, m.sha) || !otaHex(f[4], 16, m.iv) || !otaHex(f[5], 32, want)) return -1;
  char msg[400]; int ml = snprintf(msg, sizeof msg, "v1|%s|%s|%s|%s", f[1], f[2], f[3], f[4]);
  if (!otaHmac(key, msg, ml, mac)) return -2;
  uint8_t diff = 0; for (int i = 0; i < 32; i++) diff |= (uint8_t)(mac[i] ^ want[i]); if (diff) return -2;
  strcpy(m.ver, f[1]); m.size = atol(f[2]); if (m.size < 100000L || m.size > 1900000L) return -3;
  return 0;
}
// 펌웨어 받기 → 풀기 → 쓰기 → SHA256 확인.  0 = 정상 / -10 받기 실패 / -11 base64 / -12 쓰기 실패 / -13 SHA 틀림 / -14 준비 실패
static inline int otaDownload(const OtaManifest& m, const uint8_t key[32], const char* path, OtaFetch fetch, OtaSink sink, OtaProgress prog) {
  static char  b64[OTA_CHUNK / 3 * 4 + 16];
  static uint8_t enc[OTA_CHUNK + 8], dec[OTA_CHUNK + 8];
  const mbedtls_md_info_t* inf = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256); if (!inf) return -14;
  mbedtls_md_context_t sh; mbedtls_md_init(&sh); mbedtls_aes_context aes; mbedtls_aes_init(&aes);
  uint8_t nc[16], sb[16]; size_t ncoff = 0; memcpy(nc, m.iv, 16); memset(sb, 0, 16);
  int rc = 0, lastPct = -1;
  if (mbedtls_md_setup(&sh, inf, 0) != 0 || mbedtls_md_starts(&sh) != 0 || mbedtls_aes_setkey_enc(&aes, key, 256) != 0) rc = -14;
  for (long off = 0; rc == 0 && off < m.size; ) {
    long n = m.size - off; if (n > OTA_CHUNK) n = OTA_CHUNK;
    long b0 = off / 3 * 4, bl = (n + 2) / 3 * 4;                       // base64 글자 위치·개수 (마지막 조각은 '=' 채움 포함)
    int got = -1;
    for (int tr = 0; tr < 6 && got != bl; tr++) got = fetch(path, b0, b0 + bl - 1, b64, (int)sizeof b64);   // 조각마다 6번까지 다시 받는다
    if (got != bl) { rc = -10; break; }
    size_t dl = 0; if (mbedtls_base64_decode(enc, sizeof enc, &dl, (const unsigned char*)b64, (size_t)bl) != 0 || (long)dl != n) { rc = -11; break; }
    if (mbedtls_aes_crypt_ctr(&aes, (size_t)n, &ncoff, nc, sb, enc, dec) != 0) { rc = -14; break; }
    if (mbedtls_md_update(&sh, dec, (size_t)n) != 0) { rc = -14; break; }
    if (!sink(dec, (int)n)) { rc = -12; break; }
    off += n;
    int pct = (int)(off * 100 / m.size); if (prog && pct != lastPct) { lastPct = pct; prog(pct); }
  }
  if (rc == 0) { uint8_t h[32]; if (mbedtls_md_finish(&sh, h) != 0) rc = -14; else { uint8_t d = 0; for (int i = 0; i < 32; i++) d |= (uint8_t)(h[i] ^ m.sha[i]); if (d) rc = -13; } }
  mbedtls_md_free(&sh); mbedtls_aes_free(&aes);
  return rc;
}
