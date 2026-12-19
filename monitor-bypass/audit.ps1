#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Endpoint monitoring audit — enumerate every agent, service, driver, task,
    hook, cert and network channel that can watch a Windows box.

.DESCRIPTION
    Read-only. Writes nothing except the report file. Run as Administrator.
    Output is grouped by agent class so you know which playbook branch to take:
      EDR      endpoint detection & response  (tamper-protected, needs vendor uninstall)
      UEM      MDM / config management        (unenroll, not uninstall)
      NET      network proxy / DNS filter     (cert + proxy removal)
      PROD     productivity / time monitor    (plain service kill)
      RMM      remote management              (plain service kill)
      DLP      data-loss prevention           (driver + policy)
      KEYLOG   literal keyloggers

.EXAMPLE
    .\audit.ps1
    .\audit.ps1 -OutFile C:\temp\audit.json
#>
param(
    [string]$OutFile = "$env:USERPROFILE\Desktop\monitor-audit.json"
)

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference    = 'SilentlyContinue'

# ---------------------------------------------------------------- vendor table
# Pattern is a regex matched against service name, driver name, image path,
# scheduled-task name and installed-software display name.
$VENDORS = @(
    # ---- EDR / AV (tamper-protected) ----
    @{ V='CrowdStrike Falcon';        C='EDR';    P='CSFalconService|CSFalconContainer|csagent\.sys|CrowdStrike' }
    @{ V='SentinelOne';               C='EDR';    P='SentinelAgent|SentinelServiceHost|SentinelOne|sentinelone\.sys|Sentineld\.sys' }
    @{ V='Microsoft Defender for Endpoint'; C='EDR'; P='MsSense|SenseSrv|SenseIR|SenseNdr|MDATP|DefenderATP' }
    @{ V='Carbon Black';              C='EDR';    P='CbDefense|cbvsc|CarbonBlack|RepUx|CbEStream' }
    @{ V='Cylance / BlackBerry';      C='EDR';    P='CylanceSvc|Cylance|CyOptics|CyProtect' }
    @{ V='Cortex XDR / Traps';        C='EDR';    P='Cortex|Traps|Cyvera|PanXDR|XdrAgent' }
    @{ V='Tanium';                    C='EDR';    P='TaniumClient|TaniumCX|Tanium' }
    @{ V='Rapid7 Insight';            C='EDR';    P='ir_agent|Rapid7|InsightAgent' }
    @{ V='Cybereason';                C='EDR';    P='Cybereason|CrShared|CrExec' }
    @{ V='Elastic Defend';            C='EDR';    P='winlogbeat|elastic-endpoint|Elastic' }
    @{ V='Trellix / McAfee';          C='EDR';    P='mfemms|mcafee|Trellix|mfehidk|mfeavfk|McAfeeFramework' }
    @{ V='Symantec / Broadcom';       C='EDR';    P='SepMasterService|Symantec|ccSvcHst|SepScan' }
    @{ V='Sophos';                    C='EDR';    P='SophosHealth|savservice|Sophos|sophosfs' }
    @{ V='Trend Micro';               C='EDR';    P='TmListen|TmCCSF|TrendMicro|tmbmsrv' }
    @{ V='ESET';                      C='EDR';    P='ekrn|EraAgent|ESET' }
    @{ V='Bitdefender';               C='EDR';    P='VSServ|bdagent|Bitdefender' }
    @{ V='Kaspersky';                 C='EDR';    P='avp|klnagent|Kaspersky' }
    @{ V='Malwarebytes';              C='EDR';    P='MBAMService|Malwarebytes' }
    @{ V='Check Point';               C='EDR';    P='CheckPoint|cpda|CP_Endpoint' }

    # ---- UEM / MDM ----
    @{ V='Intune';                    C='UEM';    P='IntuneManagementExtension|Microsoft Intune|IntuneWinAppUtil' }
    @{ V='SCCM / ConfigMgr';          C='UEM';    P='CcmExec|SMS Agent Host|CCMProxy|SMSvcHost' }
    @{ V='Workspace ONE (AirWatch)';  C='UEM';    P='AirWatch|AWService|Workspace ONE|awmdm' }
    @{ V='Jamf';                      C='UEM';    P='Jamf|jamf' }
    @{ V='Kandji';                    C='UEM';    P='Kandji' }
    @{ V='ManageEngine';              C='UEM';    P='DCLocator|ManageEngine|AssetExplorer|DesktopCentral' }
    @{ V='Ivanti / LANDESK';          C='UEM';    P='Ivanti|LANDESK|LDMS|iamcloud' }
    @{ V='Quest KACE';                C='UEM';    P='KACE|kagent|DellKACE' }
    @{ V='NinjaOne';                  C='UEM';    P='NinjaRMM|NinjaOne|NinjaAgent' }
    @{ V='Kaseya / Datto';            C='UEM';    P='Kaseya|Datto|KAServer' }

    # ---- network proxy / DNS filter ----
    @{ V='Zscaler';                   C='NET';    P='ZscalerSvc|ZscalerService|ZscalerTunnel|zsasystem|zscaler' }
    @{ V='Netskope';                  C='NET';    P='NetskopeClient|stAgentSvc|nsservice|Netskope' }
    @{ V='Forcepoint';                C='NET';    P='F1E|Forcepoint|wsb_service' }
    @{ V='Cisco Umbrella';            C='NET';    P='OpenDNS|Umbrella|acumbrella' }
    @{ V='Cloudflare WARP';           C='NET';    P='CloudflareWARP|warp-svc|Cloudflare' }
    @{ V='Palo Alto GlobalProtect';   C='NET';    P='PanGPS|PanGPA|GlobalProtect|PanMSI' }
    @{ V='Fortinet FortiClient';      C='NET';    P='FortiClient|FortiSslvpn|FA_Scheduler|Forti' }
    @{ V='Cisco AnyConnect';          C='NET';    P='vpnagent|AnyConnect|csc_vpnagent' }
    @{ V='Sangfor';                   C='NET';    P='Sangfor|EasyConnect|sfmonitor' }
    @{ V='Squid / proxy policy';      C='NET';    P='squid|tinyproxy' }

    # ---- productivity / time monitor ----
    @{ V='Teramind';                  C='PROD';   P='Teramind|TMService|tmagent|TeramindAgent' }
    @{ V='ActivTrak';                 C='PROD';   P='ActivTrak|ActivTrakAgent|atssvc' }
    @{ V='Veriato';                   C='PROD';   P='Veriato|VeriatoAgent|Crater|SpyAgent' }
    @{ V='Hubstaff';                  C='PROD';   P='Hubstaff|HubstaffService' }
    @{ V='Time Doctor';               C='PROD';   P='TimeDoctor|Time Doctor' }
    @{ V='DeskTime';                  C='PROD';   P='DeskTime|desktime' }
    @{ V='Controlio';                 C='PROD';   P='Controlio|ControlioAgent' }
    @{ V='Kickidler';                 C='PROD';   P='Kickidler|kickidler' }
    @{ V='StaffCop';                  C='PROD';   P='StaffCop|staffcop' }
    @{ V='Insightful / Workpuls';     C='PROD';   P='Workpuls|Insightful|iwservice' }
    @{ V='InterGuard';                C='PROD';   P='InterGuard|Spytech' }
    @{ V='Monitask';                  C='PROD';   P='Monitask' }
    @{ V='CleverControl';             C='PROD';   P='CleverControl|CCAgent' }
    @{ V='TrackingTime';              C='PROD';   P='TrackingTime' }
    @{ V='Prodoscore';                C='PROD';   P='Prodoscore' }
    @{ V='WorkTime';                  C='PROD';   P='WorkTime|WorkTimeAgent' }
    @{ V='Saba';                      C='PROD';   P='Saba' }

    # ---- remote management ----
    @{ V='TeamViewer';                C='RMM';    P='TeamViewer|tv_w32|TeamViewer_Service' }
    @{ V='AnyDesk';                   C='RMM';    P='AnyDesk|ad_sservice' }
    @{ V='LogMeIn';                   C='RMM';    P='LogMeIn|LMIGuardianSvc|RAVService' }
    @{ V='ScreenConnect';             C='RMM';    P='ScreenConnect|ConnectWise|ScreenConnect Client' }
    @{ V='Splashtop';                 C='RMM';    P='Splashtop|SRService|SplashtopRemote' }
    @{ V='Atera';                     C='RMM';    P='Atera|AteraAgent' }
    @{ V='TightVNC / UltraVNC';       C='RMM';    P='tvnserver|uvnc_service|winvnc' }
    @{ V='Ammyy / Radmin';            C='RMM';    P='Ammyy|rserver3|Radmin' }

    # ---- DLP ----
    @{ V='Digital Guardian';          C='DLP';    P='DGAgent|DigitalGuardian|dgagent' }
    @{ V='Symantec DLP';              C='DLP';    P='Symantec DLP|EDPAgent|wdp' }
    @{ V='Endpoint Protector';        C='DLP';    P='EndpointProtector|CoSoSys|eppro' }
    @{ V='Forcepoint DLP';            C='DLP';    P='ForcepointDLP|FPDLP' }

    # ---- literal keyloggers ----
    @{ V='Ardamax';                   C='KEYLOG'; P='Ardamax' }
    @{ V='Actual Keylogger';          C='KEYLOG'; P='ActualKeylogger|Actual Keylogger' }
    @{ V='Spyrix';                    C='KEYLOG'; P='Spyrix' }
    @{ V='Refog';                     C='KEYLOG'; P='Refog|Keylogger' }
    @{ V='WinSpy';                    C='KEYLOG'; P='WinSpy' }
)

# ---------------------------------------------------------------- helpers
$script:Findings = New-Object System.Collections.Generic.List[object]

function Add-Finding {
    param([string]$Category, [string]$Vendor, [string]$Kind, [string]$Name,
          [string]$Detail, [string]$Path, [string]$State, [string]$PID)
    $script:Findings.Add([pscustomobject]@{
        Category = $Category
        Vendor   = $Vendor
        Kind     = $Kind
        Name     = $Name
        Detail   = $Detail
        Path     = $Path
        State    = $State
        PID      = $PID
    })
}

function Match-Vendor {
    param([string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text)) { return $null }
    foreach ($v in $VENDORS) {
        if ($Text -imatch $v.P) { return $v }
    }
    return $null
}

function Get-SigInfo {
    param([string]$Path)
    if ([string]::IsNullOrWhiteSpace($Path)) { return 'n/a' }
    $clean = $Path.Trim('"')
    if ($clean -match '^\s*"?([A-Za-z]:\\[^"]+\.(exe|sys|dll))') { $clean = $Matches[1] }
    if (-not (Test-Path -LiteralPath $clean)) { return 'missing' }
    $sig = Get-AuthenticodeSignature -LiteralPath $clean
    if ($sig.Status -eq 'Valid') { return "signed: $($sig.SignerCertificate.Subject -replace ',.*','')" }
    return "UNSIGNED/$($sig.Status)"
}

# ---------------------------------------------------------------- 1. services
Write-Host '[1/11] services ...' -ForegroundColor DarkGray
Get-CimInstance Win32_Service | ForEach-Object {
    $s = $_
    $v = Match-Vendor "$($s.Name) $($s.PathName)"
    if ($v) {
        Add-Finding $v.C $v.V 'Service' $s.Name "$($s.State) / $($s.StartMode)" $s.PathName $s.State $s.ProcessId
    }
}

# ---------------------------------------------------------------- 2. drivers
Write-Host '[2/11] kernel drivers ...' -ForegroundColor DarkGray
Get-CimInstance Win32_SystemDriver | ForEach-Object {
    $d = $_
    $v = Match-Vendor "$($d.Name) $($d.PathName)"
    if ($v) {
        Add-Finding $v.C $v.V 'Driver' $d.Name "$($d.State) / $($d.StartMode)" $d.PathName $d.State ''
    }
}

# ---------------------------------------------------------------- 3. processes
Write-Host '[3/11] processes ...' -ForegroundColor DarkGray
Get-CimInstance Win32_Process | ForEach-Object {
    $p = $_
    $v = Match-Vendor "$($p.Name) $($p.ExecutablePath)"
    if ($v) {
        Add-Finding $v.C $v.V 'Process' $p.Name "pid $($p.ProcessId)" $p.ExecutablePath 'Running' $p.ProcessId
    }
}

# ---------------------------------------------------------------- 4. scheduled tasks
Write-Host '[4/11] scheduled tasks ...' -ForegroundColor DarkGray
Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' } | ForEach-Object {
    $t = $_
    $acts = @($t.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments)" }) -join ' ; '
    $v = Match-Vendor "$($t.TaskName) $acts"
    if ($v) {
        Add-Finding $v.C $v.V 'Task' "$($t.TaskPath)$($t.TaskName)" "$($t.State)" $acts "$($t.State)" ''
    }
}

# ---------------------------------------------------------------- 5. autoruns
Write-Host '[5/11] autorun keys ...' -ForegroundColor DarkGray
$runKeys = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce'
)
foreach ($k in $runKeys) {
    if (-not (Test-Path $k)) { continue }
    $item = Get-ItemProperty -Path $k
    $item.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object {
        $v = Match-Vendor "$($_.Name) $($_.Value)"
        if ($v) {
            Add-Finding $v.C $v.V 'RunKey' $_.Name "$k" $_.Value 'Present' ''
        }
    }
}

# ---------------------------------------------------------------- 6. WMI subscriptions
Write-Host '[6/11] WMI permanent subscriptions ...' -ForegroundColor DarkGray
$subNs = 'root\subscription'
$filters  = Get-CimInstance -Namespace $subNs -ClassName __EventFilter
$consumers = Get-CimInstance -Namespace $subNs -ClassName CommandLineEventConsumer
$bindings = Get-CimInstance -Namespace $subNs -ClassName __FilterToConsumerBinding
if ($filters -or $consumers -or $bindings) {
    foreach ($c in $consumers) {
        Add-Finding 'PERSIST' 'WMI subscription' 'WMI' $c.Name $c.CommandLineTemplate $c.ExecutablePath 'Present' ''
    }
    foreach ($f in $filters) {
        Add-Finding 'PERSIST' 'WMI subscription' 'WMI' $f.Name $f.Query $f.EventNamespace 'Present' ''
    }
}

# ---------------------------------------------------------------- 7. network
Write-Host '[7/11] network sockets ...' -ForegroundColor DarkGray
$procMap = @{}
Get-CimInstance Win32_Process | ForEach-Object { $procMap[[int]$_.ProcessId] = $_ }
Get-NetTCPConnection -State Established | ForEach-Object {
    $conn = $_
    $proc = $procMap[[int]$conn.OwningProcess]
    if ($null -eq $proc) { return }
    $v = Match-Vendor "$($proc.Name) $($proc.ExecutablePath)"
    if ($v) {
        Add-Finding $v.C $v.V 'Socket' $proc.Name "$($conn.RemoteAddress):$($conn.RemotePort)" $proc.ExecutablePath 'Established' $conn.OwningProcess
    }
}

# ---------------------------------------------------------------- 8. certs
Write-Host '[8/11] interception roots ...' -ForegroundColor DarkGray
$knownRoots = 'Zscaler|Netskope|Forcepoint|Blue Coat|Symantec|Zscaler Root|Cisco Umbrella|Fortinet|Sangfor|Palo Alto|Sophos|ESET|Kaspersky|Bitdefender|Trend Micro|McAfee|Avast|AVG|Kaspersky|Corp|Corporate|Proxy|MITM|SSL Inspection|TLS Inspection'
Get-ChildItem Cert:\LocalMachine\Root, Cert:\LocalMachine\CA, Cert:\LocalMachine\AuthRoot | ForEach-Object {
    if ($_.Subject -match $knownRoots) {
        Add-Finding 'NET' 'TLS interception root' 'Certificate' $_.Subject $_.Thumbprint $_.Subject 'Installed' ''
    }
}

# ---------------------------------------------------------------- 9. MDM enrollment
Write-Host '[9/11] MDM enrollment ...' -ForegroundColor DarkGray
if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Enrollments') {
    Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Enrollments' | ForEach-Object {
        $props = Get-ItemProperty $_.PSPath
        if ($props.ProviderID -or $props.EnrollmentType) {
            Add-Finding 'UEM' 'MDM enrollment' 'Registry' $_.PSChildName `
                "ProviderID=$($props.ProviderID) EnrollmentType=$($props.EnrollmentType) UPN=$($props.UPN)" `
                $_.PSPath 'Enrolled' ''
        }
    }
}

# ---------------------------------------------------------------- 10. installed software
Write-Host '[10/11] installed software ...' -ForegroundColor DarkGray
$uninstKeys = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
Get-ItemProperty $uninstKeys | ForEach-Object {
    $v = Match-Vendor "$($_.DisplayName) $($_.Publisher)"
    if ($v) {
        Add-Finding $v.C $v.V 'Software' $_.DisplayName "$($_.Publisher)" $_.InstallLocation 'Installed' ''
    }
}

# ---------------------------------------------------------------- 11. browser extensions
Write-Host '[11/11] browser extensions ...' -ForegroundColor DarkGray
$browserPaths = @(
    "$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Extensions",
    "$env:LOCALAPPDATA\Google\Chrome\User Data\Profile 1\Extensions",
    "$env:LOCALAPPDATA\Microsoft\Edge\User Data\Default\Extensions",
    "$env:LOCALAPPDATA\Microsoft\Edge\User Data\Profile 1\Extensions"
)
foreach ($bp in $browserPaths) {
    if (-not (Test-Path $bp)) { continue }
    Get-ChildItem $bp -Directory | ForEach-Object {
        $ext = $_
        $manifests = Get-ChildItem $ext.FullName -Recurse -Filter manifest.json -ErrorAction SilentlyContinue
        foreach ($m in $manifests) {
            try {
                $j = Get-Content $m.FullName -Raw | ConvertFrom-Json
                $name = $j.name
                $desc = $j.description
                if ($name -match 'Teramind|ActivTrak|Hubstaff|Time Doctor|DeskTime|Veriato|Controlio|Kickidler|Insightful|Monitask|InterGuard|CleverControl|Prodoscore|Workpuls') {
                    Add-Finding 'PROD' $name 'Extension' $ext.Name $desc $m.FullName 'Installed' ''
                }
            } catch {}
        }
    }
}

# ---------------------------------------------------------------- output
$report = [pscustomobject]@{
    GeneratedAt = (Get-Date).ToString('s')
    Computer    = $env:COMPUTERNAME
    User        = "$env:USERDOMAIN\$env:USERNAME"
    Findings    = $script:Findings | Sort-Object Category, Vendor, Kind
}

$report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $OutFile -Encoding UTF8

Write-Host ''
Write-Host "=== REPORT: $OutFile ===" -ForegroundColor Cyan
if ($script:Findings.Count -eq 0) {
    Write-Host 'No known monitoring agent matched. Run -Verbose or check the "unmatched" list below.' -ForegroundColor Yellow
} else {
    $script:Findings | Sort-Object Category, Vendor, Kind |
        Format-Table Category, Vendor, Kind, Name, State, PID -AutoSize
}

Write-Host ''
Write-Host '--- unmatched non-Microsoft services (possible custom agent) ---' -ForegroundColor DarkYellow
Get-CimInstance Win32_Service |
    Where-Object { $_.PathName -notmatch 'C:\\Windows\\' -and -not (Match-Vendor "$($_.Name) $($_.PathName)") } |
    Select-Object Name, State, StartMode, PathName |
    Format-Table -AutoSize

Write-Host ''
Write-Host '--- non-Microsoft scheduled tasks (possible custom persistence) ---' -ForegroundColor DarkYellow
Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' } |
    Select-Object TaskPath, TaskName, State |
    Format-Table -AutoSize

Write-Host ''
Write-Host '--- signed? check each suspicious binary ---' -ForegroundColor DarkYellow
$script:Findings | Where-Object { $_.Path -and $_.Kind -in 'Service','Process','Driver' } |
    Select-Object -Unique Name, Path |
    ForEach-Object { [pscustomobject]@{ Name=$_.Name; Signature=(Get-SigInfo $_.Path) } } |
    Format-Table -AutoSize

Write-Host ''
Write-Host "Report written: $OutFile" -ForegroundColor Green
