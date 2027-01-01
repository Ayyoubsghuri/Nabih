/* The few things of the C library that chal.c uses, for WebAssembly without one. */
#ifndef LIBC_H
#define LIBC_H
typedef __SIZE_TYPE__ size_t;
typedef struct FILE FILE;
typedef long long clock_t;
#define NULL ((void *)0)
#define CLOCKS_PER_SEC 1000
#define stdin ((FILE *)0)
#define stdout ((FILE *)0)
#define _IONBF 0
#define printf(...) ((void)0)
#define fflush(f) ((void)0)
#define setvbuf(...) ((void)0)
#define fopen(a, b) ((FILE *)0)
#define fread(a, b, c, d) ((size_t)0)
#define fclose(f) ((void)0)
#define fgets(a, b, c) ((char *)0)
#define isdigit(c) ((c) >= '0' && (c) <= '9')
#define isupper(c) ((c) >= 'A' && (c) <= 'Z')
#define tolower(c) (isupper(c) ? (c) + 32 : (c))
#define abs(x) __builtin_abs(x)
__attribute__((import_module("env"), import_name("now"))) double js_now(void);
__attribute__((import_module("env"), import_name("log"))) double log(double x);
static inline clock_t clock(void) { return (clock_t)js_now(); }
void *memset(void *d, int c, size_t n);
void *memcpy(void *d, const void *s, size_t n);
void *calloc(size_t n, size_t k);
void free(void *p);
size_t strlen(const char *s);
int strcmp(const char *a, const char *b);
int strncmp(const char *a, const char *b, size_t n);
char *strstr(const char *a, const char *b);
char *strtok(char *s, const char *d);
long long atoll(const char *s);
int atoi(const char *s);
#endif
