#!/usr/bin/env python3
# language: Python, file: triage.py, runtime: 3.9+, dep: pefile
"""加壳判定 + OEP 候选扫描。

用法:
    python triage.py <target.exe> [--top 15] [--json]

做什么:
    1. 打印节表、熵、EP 落点、导入表规模、overlay、TLS 回调 —— 判断是什么壳、有没有壳。
    2. 在"看起来已经解包"的可执行节里扫典型入口序言, 给出 OEP 候选地址(RVA/VA)。
    3. 输出一段可读结论, 直接告诉你该走哪条 OEP 路线。
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

try:
    import pefile
except ImportError:  # pragma: no cover
    sys.exit("缺少 pefile: pip install pefile")


# 节名 -> 壳家族。只做提示, 不做判定。
PACKER_SECTIONS = {
    "UPX0": "UPX", "UPX1": "UPX", ".UPX0": "UPX", ".UPX1": "UPX", "UPX2": "UPX",
    ".aspack": "ASPack", ".adata": "ASPack", "ASPack": "ASPack",
    ".MPRESS1": "MPRESS", ".MPRESS2": "MPRESS",
    ".petite": "Petite", ".pec": "PECompact", "PECompact2": "PECompact",
    ".nsp0": "NsPack", ".nsp1": "NsPack", ".nsp2": "NsPack",
    ".themida": "Themida/WinLicense", ".winlice": "Themida/WinLicense",
    ".vmp0": "VMProtect", ".vmp1": "VMProtect", ".vmp2": "VMProtect",
    ".enigma1": "Enigma", ".enigma2": "Enigma",
    ".rlpack": "RLPack", ".perplex": "Perplex",
    ".shrink": "Shrinker", ".imp": "IMP", ".imp1": "IMP",
    ".yP": "yoda", ".y0da": "yoda",
    ".ccg": "CCG", ".zdata": "加壳(节名被抹)", ".packed": "加壳(节名被抹)",
    ".mackt": "IMP",
}

# 入口序言特征。weight 越高越像真正的编译入口。
OEP_PATTERNS = [
    # --- x86 MSVC CRT: push -1 / push seh / mov eax, fs:[0]
    ("msvc_crt_x86", b"\x6a\xff\x68\x00\x00\x00\x00\x64\xa1\x00\x00\x00\x00", 6),
    ("msvc_crt_x86_short", b"\x55\x8b\xec\x6a\xff", 5),
    ("push_ebp_x86", b"\x55\x8b\xec", 3),
    ("push_ebp_sub_x86", b"\x55\x8b\xec\x83\xec", 4),
    ("delphi_x86", b"\x55\x8b\xec\x83\xc4", 4),
    ("vb6_x86", b"\x55\x8b\xec\x6a\xff\x68", 4),
    # --- x64 MSVC CRT: push -1 / push seh / mov rax, gs:[0]
    ("msvc_crt_x64", b"\x48\x83\xec\x28\x48\x8b\x05", 4),
    ("msvc_crt_x64_seh", b"\x48\x89\x5c\x24\x08\x48\x89\x74\x24\x10", 4),
    ("msvc_crt_x64_alt", b"\x40\x53\x48\x83\xec\x20", 3),
    ("sub_rsp_x64", b"\x48\x83\xec", 2),
    ("mov_rsp_x64", b"\x48\x89\x5c\x24", 3),
    ("push_rbx_x64", b"\x40\x55\x53\x56\x57", 3),
]


def shannon_entropy(data: bytes) -> float:
    if not data:
        return 0.0
    counts = [0] * 256
    for b in data:
        counts[b] += 1
    n = len(data)
    e = 0.0
    for c in counts:
        if c:
            p = c / n
            e -= p * math.log2(p)
    return e


def safe_data(pe: pefile.PE, rva: int, size: int) -> bytes:
    try:
        return pe.get_data(rva, size) or b""
    except Exception:
        return b""


def section_for_rva(pe: pefile.PE, rva: int):
    for s in pe.sections:
        start = s.VirtualAddress
        end = start + max(s.Misc_VirtualSize, s.SizeOfRawData)
        if start <= rva < end:
            return s
    return None


def scan_oep_candidates(pe: pefile.PE, top: int):
    """只在低熵可执行节里扫入口序言 —— 高熵节里扫出来的是噪声。"""
    image_base = pe.OPTIONAL_HEADER.ImageBase
    hits = []
    for s in pe.sections:
        flags = s.Characteristics
        executable = bool(flags & 0x20000000)  # IMAGE_SCN_MEM_EXECUTE
        if not executable:
            continue
        size = min(s.Misc_VirtualSize or s.SizeOfRawData, s.SizeOfRawData or s.Misc_VirtualSize)
        if size <= 0:
            continue
        data = safe_data(pe, s.VirtualAddress, size)
        if not data:
            continue
        ent = shannon_entropy(data)
        if ent > 7.2:  # 还是压缩/加密状态, 扫了也白扫
            continue
        name = s.Name.rstrip(b"\x00").decode("latin-1", "replace")
        for pname, pat, weight in OEP_PATTERNS:
            idx = -1
            while True:
                idx = data.find(pat, idx + 1)
                if idx < 0:
                    break
                rva = s.VirtualAddress + idx
                hits.append({
                    "rva": rva,
                    "va": image_base + rva,
                    "section": name,
                    "section_entropy": round(ent, 2),
                    "pattern": pname,
                    "weight": weight,
                    "bytes": data[idx:idx + 16].hex(),
                })
    # 同地址只留最高权
    best = {}
    for h in hits:
        cur = best.get(h["rva"])
        if cur is None or h["weight"] > cur["weight"]:
            best[h["rva"]] = h
    out = sorted(best.values(), key=lambda x: (-x["weight"], x["rva"]))
    return out[:top]


def analyse(path: Path) -> dict:
    pe = pefile.PE(str(path), fast_load=False)
    try:
        pe.parse_data_directories()
    except Exception:
        pass

    image_base = pe.OPTIONAL_HEADER.ImageBase
    ep_rva = pe.OPTIONAL_HEADER.AddressOfEntryPoint
    ep_va = image_base + ep_rva
    ep_sec = section_for_rva(pe, ep_rva)

    sections = []
    for s in pe.sections:
        name = s.Name.rstrip(b"\x00").decode("latin-1", "replace")
        raw = s.SizeOfRawData
        data = safe_data(pe, s.VirtualAddress, min(raw, 0x2000000))
        ent = round(shannon_entropy(data), 3) if data else 0.0
        sections.append({
            "name": name,
            "rva": hex(s.VirtualAddress),
            "vsize": hex(s.Misc_VirtualSize),
            "rawsize": hex(raw),
            "entropy": ent,
            "flags": hex(s.Characteristics),
            "exec": bool(s.Characteristics & 0x20000000),
            "write": bool(s.Characteristics & 0x80000000),
            "packer_hint": PACKER_SECTIONS.get(name, ""),
        })

    # 导入规模
    imports = []
    try:
        if hasattr(pe, "DIRECTORY_ENTRY_IMPORT"):
            for entry in pe.DIRECTORY_ENTRY_IMPORT:
                dll = entry.dll.decode("latin-1", "replace") if entry.dll else "?"
                n = len([i for i in entry.imports if i.name or i.ordinal])
                imports.append({"dll": dll, "count": n})
    except Exception:
        pass
    total_imports = sum(i["count"] for i in imports)

    # overlay
    overlay = 0
    try:
        overlay = pe.get_overlay_data_start_offset() or 0
    except Exception:
        overlay = 0
    overlay_size = 0
    if overlay:
        raw = path.stat().st_size
        overlay_size = max(0, raw - pe.get_offset_from_rva(
            pe.sections[-1].VirtualAddress + max(0, pe.sections[-1].SizeOfRawData - 1)
        )) if pe.sections else 0
    else:
        overlay_size = 0

    # TLS
    tls_callbacks = 0
    try:
        if hasattr(pe, "DIRECTORY_ENTRY_TLS"):
            tls_callbacks = pe.DIRECTORY_ENTRY_TLS.struct.AddressOfCallBacks and 1 or 0
    except Exception:
        pass

    verdict = build_verdict(ep_sec, sections, total_imports, overlay_size, ep_rva)

    return {
        "file": str(path),
        "machine": hex(pe.FILE_HEADER.Machine),
        "image_base": hex(image_base),
        "size_of_image": hex(pe.OPTIONAL_HEADER.SizeOfImage),
        "entry_rva": hex(ep_rva),
        "entry_va": hex(ep_va),
        "entry_section": ep_sec.Name.rstrip(b"\x00").decode("latin-1", "replace") if ep_sec else None,
        "sections": sections,
        "imports": imports,
        "total_imports": total_imports,
        "overlay_size": overlay_size,
        "tls": bool(tls_callbacks),
        "verdict": verdict,
        "oep_candidates": scan_oep_candidates(pe, 15),
    }


def build_verdict(ep_sec, sections, total_imports, overlay_size, ep_rva) -> list:
    v = []
    if ep_sec is None:
        v.append("EP 不在任何节内 —— 典型壳布局(壳把 EP 塞到节外), 走动态 OEP。")
    else:
        name = ep_sec.Name.rstrip(b"\x00").decode("latin-1", "replace")
        hint = PACKER_SECTIONS.get(name, "")
        if hint:
            v.append(f"EP 所在节名 '{name}' -> 壳家族线索: {hint}")
        ent = None
        for s in sections:
            if s["name"] == name:
                ent = s["entropy"]
                break
        if ent is not None and ent > 7.0:
            v.append(f"EP 节熵 {ent:.2f} (>7.0) —— 压缩/加密体, 需要动态脱。")
        if sections and name == sections[-1]["name"]:
            v.append("EP 在最后一个节 —— 壳 stub 放在尾部, 常见于 UPX/ASPack/MPRESS。")
    if total_imports <= 8:
        v.append(f"导入表只有 {total_imports} 项 —— 典型壳(靠 LoadLibrary/GetProcAddress 现场解析)。")
    elif total_imports < 30:
        v.append(f"导入表 {total_imports} 项, 偏小 —— 可能部分 IAT 被壳隐藏。")
    if overlay_size > 0:
        v.append(f"存在 overlay {overlay_size} 字节 —— 可能是安装器/自解压/资源壳, 先看是不是 NSIS/Inno/PyInstaller。")
    if any(s["write"] and s["exec"] for s in sections):
        v.append("存在 RWX 节 —— 运行时会被写入并执行, 内存断点法命中率高。")
    if not v:
        v.append("没看出明显壳特征 —— 可能是未加壳, 或加的是轻量壳/自定义壳; 直接看 EP 反汇编确认。")
    return v


def render(res: dict) -> str:
    lines = []
    a = lines.append
    a(f"== {res['file']}")
    a(f"machine={res['machine']}  imagebase={res['image_base']}  sizeofimage={res['size_of_image']}")
    a(f"EP RVA={res['entry_rva']}  VA={res['entry_va']}  section={res['entry_section']}")
    a("")
    a("sections:")
    a(f"  {'name':<10} {'rva':<10} {'vsize':<10} {'rawsize':<10} {'entropy':<8} {'exec':<5} {'write':<5} hint")
    for s in res["sections"]:
        a(f"  {s['name']:<10} {s['rva']:<10} {s['vsize']:<10} {s['rawsize']:<10} "
          f"{s['entropy']:<8} {str(s['exec']):<5} {str(s['write']):<5} {s['packer_hint']}")
    a("")
    a(f"imports: {res['total_imports']} 项 / {len(res['imports'])} 个 DLL")
    for i in res["imports"][:12]:
        a(f"  {i['dll']}: {i['count']}")
    if len(res["imports"]) > 12:
        a(f"  ... 其余 {len(res['imports']) - 12} 个 DLL")
    a(f"overlay: {res['overlay_size']} 字节   tls: {res['tls']}")
    a("")
    a("verdict:")
    for v in res["verdict"]:
        a(f"  - {v}")
    a("")
    a("OEP 候选 (低熵可执行节内的入口序言, 权重降序):")
    if not res["oep_candidates"]:
        a("  (无 —— 节仍高熵或节不可执行; 壳还没在静态视图里解开, 走动态)")
    for c in res["oep_candidates"]:
        a(f"  {c['va']:#012x}  rva={c['rva']:#08x}  [{c['section']}] ent={c['section_entropy']}  "
          f"w={c['weight']}  {c['pattern']}  {c['bytes']}")
    return "\n".join(lines)


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    ap = argparse.ArgumentParser()
    ap.add_argument("target")
    ap.add_argument("--top", type=int, default=15)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    p = Path(args.target)
    if not p.is_file():
        print(f"no such file: {p}", file=sys.stderr)
        return 2
    res = analyse(p)
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(render(res))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
