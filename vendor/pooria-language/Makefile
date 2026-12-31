# POORIA build
CC      ?= gcc
PYTHON  ?= python3
# Windows (MinGW/MSYS2) links produce .exe; bash will not execute
# "./tests/unit" when the file on disk is "tests/unit.exe".
# Windows detection: the OS env var, or MSYS2/MinGW uname (…_NT-…).
# Windows threads default to a 1 MB stack; the documented nesting guards
# (spec section 9: 12000/16000/10000) are tuned against the 8 MB default
# on POSIX. Reserve 32 MB on Windows so the same thresholds produce the
# documented diagnostic instead of exhausting the C stack first (the
# UCRT toolchain's frames run larger than the Linux build's).
EXEEXT  :=
IS_WINDOWS := $(filter Windows_NT,$(OS))
ifneq (,$(IS_WINDOWS)$(findstring _NT,$(shell uname -s 2>/dev/null)))
EXEEXT  := .exe
LDFLAGS += -Wl,--stack,33554432
LDFLAGS += -lws2_32
endif
CFLAGS  ?= -std=c11 -Wall -Wextra -O2 -g
CFLAGS  += -Isrc
LDFLAGS ?= -lm

CORE_SRC = src/common.c src/source.c src/lexer.c src/type.c src/parser.c \
           src/sema.c src/codegen.c src/lower.c src/bc.c \
           src/format.c src/verify.c src/value.c src/gc.c src/vm.c \
           src/natives.c src/stdlib_gen.c src/compile.c src/disasm.c \
           src/cmd_test.c src/fmt.c src/net.c src/binio.c

CLI_SRC  = src/cli.c src/repl.c

# package manager (linked into `por` and the package test binary)
PKG_SRC  = src/fs.c src/sha256.c src/json.c src/semver.c src/manifest.c \
           src/lockfile.c src/zip.c src/http.c src/registry.c \
           src/resolver.c src/pkgman.c src/publish.c src/cmd_pkg.c

HDRS     = $(wildcard src/*.h)

all: por

# embedded standard-library sources (generated from lib/*.pooria)
src/stdlib_gen.c: lib/*.pooria tools/embed.py
	$(PYTHON) tools/embed.py lib src/stdlib_gen.c

# Playground patch: the upstream rule touched an EMPTY header, but
# compile.c/stdlib_gen.c need the PorStdlibEntry declaration. Recreate
# the real declaration when the header is missing/empty; never clobber
# the tracked, commented copy in src/stdlib_gen.h.
src/stdlib_gen.h: src/stdlib_gen.c
	@test -s $@ || printf '#ifndef POR_STDLIB_GEN_H\n#define POR_STDLIB_GEN_H\ntypedef struct { const char *name; const char *src; } PorStdlibEntry;\nextern const PorStdlibEntry por_stdlib_sources[];\n#endif\n' > $@

por: $(CORE_SRC) $(CLI_SRC) $(PKG_SRC) $(HDRS) src/stdlib_gen.c src/stdlib_gen.h
	$(CC) $(CFLAGS) -o $@ $(CORE_SRC) $(CLI_SRC) $(PKG_SRC) $(LDFLAGS)

tests/unit: $(CORE_SRC) $(PKG_SRC) tests/unit.c $(HDRS) src/stdlib_gen.c
	$(CC) $(CFLAGS) -o $@ $(CORE_SRC) $(PKG_SRC) tests/unit.c $(LDFLAGS) -lpthread

tests/pkg: $(CORE_SRC) $(PKG_SRC) tests/pkg.c $(HDRS) src/stdlib_gen.c
	$(CC) $(CFLAGS) -o $@ $(CORE_SRC) $(PKG_SRC) tests/pkg.c $(LDFLAGS)

# ---- fuzzing (POSIX only: the driver uses alarm/setrlimit/opendir) ------
fuzz/pfuzz: fuzz/targets.c fuzz/driver.c fuzz/targets.h $(HDRS) src/stdlib_gen.c
	$(CC) $(CFLAGS) -o $@ fuzz/targets.c fuzz/driver.c $(CORE_SRC) $(PKG_SRC) $(LDFLAGS)

fuzz/pfuzz-asan: fuzz/targets.c fuzz/driver.c fuzz/targets.h $(HDRS) src/stdlib_gen.c
	$(CC) $(CFLAGS) -O1 -fsanitize=address,undefined -fno-omit-frame-pointer \
	      -o $@ fuzz/targets.c fuzz/driver.c $(CORE_SRC) $(PKG_SRC) $(LDFLAGS)

fuzz-smoke: fuzz/pfuzz
	bash fuzz/smoke.sh

fuzz-smoke-asan: fuzz/pfuzz-asan
	FUZZ_BIN=./fuzz/pfuzz-asan bash fuzz/smoke.sh

ifneq (,$(IS_WINDOWS)$(findstring _NT,$(shell uname -s 2>/dev/null)))
TEST_EXTRA =
else
TEST_EXTRA = fuzz-smoke
endif

test: por tests/unit tests/pkg $(TEST_EXTRA)
	./tests/unit$(EXEEXT)
	./tests/pkg$(EXEEXT)
	bash tests/integration.sh
	bash tests/package.sh
	bash tests/examples.sh
	bash tests/spec.sh

# Reproducible micro-benchmarks (see bench/README.md; measure before
# optimizing, never quote these as cross-language claims)
.PHONY: bench
bench: por
	bash bench/run.sh

# Full suite under AddressSanitizer + UndefinedBehaviorSanitizer
# (leak detection is on: any leak fails the run).
ASAN_CFLAGS = -std=c11 -Wall -Wextra -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer -Isrc
ASAN_LDFLAGS = -lm -fsanitize=address,undefined
test-asan:
	$(MAKE) clean
	$(MAKE) CFLAGS="$(ASAN_CFLAGS)" LDFLAGS="$(ASAN_LDFLAGS)" por tests/unit tests/pkg fuzz/pfuzz-asan
	ASAN_OPTIONS=detect_leaks=1 UBSAN_OPTIONS=print_stacktrace=1 ./tests/unit$(EXEEXT)
	ASAN_OPTIONS=detect_leaks=1 UBSAN_OPTIONS=print_stacktrace=1 ./tests/pkg$(EXEEXT)
	ASAN_OPTIONS=detect_leaks=1 UBSAN_OPTIONS=print_stacktrace=1 bash tests/integration.sh
	ASAN_OPTIONS=detect_leaks=1 UBSAN_OPTIONS=print_stacktrace=1 bash tests/package.sh
	ASAN_OPTIONS=detect_leaks=1 UBSAN_OPTIONS=print_stacktrace=1 bash tests/examples.sh
	ASAN_OPTIONS=detect_leaks=1 UBSAN_OPTIONS=print_stacktrace=1 FUZZ_BIN=./fuzz/pfuzz-asan bash fuzz/smoke.sh
	$(MAKE) clean
	$(MAKE)

clean:
	rm -f por tests/unit tests/pkg src/stdlib_gen.c

.PHONY: all test test-asan fuzz-smoke fuzz-smoke-asan clean
