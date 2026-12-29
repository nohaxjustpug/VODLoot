// Compile for baseline x86-64. No hardware identifiers leave this process.
#include <cpuid.h>
#include <stdio.h>

#if defined(__AVX__) || defined(__F16C__) || defined(__FMA__)
#error "Build the capability check for baseline x86-64"
#endif

int main(void) {
    unsigned a, b, c, d;
    // Check all extra instruction sets enabled by Clang's -mavx2 -mf16c -mfma.
    const unsigned required = bit_SSE3 | bit_SSSE3 | bit_SSE41 | bit_SSE42 |
        bit_POPCNT | bit_FMA | bit_XSAVE | bit_OSXSAVE | bit_AVX | bit_F16C;
    if (!__get_cpuid(1, &a, &b, &c, &d) || (c & required) != required)
        return 1;
    if (!__get_cpuid_count(7, 0, &a, &b, &c, &d) || !(b & bit_AVX2))
        return 1;
    // XGETBV is only legal after OSXSAVE. Check XMM and YMM context support.
    __asm__ volatile("xgetbv" : "=a"(a), "=d"(d) : "c"(0));
    if ((a & 6u) != 6u) return 1;
    return puts("avx2") < 0;
}
