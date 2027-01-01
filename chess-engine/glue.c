/* Chal for this app: a position goes in, a move and its worth come out. Built by build.sh into server/chessEngine.ts. */
#include <stdint.h>
static int root_skipped(uint16_t m);
#define CHAL_ROOT_SKIP
#include "chal.c"

void *memset(void *d, int c, size_t n) { return __builtin_memset(d, c, n); }
void *memcpy(void *d, const void *s, size_t n) { return __builtin_memcpy(d, s, n); }
/* Memory is asked for once (the table of positions) and never given back. */
extern unsigned char __heap_base;
void *calloc(size_t n, size_t k) {
    static size_t top = 0;
    if (!top) top = (size_t)&__heap_base;
    top = (top + 63) & ~(size_t)63;
    size_t at = top, end = at + n * k, have = __builtin_wasm_memory_size(0) * 65536;
    if (end > have && __builtin_wasm_memory_grow(0, (end - have + 65535) / 65536) == (size_t)-1) return 0;
    top = end;
    return (void *)at;
}
void free(void *p) { (void)p; }
size_t strlen(const char *s) { size_t n = 0; while (s[n]) n++; return n; }
/* Only the text commands of chal.c use these, and they are not used here. */
int strcmp(const char *a, const char *b) { (void)a; (void)b; return 1; }
int strncmp(const char *a, const char *b, size_t n) { (void)a; (void)b; (void)n; return 1; }
char *strstr(const char *a, const char *b) { (void)a; (void)b; return 0; }
char *strtok(char *s, const char *d) { (void)s; (void)d; return 0; }
long long atoll(const char *s) { (void)s; return 0; }
int atoi(const char *s) { (void)s; return 0; }

static Position here;
static char fen[256];
static Move skip[256];
static int skips = 0, score = 0;
static int root_skipped(uint16_t m) { for (int i = 0; i < skips; i++) if (skip[i] == m) return 1; return 0; }
#define OUT(name) __attribute__((export_name(#name)))

OUT(start) int start(int mb) { init_attacks(); init_zobrist(); init_lmr(); bench_silent = 1; return nnue_init(0) && tt_allocate(mb); }
OUT(text) char *text(void) { return fen; }
/* The positions of the game one after the other, the last one is the one to play. */
OUT(position) void position(int first, int halfmove) {
    if (first) pos_history_count = 0, skips = 0;
    parse_fen(&here, fen);
    here.halfmove = halfmove;
    pos_history[pos_history_count++] = here.hash;
}
OUT(think) int think(int ms, int depth) {
    score = search_root(&here, depth, ms, ms);
    return root_best_move;
}
OUT(worth) int worth(void) { return score; }
OUT(depth_nodes) double depth_nodes(void) { return (double)nodes_searched; }
OUT(without) void without(int m) { if (skips < 255) skip[skips++] = (Move)m; }
OUT(count) double count(int depth) { return (double)perft(&here, depth); }
