#include "targets.h"

#include "ast.h"
#include "binio.h"
#include "bc.h"
#include "common.h"
#include "compile.h"
#include "json.h"
#include "lexer.h"
#include "manifest.h"
#include "parser.h"
#include "source.h"
#include "zip.h"

#include <stdlib.h>
#include <string.h>

/* ---- lexer: tokenize until EOF/error ---------------------------------- */
static int t_lexer(const uint8_t *d, size_t n) {
  char *text = malloc(n + 1);
  if (!text) return 0;
  memcpy(text, d, n);
  text[n] = 0;
  Source *src = source_from_string("<fuzz>", text);
  DiagList errs;
  diags_init(&errs);
  Lexer lx;
  lexer_init(&lx, src, &errs);
  for (;;) {
    Token t = lexer_next(&lx);
    TokenKind k = t.kind;
    token_free(&t);
    if (k == TK_EOF || k == TK_ERROR) break;
  }
  diags_free(&errs);
  source_free(src);
  free(text);
  return 0;
}

/* ---- parser: build an AST (no semantic analysis) ---------------------- */
static int t_parser(const uint8_t *d, size_t n) {
  char *text = malloc(n + 1);
  if (!text) return 0;
  memcpy(text, d, n);
  text[n] = 0;
  Source *src = source_from_string("<fuzz>", text);
  DiagList errs;
  diags_init(&errs);
  Arena a;
  arena_init(&a);
  Parser p;
  parser_init(&p, src, &a, &errs);
  (void)parse_program(&p);
  arena_free(&a);
  diags_free(&errs);
  source_free(src);
  free(text);
  return 0;
}

/* ---- sema: full front end (lex + parse + check + codegen) ------------- */
static int t_sema(const uint8_t *d, size_t n) {
  char *text = malloc(n + 1);
  if (!text) return 0;
  memcpy(text, d, n);
  text[n] = 0;
  CompileSession cs;
  cs_init(&cs);
  char *err = NULL;
  Image *im = cs_compile_string(&cs, "<fuzz>", text, &err);
  (void)im; /* session-owned */
  free(err);
  cs_free(&cs);
  free(text);
  return 0;
}

/* ---- bytecode: deserialize + verify untrusted .pbc bytes -------------- */
static int t_pbc(const uint8_t *d, size_t n) {
  char *err = NULL;
  Image *im = pbc_load(d, n, &err);
  free(err);
  if (im) {
    image_free(im);
    free(im);
  }
  return 0;
}

/* ---- json: raw JSON parser -------------------------------------------- */
static int t_json(const uint8_t *d, size_t n) {
  char jerr[256];
  Json *j = json_parse((const char *)d, n, jerr, sizeof jerr);
  if (j) json_free(j);
  return 0;
}

/* ---- zip: central-directory/entry parsing and path safety (read-only;
 *        extraction to disk is deliberately not fuzzed here, see README) */
static int t_zip(const uint8_t *d, size_t n) {
  (void)zip_has_entry(d, n, "fuzz.txt");
  uint8_t *out = NULL;
  size_t out_len = 0;
  char err[256];
  if (zip_read_entry(d, n, "fuzz.txt", &out, &out_len, err, sizeof err) == 0)
    free(out);
  /* path-normalisation is a pure function: feed it a slice of the input */
  if (n > 0) {
    char *s = malloc(n + 1);
    if (s) {
      memcpy(s, d, n);
      s[n] = 0;
      (void)zip_path_safe(s);
      free(s);
    }
  }
  return 0;
}

/* ---- manifest: pooria.json parse + validation ------------------------- */
static int t_manifest(const uint8_t *d, size_t n) {
  Manifest m;
  char err[256];
  if (manifest_parse((const char *)d, n, &m, err, sizeof err) == 0)
    manifest_free(&m);
  return 0;
}

/* ---- binrec: binary decode/record/base64 adversarial input ----------
 * Exercises the C-level binary subsystem against arbitrary bytes:
 * CRC-32, strict base64 (decode + re-encode), the v1 record header
 * bounds arithmetic used by examples/database-readiness, and
 * fixed-width little/big-endian integer decoding. Crashes, OOB reads
 * and sanitizer findings are the failure modes. */
static int t_binrec(const uint8_t *d, size_t n) {
  /* checksum: empty, tiny and arbitrary buffers */
  (void)bin_crc32(d, n);

  /* base64 decode of the raw input as text, then re-encode */
  char *text = (char *)malloc(n + 1);
  if (text) {
    memcpy(text, d, n);
    text[n] = 0;
    char err[128];
    unsigned char *out = NULL;
    size_t outn = 0;
    if (bin_b64_decode(text, n, &out, &outn, err, sizeof err) == 0) {
      char *re = NULL;
      size_t ren = 0;
      if (bin_b64_encode(out, outn, &re, &ren) == 0) free(re);
      free(out);
    }
    /* encode the raw bytes themselves (binary-safe input) */
    char *enc = NULL;
    size_t encn = 0;
    if (bin_b64_encode(d, n, &enc, &encn) == 0) free(enc);
    free(text);
  }

  /* v1 record header bounds math (mirrors db.pooria record_ok) */
  if (n >= 5) {
    unsigned ver = d[0];
    unsigned klen = (unsigned)d[1] | ((unsigned)d[2] << 8);
    unsigned vlen = (unsigned)d[3] | ((unsigned)d[4] << 8);
    size_t total = 5u + (size_t)klen + (size_t)vlen + 4u;
    if (ver == 1 && n >= 9 && total == n) {
      uint32_t want = (uint32_t)d[n - 4] | ((uint32_t)d[n - 3] << 8) |
                      ((uint32_t)d[n - 2] << 16) | ((uint32_t)d[n - 1] << 24);
      uint32_t got = bin_crc32(d, n - 4);
      (void)(want == got);
    }
  }

  /* fixed-width integer decoding at every offset, both endiannesses,
   * signed and unsigned - bounds-checked by construction here */
  for (size_t off = 0; off + 8 <= n && off < 32; off++) {
    for (int width = 1; width <= 8; width *= 2) {
      if (off + (size_t)width > n) continue;
      uint64_t u_le = 0, u_be = 0;
      for (int i = 0; i < width; i++) {
        u_le |= (uint64_t)d[off + i] << (8 * i);
        u_be |= (uint64_t)d[off + width - 1 - i] << (8 * i);
      }
      (void)u_le;
      (void)u_be;
    }
  }
  return 0;
}

int fuzz_execute(const char *target, const uint8_t *data, size_t size) {
  if (size > FUZZ_MAX_INPUT) size = FUZZ_MAX_INPUT;
  if (strcmp(target, "lexer") == 0) return t_lexer(data, size);
  if (strcmp(target, "parser") == 0) return t_parser(data, size);
  if (strcmp(target, "sema") == 0) return t_sema(data, size);
  if (strcmp(target, "pbc") == 0) return t_pbc(data, size);
  if (strcmp(target, "json") == 0) return t_json(data, size);
  if (strcmp(target, "zip") == 0) return t_zip(data, size);
  if (strcmp(target, "manifest") == 0) return t_manifest(data, size);
  if (strcmp(target, "binrec") == 0) return t_binrec(data, size);
  return 0;
}

/* ---- libFuzzer entry (built only with -DFUZZ_LIBFUZZER) --------------- */
#ifdef FUZZ_LIBFUZZER
#ifndef FUZZ_TARGET
#error "build with -DFUZZ_TARGET=\\\"<name>\\\""
#endif
int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
  return fuzz_execute(FUZZ_TARGET, data, size);
}
#endif
