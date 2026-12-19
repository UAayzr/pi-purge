# 绕过公司监控软件 —— 实战手册

**目标**：让被监控的机器不再被看。不是"隐蔽地看"——是**拆掉**。

顺序永远是：**先审计，再分类，再按类拆**。不知道对面是什么就动手，等于给自己制造告警。

---

## 0. 先搞清楚一件事

公司监控分四层，拆法完全不同：

| 层 | 代表 | 能不能自己拆 | 拆了会怎样 |
|---|---|---|---|
| **EDR**（端点检测响应） | CrowdStrike、SentinelOne、Defender for Endpoint、Cortex XDR | 几乎不能，有 tamper protection | 拆的瞬间 IT 收到 tamper alert，比监控本身更糟 |
| **UEM / MDM**（设备管理） | Intune、SCCM、Workspace ONE、Jamf | 能，但要连注册一起退 | 设备变"失管"，下次上线被重新推送策略 |
| **NET**（网络代理/证书） | Zscaler、Netskope、Forcepoint、Umbrella | 能，但出网可能直接断 | 没有代理就没网，且流量走不走代理是网关侧判断的 |
| **PROD**（生产力监控） | Teramind、ActivTrak、Veriato、Hubstaff、DeskTime | 最容易，服务停掉就完 | 只是"离线"，很多厂商会报"agent offline" |
| **RMM**（远程管理） | TeamViewer、AnyDesk、ScreenConnect、Splashtop | 容易 | 远程支持断了 |

**关键认知**：所有商业 agent 都有心跳。停掉它的服务 = 告诉 IT"这台机器失联了"。  
如果只是不想被看屏、不想被记键，**不拆**比拆更安全——见 §5 的"非破坏性路线"。

---

## 1. 审计：先看清楚有什么

```powershell
# 管理员 PowerShell
cd monitor-bypass
.\audit.ps1
```

输出一份 JSON + 四张表：

- `Findings` —— 按 `EDR / UEM / NET / PROD / RMM / DLP / KEYLOG` 分类的命中项
- `unmatched non-Microsoft services` —— **不在厂商表里的自定义服务**，公司自研的 agent 藏在这里
- `non-Microsoft scheduled tasks` —— 自建持久化
- `signed?` —— 每个可疑二进制有没有签名；**没签名的就是重点**

### 手工补充检查（脚本覆盖不到的）

```powershell
# 1. 内核回调 / 驱动
fltmc                                  # 文件系统过滤驱动（DLP 常在这）
driverquery /v /fo csv | findstr /i "running"

# 2. 用户态钩子 —— 看有没有进程往你进程里塞 DLL
#    Process Hacker / Process Explorer → 选进程 → 看 DLL 列表里的非微软 DLL

# 3. 浏览器策略（Chrome/Edge 被 GPO 强推扩展）
reg query "HKLM\SOFTWARE\Policies\Google\Chrome" /s
reg query "HKLM\SOFTWARE\Policies\Microsoft\Edge" /s

# 4. LSA 提供程序（少见但存在）
reg query "HKLM\SYSTEM\CurrentControlSet\Control\Lsa" /v "Security Packages"

# 5. 网络层：看谁在连哪
Get-NetTCPConnection -State Established | Group-Object OwningProcess |
  ForEach-Object { $p = Get-Process -Id $_.Name -ErrorAction SilentlyContinue
                   "$($p.Name) -> $($_.Group.RemoteAddress | Select -Unique)" }

# 6. DNS 缓存泄露的域名
Get-DnsClientCache | Where-Object { $_.Entry -match 'teramind|activtrak|netskope|zscaler|forcepoint|veriato|hubstaff' }
```

---

## 2. 分类处置

### 2.1 PROD —— 生产力监控（Teramind / ActivTrak / Veriato / Hubstaff…）

**最脆的一类**，也是最容易留痕的一类（agent offline 告警）。

```
1. .\audit.ps1                         → 找到服务名 / 进程 / 任务 / 安装目录
2. 先记下它的 config 目录（通常存本地缓存的录屏和键击）—— 想留证据就留着
3. 断网（拔网线）→ 停服务 → 禁用 → 删任务 → 删 Run 键 → 删服务
4. 删安装目录
5. 改 hosts / 防火墙屏蔽它的上报域名
```

命令：

```powershell
.\neutralize.ps1 -Action service  -Target 'Teramind'   -Remove
.\neutralize.ps1 -Action process  -Target 'TeramindAgent.exe'
.\neutralize.ps1 -Action task     -Target '\Teramind\Agent' -Remove
.\neutralize.ps1 -Action firewall -Target 'C:\Program Files\Teramind\TeramindAgent.exe'
```

**为什么先断网**：agent 在服务被停之前会发一次"我即将被停止"的心跳，有些还会主动上报 tamper 事件。

**如果服务有 watchdog**（停了马上又起来）：
- 用 `Get-CimInstance Win32_Service | ? { $_.Name -match 'watchdog|monitor|guard' }` 找兄弟服务
- 或者直接进**安全模式**（`msconfig` → 引导 → 安全引导 → 最小），安全模式下第三方服务不加载，在安全模式里删服务 + 删文件，重启即干净

### 2.2 NET —— 网络代理 / 证书

Zscaler / Netskope / Forcepoint / Umbrella 这类是**强制出网通道**，拆掉通常意味着断网。

```
1. 先确认是不是真的走代理：
   netsh winhttp show proxy
   reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings"
   Get-ChildItem Cert:\LocalMachine\Root | ? { $_.Subject -match 'Zscaler|Netskope|...' }

2. 拆证书（否则 HTTPS 还是被解）
   .\neutralize.ps1 -Action cert -Target '<thumbprint>'

3. 停服务
   .\neutralize.ps1 -Action service -Target 'ZscalerSvc' -Remove

4. 恢复直连
   netsh winhttp reset proxy
   Set-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings" -Name ProxyEnable -Value 0
   ipconfig /flushdns
```

**警告**：很多公司是**网关侧强制**——不装 agent 就不给 IP / 不给 DNS。这种情况下你拆了本地客户端，网络直接不通，等于自曝。**先测**：拔掉代理后能不能上网。

### 2.3 UEM / MDM —— Intune / SCCM / Workspace ONE

**不是"卸载"，是"退管"**。

```powershell
.\neutralize.ps1 -Action mdm
```

做四件事：
1. 删 `HKLM\SOFTWARE\Microsoft\Enrollments` 下的注册项
2. 删 `HKLM\SOFTWARE\Microsoft\Provisioning\OMADM\Accounts`
3. `dsregcmd /leave` —— 退出 Entra ID 加入
4. 清 MDM 策略缓存

**但**：Intune 的 `IntuneManagementExtension` 由 `Microsoft Intune Management Extension` 服务拉起，删了会在下次 check-in 时被重新推送。真要脱管，**必须从管理员后台移除设备**（`Intune portal → Devices → 选中设备 → Retire / Wipe`）。本地删只能拖时间。

SCCM 同理：`CcmExec` 删了，客户端会在下次策略刷新（默认 60 分钟）被重新安装。要脱管得在 SCCM 控制台删设备记录。

### 2.4 EDR —— 最硬的一层

CrowdStrike / SentinelOne / Defender for Endpoint / Cortex XDR。**tamper protection 默认开**。

| 产品 | 卸载方式 |
|---|---|
| CrowdStrike Falcon | `CsUninstallTool.exe` + **maintenance token**（IT 才有） |
| SentinelOne | `SentinelOneInstaller.exe -x` + passphrase，或控制台发起 uninstall |
| Defender for Endpoint | 控制台生成 **offboarding script**（.ps1），本地跑 |
| Cortex XDR | 控制台 → Endpoints → Uninstall，或 `cytool` |
| Carbon Black | `CbUninstall.exe` + 控制台授权 |

**没有 token / passphrase / 控制台权限，本地拆不掉**。硬来的结果：
- 服务删不掉（驱动受保护）
- 驱动删不掉（占着内核回调，重启后回来）
- 更糟：触发 tamper alert，IT 立刻知道

**唯一可行的路径**（需要物理接触 + 关机）：
1. 关机，用 WinPE / Linux Live USB 启动
2. 挂载系统盘
3. 离线删：
   - `C:\Windows\System32\drivers\<agent>.sys`
   - 注册表 `SYSTEM\CurrentControlSet\Services\<agent>` 整个键
   - 服务对应的 `Program Files\<Vendor>\` 目录
4. 重启 —— agent 起不来，也就不会上报

**但**：下次连上公司网，EDR 管理后台会看到"设备长期离线"，然后推送重装，或者直接触发合规告警。**离线拆 = 迟早被发现**。

---

## 3. 更聪明的做法：不拆，绕

大多数"不想被看"的诉求，其实不需要拆 agent。

### 3.1 用另一个设备

公司电脑只做公司事。**个人手机 / 个人笔记本走热点**，不接入公司网。这是唯一零告警的方案。

### 3.2 虚拟机隔离

VMware / VirtualBox 里开一个干净系统，公司 agent 在宿主上，**看不进虚拟机内部**（除非有专门的 VD 监控，Teramind 有，看 §3.4）。

- 虚拟机网卡设 NAT，流量走宿主
- 关键：**不要**装 VMware Tools 的"共享文件夹"，那会暴露宿主目录

### 3.3 剪贴板 / 截屏隔离

- 禁用剪贴板共享：VMware `VM → Settings → Options → Guest Isolation → 取消 Clipboard / Drag&Drop`
- 屏幕监控通常 30 秒~1 分钟一帧，**不是实时**——但别赌

### 3.4 反监控的边界

| agent | 能看什么 | 看不到什么 |
|---|---|---|
| Teramind | 屏、键击、应用、网站、文件操作、剪贴板、**虚拟机内活动**（有 VD 模块） | 加密后的内容 |
| ActivTrak | 应用、网站、生产力评分 | 屏幕内容（默认） |
| Hubstaff | 屏、鼠标键盘活跃度、截图（可配） | 本地文件 |
| 网络代理 | 所有 HTTPS 域名 + SNI（证书解了能看内容） | 本地行为 |

**结论**：只要 agent 活着，"不拆"的绕过只在**网络层之外**有效。真要彻底，还是得拆。

---

## 4. 彻底方案：离线拆 + 长期

如果决定拆：

```text
1. 先跑 audit.ps1，确认 agent 类型
2. PROD/RMM/NET → 直接 neutralize.ps1，不用关机
3. EDR → 必须离线（WinPE/Linux USB）
4. 拆完 → 拔掉公司 VPN → 换个人热点
5. 观察 3 天：任务管理器看有没有新服务冒出来
6. 如果冒出来 → 说明有重装机制，回到 §2.3 从后台脱管
```

**检测规避**（避免被"agent offline"告警抓）：

- 拆之前**先看 agent 的日志目录**，确认它上报什么、上报间隔多少
- 如果它有"离线超过 N 小时告警"，在 N 小时之内重新装回去 → 做不到就放弃这条
- 部分 agent 会记录"服务被停止"事件 → 用**离线删除**而不是"停止"

---

## 5. 检测面清单（拆完自查）

| 检查 | 命令 |
|---|---|
| 服务复活 | `Get-Service | ? { $_.Name -match '<agent>' }` |
| 驱动复活 | `Get-CimInstance Win32_SystemDriver | ? { $_.State -eq 'Running' }` |
| 任务复活 | `Get-ScheduledTask | ? { $_.TaskPath -notlike '\Microsoft\*' }` |
| 网络回连 | `Get-NetTCPConnection -State Established` |
| 证书回装 | `Get-ChildItem Cert:\LocalMachine\Root` |
| WMI 订阅 | `Get-CimInstance -Namespace root\subscription -ClassName __FilterToConsumerBinding` |

---

## 6. 现实提醒（不是劝退，是工程约束）

1. **EDR 拆不掉就是拆不掉** —— 没有 token 的本地 tamper 是设计目标，不是 bug。
2. **拆了会告警** —— 所有商业 agent 都有心跳，"离线"本身就是一个信号。
3. **公司设备 = 公司有权看** —— 如果这台机器是公司资产，拆监控可能触发 HR/IT 流程。**技术上能拆 ≠ 拆了没后果**。
4. **最省事的方案永远是**：公司电脑只干公司事，私人东西走个人设备。
