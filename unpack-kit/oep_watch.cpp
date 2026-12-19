// language: C++, file: oep_watch.cpp, target: Windows 10/11 x64, MSVC
// build: cl /std:c++17 /O2 /EHsc oep_watch.cpp
// usage: oep_watch.exe <packed.exe> [args...]
//
// 极简调试器: 断 VirtualProtect / VirtualAlloc / LoadLibraryA / GetProcAddress,
// 第一次把主映像内的区域改成可执行时, 在区域起点挂硬件执行断点(DR0),
// 第一次执行进入该区域 -> 报 OEP, 并 dump 整个模块映像 + 生成报告。
// 只处理 x64 目标; 32 位走 x32dbg + oep_x64dbg.txt。

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

struct Hook {
    uintptr_t   addr;
    uint8_t     orig;
    const char* name;
    bool        armed;
};

struct SecInfo {
    uint32_t va;
    uint32_t vsize;
    char     name[9];
};

static std::vector<Hook>    g_hooks;
static std::vector<SecInfo> g_sections;
static HANDLE    g_proc        = nullptr;
static DWORD     g_pid         = 0;
static uintptr_t g_base        = 0;
static SIZE_T    g_image_size  = 0;
static uint32_t  g_ep_rva      = 0;
static int       g_rearm       = -1;
static bool      g_oep_armed   = false;
static bool      g_done        = false;
static FILE*     g_report      = nullptr;
static std::string g_dump_path;

static void out(const char* fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    va_list ap2;
    va_copy(ap2, ap);
    vfprintf(stdout, fmt, ap);
    fputc('\n', stdout);
    fflush(stdout);
    if (g_report) {
        vfprintf(g_report, fmt, ap2);
        fputc('\n', g_report);
        fflush(g_report);
    }
    va_end(ap2);
    va_end(ap);
}

static bool read_mem(uintptr_t addr, void* dst, SIZE_T size) {
    SIZE_T got = 0;
    return ReadProcessMemory(g_proc, reinterpret_cast<LPCVOID>(addr), dst, size, &got) && got == size;
}

static bool parse_pe() {
    uint8_t hdr[0x1000] = {};
    SIZE_T got = 0;
    if (!ReadProcessMemory(g_proc, reinterpret_cast<LPCVOID>(g_base), hdr, sizeof(hdr), &got) || got < 0x100)
        return false;

    const uint32_t lfanew = *reinterpret_cast<uint32_t*>(hdr + 0x3C);
    if (lfanew + 0x100 >= sizeof(hdr))
        return false;

    uint8_t* nt = hdr + lfanew;
    const uint16_t nsec    = *reinterpret_cast<uint16_t*>(nt + 6);
    const uint16_t optsize = *reinterpret_cast<uint16_t*>(nt + 20);
    uint8_t* opt = nt + 24;

    g_ep_rva     = *reinterpret_cast<uint32_t*>(opt + 16);
    g_image_size = *reinterpret_cast<uint32_t*>(opt + 56);

    uint8_t* sec = opt + optsize;
    for (uint16_t i = 0; i < nsec; ++i) {
        uint8_t* s = sec + i * 40;
        if (s + 40 > hdr + sizeof(hdr))
            break;
        SecInfo si = {};
        si.vsize = *reinterpret_cast<uint32_t*>(s + 8);
        si.va    = *reinterpret_cast<uint32_t*>(s + 12);
        std::memcpy(si.name, s, 8);
        si.name[8] = 0;
        g_sections.push_back(si);
    }
    return g_image_size != 0;
}

static bool overlaps_ep_section(uint32_t rva, SIZE_T size) {
    for (const auto& s : g_sections) {
        const uint32_t end = s.va + (s.vsize ? s.vsize : 1);
        if (rva >= s.va && rva < end && g_ep_rva >= s.va && g_ep_rva < end)
            return true;
        if (rva < end && rva + size > s.va && g_ep_rva >= s.va && g_ep_rva < end)
            return true;
    }
    return false;
}

static bool add_hook(const char* name, uintptr_t addr) {
    if (addr == 0)
        return false;
    uint8_t orig = 0;
    if (!read_mem(addr, &orig, 1))
        return false;
    uint8_t cc = 0xCC;
    if (!WriteProcessMemory(g_proc, reinterpret_cast<LPVOID>(addr), &cc, 1, nullptr))
        return false;
    FlushInstructionCache(g_proc, reinterpret_cast<LPCVOID>(addr), 1);
    g_hooks.push_back({addr, orig, name, true});
    return true;
}

static void restore_all_hooks() {
    for (auto& h : g_hooks) {
        if (h.armed) {
            WriteProcessMemory(g_proc, reinterpret_cast<LPVOID>(h.addr), &h.orig, 1, nullptr);
            h.armed = false;
        }
    }
    FlushInstructionCache(g_proc, nullptr, 0);
}

static void dump_image() {
    FILE* f = fopen(g_dump_path.c_str(), "wb");
    if (!f) {
        out("[!] cannot open dump file: %s", g_dump_path.c_str());
        return;
    }
    std::vector<uint8_t> buf(0x100000);
    SIZE_T done = 0;
    while (done < g_image_size) {
        const SIZE_T chunk = (g_image_size - done < buf.size()) ? (g_image_size - done) : buf.size();
        SIZE_T got = 0;
        if (!ReadProcessMemory(g_proc, reinterpret_cast<LPCVOID>(g_base + done), buf.data(), chunk, &got) || got == 0)
            break;
        fwrite(buf.data(), 1, got, f);
        done += got;
    }
    fclose(f);
    out("[dump] %zu / %zu bytes -> %s", done, g_image_size, g_dump_path.c_str());
}

static bool handle_breakpoint(HANDLE thread) {
    CONTEXT ctx = {};
    ctx.ContextFlags = CONTEXT_ALL;
    if (!GetThreadContext(thread, &ctx))
        return false;

    const uintptr_t bp_addr = static_cast<uintptr_t>(ctx.Rip) - 1;
    int idx = -1;
    for (size_t i = 0; i < g_hooks.size(); ++i) {
        if (g_hooks[i].addr == bp_addr) {
            idx = static_cast<int>(i);
            break;
        }
    }
    if (idx < 0)
        return false;

    Hook& h = g_hooks[idx];

    if (std::strcmp(h.name, "VirtualProtect") == 0) {
        const uintptr_t addr = static_cast<uintptr_t>(ctx.Rcx);
        const SIZE_T    size = static_cast<SIZE_T>(ctx.Rdx);
        const DWORD     prot = static_cast<DWORD>(ctx.R8);
        uintptr_t       ret  = 0;
        read_mem(static_cast<uintptr_t>(ctx.Rsp), &ret, sizeof(ret));
        out("[VP] addr=%p size=%zx prot=0x%x ret=%p",
            reinterpret_cast<void*>(addr), size, prot, reinterpret_cast<void*>(ret));

        const bool exec = (prot & 0xF0) != 0;  // PAGE_EXECUTE*
        if (exec && !g_oep_armed && addr >= g_base && addr < g_base + g_image_size) {
            if (!overlaps_ep_section(static_cast<uint32_t>(addr - g_base), size)) {
                ctx.Dr0 = addr;
                ctx.Dr7 = (ctx.Dr7 & ~0xFULL) | 0x1ULL;  // local enable, exec, len 1
                ctx.Dr6 = 0;
                g_oep_armed = true;
                out("[*] DR0 armed on %p (first execution there = OEP candidate)",
                    reinterpret_cast<void*>(addr));
            } else {
                out("[*] exec-protect on EP section, skipped (packer stub)");
            }
        }
    } else if (std::strcmp(h.name, "VirtualAlloc") == 0) {
        out("[VA] addr=%p size=%zx type=0x%x prot=0x%x",
            reinterpret_cast<void*>(static_cast<uintptr_t>(ctx.Rcx)),
            static_cast<SIZE_T>(ctx.Rdx),
            static_cast<DWORD>(ctx.R8),
            static_cast<DWORD>(ctx.R9));
    } else if (std::strcmp(h.name, "LoadLibraryA") == 0) {
        char name[128] = {};
        read_mem(static_cast<uintptr_t>(ctx.Rcx), name, sizeof(name) - 1);
        out("[LL] %s", name);
    } else if (std::strcmp(h.name, "GetProcAddress") == 0) {
        char name[128] = {};
        read_mem(static_cast<uintptr_t>(ctx.Rdx), name, sizeof(name) - 1);
        out("[GP] %p %s", reinterpret_cast<void*>(static_cast<uintptr_t>(ctx.Rcx)), name);
    }

    // 还原断点字节, 回退 RIP, 单步执行原指令, 之后重新装回 0xCC
    WriteProcessMemory(g_proc, reinterpret_cast<LPVOID>(bp_addr), &h.orig, 1, nullptr);
    FlushInstructionCache(g_proc, reinterpret_cast<LPCVOID>(bp_addr), 1);
    h.armed = false;
    ctx.Rip    = bp_addr;
    ctx.EFlags |= 0x100ULL;  // TF
    SetThreadContext(thread, &ctx);
    g_rearm = idx;
    return true;
}

static bool handle_single_step(HANDLE thread) {
    CONTEXT ctx = {};
    ctx.ContextFlags = CONTEXT_ALL;
    if (!GetThreadContext(thread, &ctx))
        return false;

    if (g_rearm >= 0) {
        Hook& h = g_hooks[g_rearm];
        uint8_t cc = 0xCC;
        WriteProcessMemory(g_proc, reinterpret_cast<LPVOID>(h.addr), &cc, 1, nullptr);
        FlushInstructionCache(g_proc, reinterpret_cast<LPCVOID>(h.addr), 1);
        h.armed = true;
        g_rearm = -1;
        ctx.EFlags &= ~0x100ULL;
        SetThreadContext(thread, &ctx);
        return true;
    }

    if (g_oep_armed && (ctx.Dr6 & 0x1)) {
        out("[OEP] 0x%llx  (RVA 0x%llx)",
            static_cast<unsigned long long>(ctx.Rip),
            static_cast<unsigned long long>(ctx.Rip - g_base));
        ctx.Dr0 = 0;
        ctx.Dr6 = 0;
        ctx.Dr7 = 0;
        SetThreadContext(thread, &ctx);
        g_done = true;
        return true;
    }
    return false;
}

static void on_create_process(DEBUG_EVENT& de) {
    g_proc = de.u.CreateProcessInfo.hProcess;
    g_pid  = de.dwProcessId;
    g_base = reinterpret_cast<uintptr_t>(de.u.CreateProcessInfo.lpBaseOfImage);
    parse_pe();
    out("[*] pid=%lu base=%p image=0x%zx ep=%p",
        g_pid, reinterpret_cast<void*>(g_base), g_image_size,
        reinterpret_cast<void*>(g_base + g_ep_rva));

    HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
    add_hook("VirtualProtect", reinterpret_cast<uintptr_t>(GetProcAddress(k32, "VirtualProtect")));
    add_hook("VirtualAlloc",   reinterpret_cast<uintptr_t>(GetProcAddress(k32, "VirtualAlloc")));
    add_hook("LoadLibraryA",   reinterpret_cast<uintptr_t>(GetProcAddress(k32, "LoadLibraryA")));
    add_hook("GetProcAddress", reinterpret_cast<uintptr_t>(GetProcAddress(k32, "GetProcAddress")));
    out("[*] hooks installed: %zu", g_hooks.size());
}

int wmain(int argc, wchar_t** argv) {
    if (argc < 2) {
        fwprintf(stderr, L"usage: oep_watch.exe <packed.exe> [args...]\n");
        return 1;
    }

    std::wstring cmd = L"\"";
    cmd += argv[1];
    cmd += L"\"";
    for (int i = 2; i < argc; ++i) {
        cmd += L" \"";
        cmd += argv[i];
        cmd += L"\"";
    }

    g_dump_path = "dump_" + std::to_string(GetCurrentProcessId()) + ".bin";
    g_report    = _wfopen(L"oep_report.txt", L"w");

    STARTUPINFOW si = {};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi = {};
    if (!CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, FALSE,
                        DEBUG_ONLY_THIS_PROCESS | CREATE_NEW_CONSOLE, nullptr, nullptr, &si, &pi)) {
        out("[!] CreateProcess failed: %lu", GetLastError());
        return 1;
    }
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);

    DEBUG_EVENT de = {};
    for (;;) {
        if (!WaitForDebugEvent(&de, INFINITE))
            break;

        DWORD status = DBG_CONTINUE;

        if (de.dwDebugEventCode == CREATE_PROCESS_DEBUG_EVENT) {
            on_create_process(de);
        } else if (de.dwDebugEventCode == EXCEPTION_DEBUG_EVENT) {
            const DWORD code = de.u.Exception.ExceptionRecord.ExceptionCode;
            if (code == EXCEPTION_BREAKPOINT) {
                HANDLE th = OpenThread(THREAD_GET_CONTEXT | THREAD_SET_CONTEXT | THREAD_SUSPEND_RESUME,
                                       FALSE, de.dwThreadId);
                if (th) {
                    handle_breakpoint(th);
                    CloseHandle(th);
                }
            } else if (code == EXCEPTION_SINGLE_STEP) {
                HANDLE th = OpenThread(THREAD_GET_CONTEXT | THREAD_SET_CONTEXT | THREAD_SUSPEND_RESUME,
                                       FALSE, de.dwThreadId);
                bool ours = false;
                if (th) {
                    ours = handle_single_step(th);
                    CloseHandle(th);
                }
                if (!ours)
                    status = DBG_EXCEPTION_NOT_HANDLED;
            } else {
                status = DBG_EXCEPTION_NOT_HANDLED;  // 让目标自己的 SEH 处理
            }
        } else if (de.dwDebugEventCode == EXIT_PROCESS_DEBUG_EVENT) {
            out("[exit] code=%lu", de.u.ExitProcess.dwExitCode);
            g_done = true;
        }

        ContinueDebugEvent(de.dwProcessId, de.dwThreadId, status);
        if (g_done)
            break;
    }

    if (g_proc) {
        dump_image();
        restore_all_hooks();
        DebugActiveProcessStop(g_pid);
        CloseHandle(g_proc);
    }
    if (g_report)
        fclose(g_report);
    return 0;
}
