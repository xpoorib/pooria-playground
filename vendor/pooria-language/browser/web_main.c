/* Browser/WASI entry point for the upstream compiler and VM. This is a thin
 * command adapter; language parsing, typechecking, bytecode generation and
 * execution all remain the official POORIA implementation. */
#include "compile.h"
#include "fmt.h"
#include "vm.h"
#include <string.h>

static char *read_text(const char *path, size_t *length) {
  FILE *file = fopen(path, "rb");
  if (!file) return NULL;
  if (fseek(file, 0, SEEK_END) != 0) { fclose(file); return NULL; }
  long size = ftell(file);
  if (size < 0 || size > 4 * 1024 * 1024) { fclose(file); return NULL; }
  rewind(file);
  char *text = por_alloc((size_t)size + 1);
  size_t read = fread(text, 1, (size_t)size, file);
  fclose(file);
  text[read] = '\0';
  *length = read;
  return text;
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: por-browser [--check|--format] FILE.pooria\n");
    return 2;
  }
  int check_only = strcmp(argv[1], "--check") == 0;
  int format_only = strcmp(argv[1], "--format") == 0;
  const char *path = (check_only || format_only) ? (argc > 2 ? argv[2] : NULL) : argv[1];
  if (!path) {
    fprintf(stderr, "pooria: missing source path\n");
    return 2;
  }
  if (format_only) {
    size_t length = 0;
    char *source = read_text(path, &length);
    if (!source) { fprintf(stderr, "pooria: cannot read '%s'\n", path); return 1; }
    DiagList errors;
    diags_init(&errors);
    char *formatted = por_fmt(source, length, path, &errors);
    free(source);
    if (!formatted) {
      diags_print(&errors, stderr);
      diags_free(&errors);
      return 1;
    }
    fputs(formatted, stdout);
    free(formatted);
    diags_free(&errors);
    return 0;
  }

  CompileSession compiler;
  cs_init(&compiler);
  char *error = NULL;
  Image *image = cs_compile_file(&compiler, path, &error);
  if (!image) {
    diags_print(&compiler.errs, stderr);
    if (compiler.errs.len == 0)
      fprintf(stderr, "pooria: %s\n", error ? error : "compile failed");
    free(error);
    cs_free(&compiler);
    return 1;
  }
  free(error);
  if (check_only) {
    printf("%s: OK (%d module(s), %d proto(s))\n", path,
           compiler.img.n_modules, compiler.img.n_protos);
    cs_free(&compiler);
    return 0;
  }

  char *vm_error = NULL;
  VM *vm = vm_create(image, &vm_error);
  if (!vm) {
    fprintf(stderr, "pooria: %s\n", vm_error ? vm_error : "VM initialization failed");
    free(vm_error);
    cs_free(&compiler);
    return 1;
  }
  int result = vm_run_program(vm, &vm_error);
  int code = result == 0 ? (vm->exit_requested ? vm->exit_code : 0) : 1;
  if (result != 0) fprintf(stderr, "%s\n", vm_error ? vm_error : "runtime error");
  free(vm_error);
  vm_destroy(vm);
  cs_free(&compiler);
  return code;
}
