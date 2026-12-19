# 脱壳与 OEP 定位 —— 实战手册

## 0. 先定性: 壳只有四类

| 类型 | 代表 | 能还原什么 | 打法 |
|---|---|---|---|
| 压缩壳 | UPX, MPRESS, PECompact, ASPack, Petite, NsPack | 全部代码 | ESP 定律 / 内存断点 → dump → IAT 重建 |
| 加密壳 | ASProtect, Armadillo, Enigma, Obsidium, Themida(部分) | 代码能, IAT/资源可能加密 | 内存断点 + Scylla 重建 IAT + 补 stolen bytes |
| 虚拟机壳 | VMProtect, Themida/WinLicense, Code Virtualizer | 只有被虚拟化的函数不可还原 | dump 内存 + 重建 IAT; 虚拟化部分只能 trace / devirtualize |
| 封装/安装器 | NSIS, Inno, PyInstaller, AutoIt, Enigma Virtual Box, .NET(ConfuserEx) | 有专用解包器 | 先找专用工具, 别拿调试器硬啃 |

顺序原则: **能静态解就不动态, 能专用工具就不手脱, 能内存 dump 就不重建。**

---

## 1. 三分钟识别(静态)

工具: DIE(Detect It Easy)、pe-bear、CFF Explorer、TrID、本目录的 `triage.py`。

命中越多越像壳:

1. EP 不在 `.text`, 甚至不在任何节里(壳把 EP 塞到节外)
2. EP 所在节熵 > 7.0(压缩/加密); 正常 `.text` 一般 5.5–6.5
3. 节名: `UPX0/UPX1`、`.aspack`、`.adata`、`.MPRESS1`、`.petite`、`.vmp0/.vmp1`、`.themida`、`.enigma1`、`.nsp0`
4. 导入表 < 10 项, 且只有 `LoadLibraryA / GetProcAddress`
5. 存在 RWX 节
6. 第一个节 rawsize = 0(UPX0 常见)
7. 有 TLS 回调(壳用它做 EP 之前的反调试/解密)
8. overlay、签名失效、时间戳异常
9. 节数异常(2 个节, 或节名乱码)

```bash
python triage.py target.exe
python triage.py target.exe --json     # 机器可读
```

输出里 `verdict` 直接给路线; `oep_candidates` 是低熵可执行节里扫到的入口序言候选(脱完再跑一次最有意义)。

---

## 2. 环境

### 2.1 工具表

| 用途 | 工具 | 备注 |
|---|---|---|
| 动态调试 | x64dbg / x32dbg | 必装: ScyllaHide、xAnalyzer、TitanHide(驱动)、Snowman |
| 静态 | IDA Pro / Ghidra / Binary Ninja | 读壳 stub、确认 OEP 后核对 |
| dump + IAT | Scylla (x64/x86)、ImpREC(32 位) | 优先 Scylla |
| PE 编辑 | CFF Explorer、pe-bear、LordPE | 修 SizeOfImage / 节表 / OEP |
| 识别 | DIE、TrID、PEiD、pestudio | DIE 有大量壳签名 + 熵图 |
| 行为监控 | Process Monitor、API Monitor、Process Hacker | 看内存权限变化、文件/注册表 |
| 专用解包 | `upx -d`、innounp、7z(NSIS)、pyinstxtractor、autoit-ripper、de4dot、dnSpy | 先查有没有现成的 |

### 2.2 反反调试先做(ScyllaHide 全勾)

PEB.BeingDebugged、NtGlobalFlag、HeapFlags、NtQueryInformationProcess、NtSetInformationThread、NtQuerySystemInformation、CheckRemoteDebuggerPresent、FindWindow、GetTickCount/RDTSC、OutputDebugString、DR 寄存器检查。

- 附加不上 / 一开就崩: 先查 **TLS 回调**, 壳在 `DllMain` 之前跑反调试。
- 时间检测: ScyllaHide 的 timing 修正 + x64dbg 的 "Hide debugger"。
- 异常型反调试(int 2d、int3 SEH、单步陷阱): x64dbg 选项 → 异常 → 让异常传给程序, 别被调试器吞掉。
- Themida/VMProtect: 上 TitanHide 驱动级; 仍然不行就先跑壳的 stub 过反调试, 再挂调试器。

---

## 3. OEP 六种找法

### 方法 A — ESP 定律(UPX / ASPack / PECompact / NsPack / MPRESS)

原理: 壳入口 `pushad` 压 8 个寄存器, 壳尾 `popad` 恢复, 然后 `jmp OEP`。在 EP 处对 `[esp]` 下硬件读断点, 命中即 `popad` 开始读栈。

```
载入 -> 系统断点 -> run 到 EP
bphws esp, r          ; x64: bphws rsp, r
run                   ; 命中 = popad 开始
bphwc esp
F7 单步               ; 直到 jmp eax / jmp <addr> / ret, 目标落在 .text
F7 跟进去             ; OEP
```

x86 细节: `pushad` 后 esp 指向 edi; popad 依次弹出 edi..eax。命中点就是 popad 第一条 pop。

### 方法 B — 内存执行断点(最通用, 先试这个)

壳最后必须把解包后的节改成可执行再跳进去。所以在目标节上挂内存执行断点, 第一次执行就是 OEP。

```
; 节 VA 从 triage.py / pe-bear 拿, 例 0x401000 (x86) / 0x140001000 (x64)
bpm 0x401000, x
run
; 命中 -> 按 §4 六条确认
```

命中在壳自己的代码里 → 说明壳就住在那个节, 换另一个可执行节, 或转方法 C。

### 方法 C — VirtualProtect / VirtualAlloc 断点法

```
bp VirtualProtect
run
```

每次命中看参数(x64: RCX=lpAddress, RDX=dwSize, R8=flNewProtect; x86: `[esp+4]/[esp+8]/[esp+12]`)。

- 只关心 `flNewProtect` 含 `PAGE_EXECUTE_READ(0x20)` / `PAGE_EXECUTE_READWRITE(0x40)` 且地址落在主映像内的那次。
- 那就是壳把解包后的节改成可执行的时刻 → 对 `lpAddress` 下 `bph <lpAddress>, x` → `run` → 命中即 OEP 候选。
- `VirtualAlloc` 命中说明壳把代码分配在映像外(Themida/VMProtect 常见), OEP 在堆上, 要单独 dump 那块区域。
- 这条逻辑 `oep_watch.cpp` 已经自动化了。

### 方法 D — IAT 填充法

```
bp GetProcAddress
bp LoadLibraryA
run
```

- 命中的返回地址 = 壳的 IAT 填充循环。
- 对 IAT 区下写断点 `bphws <iat_va>, w` → 命中后往回看循环。
- 循环结束后的 `jmp` 就是 OEP。
- 顺带拿到 IAT 区间, Scylla 的 Autosearch 就靠它。

加密壳会先解密再填充, 反复命中, 看最后一次, 且看写入值是否落在已知 DLL 的导出地址上。

### 方法 E — 栈回溯 / 返回法

壳尾两种形态:

```
popad
jmp OEP          ; 直接对 popad 地址下 bp, 之后 F7 进 jmp 目标
```

```
popad
ret              ; 对 ret 下 bp, F8 单步进 OEP; 或 rtr(run to return)
```

### 方法 F — 节属性变化 + 特征扫描

1. Process Hacker → 目标进程 → 内存 → 看哪块从 `RW` 变 `R-X`
2. 记下地址 → x64dbg `bpm <addr>, x` → `run`
3. 命中后看是不是入口序言:
   - x86 MSVC CRT: `55 8B EC 6A FF 68 ?? ?? ?? ?? 64 A1 00 00 00 00`
   - x86: `55 8B EC` / `55 8B EC 83 EC`
   - x64: `48 89 5C 24 08 48 89 74 24 10 57 48 83 EC 20` / `sub rsp, 28h`
4. 或对 dump 出来的文件跑 `triage.py`, 看 `oep_candidates`

### 方法 G — TLS 回调 / 最后一次异常

- 壳在 TLS 回调里做反调试、解密。x64dbg 载入后看 "TLS callbacks" 列表, 或手动读 `PE 头 → TLS → AddressOfCallBacks` 数组下断。
- 最后一次异常法: x64dbg 选项 → 异常 → 忽略系统模块异常 → 看异常窗口最后一次 → 下断 → 单步到 OEP。

---

## 4. 怎么确认这就是 OEP(六条硬标准)

1. 落在原 `.text`(或第一个可执行节)内, 不是壳的节
2. 栈指针已恢复到 EP 时的值(ESP 定律成立)
3. 前面是标准函数序言(`push ebp; mov ebp, esp` / `sub rsp, xx`), 不是壳的 `pushad`
4. 后面能看见 `call GetModuleHandleA / GetCommandLineA / GetVersion / __security_init_cookie` 这类 CRT 启动调用
5. IDA 从该地址能反汇编出一串正常函数, 引用的字符串在 `.rdata`
6. 该节当前熵降到 5–6.x(`triage.py` 对 dump 再跑一次)

反例: 地址在 `.text` 里但后面全是 `jmp [xxx]` / 乱码 → 还在壳里。

---

## 5. Dump + IAT 修复(Scylla)

1. 停在 OEP, 不要继续跑
2. 打开 Scylla → 选择目标进程
3. `IAT Autosearch` → 等它填满
4. `Get Imports` → 看有没有红/无效项
5. `Dump` → 保存 `dump.exe`
6. `Fix Dump` → 选刚才的 dump → 生成 `dump_fixed.exe`
7. `triage.py` + DIE 复核, 再运行

Scylla 处理不了时的补丁清单:

- **IAT 加密/转发**: Scylla 的 "Show invalid" 手动填 `LoadLibraryA` + 导出名; 或 `Trace` 重解析
- **stolen bytes**(壳把 OEP 前几条指令挪走): 对照 OEP 处原始字节, 用 pe-bear 手动补 / Scylla 的 stolen bytes 区
- **PE 头**: 修 `SizeOfImage`、`AddressOfEntryPoint`、节表(删壳节、改 raw 大小/对齐)、`DllCharacteristics`(去掉 FORCE_INTEGRITY)
- **TLS 回调**: 壳加的 TLS 回调要在 PE 头里清掉或修回调表, 否则 dump 一跑就崩
- **重定位**: 原 reloc 被壳抹了 → 恢复或确保加载基址一致

---

## 6. 分壳种打法

| 壳 | 特征 | 路线 |
|---|---|---|
| UPX / UPX 改版 | `UPX0/UPX1` 节名 | `upx -d`; 改过 magic 的修 `55 50 58 21` 或手工 ESP |
| ASPack / PECompact / MPRESS / NsPack / Petite | `.aspack`/`.adata`/`.MPRESS1` | ESP 定律 + Scylla, 基本几分钟 |
| ASProtect / Armadillo | 反调试重, IAT 复杂 | TitanHide, 内存断点, Scylla + 手修 IAT(Armadillo 有双进程) |
| Themida / WinLicense | 驱动级反调试 + 虚拟化 | TitanHide + ScyllaHide; OEP 走 VirtualProtect 法; 虚拟化代码只能 dump |
| VMProtect | 入口在 VM 里 | 别追 OEP, 直接内存断点命中跳转点; 虚拟化函数不可还原 |
| Enigma / Obsidium | 内存断点 + 修 IAT | Enigma Virtual Box 用 EnigmaVBUnpacker |
| NSIS / Inno | 安装器壳 | 7z / nsisunz / innounp |
| PyInstaller / AutoIt | 自解压 | pyinstxtractor / autoit-ripper |
| .NET(ConfuserEx/Reactor) | `mscoree` 导入 | de4dot + dnSpy |

---

## 7. 实战 checklist

1. `triage.py` 定性
2. DIE 二次确认壳家族
3. ScyllaHide 全勾(或 TitanHide)
4. x64dbg 载入, 停在系统断点
5. 先试方法 B(内存执行断点)—— 多数壳在这一步解决
6. 不行换方法 A(ESP 定律)
7. 再不行方法 C(VirtualProtect 断点) / 方法 D(IAT 填充)
8. 命中后按 §4 六条确认 OEP
9. Scylla: Autosearch → Get Imports → Dump → Fix Dump
10. `triage.py` + DIE 复核 → 运行 → 崩了回 §5 修 stolen bytes / TLS / reloc

---

## 8. 本目录交付物

| 文件 | 作用 |
|---|---|
| `triage.py` | 静态定性 + 节熵 + 导入规模 + overlay + OEP 候选扫描。`python triage.py target.exe` |
| `oep_esp.txt` | x64dbg 脚本: ESP 定律法 |
| `oep_membp.txt` | x64dbg 脚本: 内存执行断点法(改一处占位地址) |
| `oep_watch.cpp` | 极简 x64 调试器: 断 VirtualProtect/VirtualAlloc/LoadLibraryA/GetProcAddress, 第一次把主映像内区域改成可执行时在区域起点挂 DR0, 首次执行进入即报 OEP, 自动 dump 整个映像 + `oep_report.txt` |
| `README.md` | 本手册 |

`oep_watch.cpp` 用法:

```bash
cl /std:c++17 /O2 /EHsc oep_watch.cpp
oep_watch.exe target.exe
# 输出: [OEP] 0x1400012a0 (RVA 0x12a0) + dump_<pid>.bin + oep_report.txt
```

限制: 只处理 x64 目标(32 位用 x32dbg + 上面的脚本); 依赖"同一会话内 kernel32 基址相同"来定位导出地址; 壳若把 OEP 放到映像外(VirtualAlloc 区域), 工具只记录 `[VA]` 行, 需要手工对那块地址下断; DR0 是每线程的, 壳若从另一条线程跳 OEP 则触发不到, 这种情况用 x64dbg 的 `bpm` 兜底。
