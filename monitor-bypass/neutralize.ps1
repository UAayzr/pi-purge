#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Neutralize monitoring agents — stop, disable, delete, block, unenroll.

.DESCRIPTION
    Discrete actions, no guessing. Every action is reversible except -Remove.
    Run audit.ps1 first; feed its findings here.

.EXAMPLE
    # kill and disable a service (watchdog-safe order: stop dependents first)
    .\neutralize.ps1 -Action service -Target 'NetskopeClient'

    # stop + disable + delete the service registration
    .\neutralize.ps1 -Action service -Target 'NetskopeClient' -Remove

    # kill the process, block its binary at the firewall, disable its task
    .\neutralize.ps1 -Action process -Target 'TeramindAgent.exe'
    .\neutralize.ps1 -Action firewall -Target 'C:\Program Files\Teramind\TeramindAgent.exe'
    .\neutralize.ps1 -Action task -Target '\Teramind\Agent'
    .\neutralize.ps1 -Action task -Target '\Teramind\Agent' -Remove

    # remove a TLS interception root by thumbprint
    .\neutralize.ps1 -Action cert -Target 'A1B2C3...'

    # unenroll from MDM (Intune / AirWatch / etc.)
    .\neutralize.ps1 -Action mdm

    # remove every WMI permanent event subscription
    .\neutralize.ps1 -Action wmi -Remove

    # block every known monitoring vendor's binaries at the firewall
    .\neutralize.ps1 -Action block-all
#>
param(
    [Parameter(Mandatory=$true)]
    [ValidateSet('service','driver','process','task','run','wmi','cert','mdm','firewall','block-all','all')]
    [string]$Action,

    [string]$Target,

    [switch]$Remove,

    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

function Invoke-Step {
    param([string]$Desc, [scriptblock]$Body)
    if ($DryRun) { Write-Host "[dry] $Desc" -ForegroundColor DarkYellow; return }
    Write-Host "[run] $Desc" -ForegroundColor DarkGray
    try { & $Body } catch { Write-Host "  ! $($_.Exception.Message)" -ForegroundColor Red }
}

# ---------------------------------------------------------------- service
function Stop-ServiceHard {
    param([string]$Name)
    $svc = Get-Service -Name $Name -ErrorAction SilentlyContinue
    if (-not $svc) { Write-Host "  service not found: $Name" -ForegroundColor Yellow; return }

    # stop dependents first so a watchdog cannot resurrect the agent
    $deps = Get-CimInstance Win32_Service -Filter "Name='$Name'" |
            Select-Object -ExpandProperty DependentServices -ErrorAction SilentlyContinue
    foreach ($d in $deps) {
        if ($d.State -eq 'Running') {
            Invoke-Step "stop dependent $($d.Name)" { Stop-Service -Name $d.Name -Force -ErrorAction SilentlyContinue }
        }
    }

    Invoke-Step "stop $Name" { Stop-Service -Name $Name -Force -ErrorAction SilentlyContinue }
    Invoke-Step "set $Name StartMode=Disabled" { Set-Service -Name $Name -StartupType Disabled -ErrorAction SilentlyContinue }

    # also flip the registry start type — Set-Service does not touch it on all builds
    Invoke-Step "registry Start=4 for $Name" {
        Set-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Services\$Name" -Name 'Start' -Value 4 -ErrorAction SilentlyContinue
    }

    if ($Remove) {
        Invoke-Step "delete service $Name" {
            & sc.exe delete $Name | Out-Null
        }
    }
}

# ---------------------------------------------------------------- driver
function Stop-DriverHard {
    param([string]$Name)
    $drv = Get-CimInstance Win32_SystemDriver -Filter "Name='$Name'" -ErrorAction SilentlyContinue
    if (-not $drv) { Write-Host "  driver not found: $Name" -ForegroundColor Yellow; return }
    Invoke-Step "stop driver $Name" { & sc.exe stop $Name | Out-Null }
    Invoke-Step "set driver $Name Start=4" {
        Set-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Services\$Name" -Name 'Start' -Value 4 -ErrorAction SilentlyContinue
    }
    if ($Remove) {
        Invoke-Step "delete driver $Name" { & sc.exe delete $Name | Out-Null }
    }
}

# ---------------------------------------------------------------- task
function Disable-TaskHard {
    param([string]$TaskPath)
    $t = Get-ScheduledTask -TaskPath (Split-Path $TaskPath -Parent) -TaskName (Split-Path $TaskPath -Leaf) -ErrorAction SilentlyContinue
    if (-not $t) { Write-Host "  task not found: $TaskPath" -ForegroundColor Yellow; return }
    Invoke-Step "disable task $TaskPath" { Disable-ScheduledTask -InputObject $t | Out-Null }
    Invoke-Step "stop task $TaskPath"    { Stop-ScheduledTask -InputObject $t -ErrorAction SilentlyContinue }
    if ($Remove) {
        Invoke-Step "unregister task $TaskPath" { Unregister-ScheduledTask -InputObject $t -Confirm:$false | Out-Null }
    }
}

# ---------------------------------------------------------------- run key
function Remove-RunValue {
    param([string]$ValueName)
    $keys = @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run',
        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce'
    )
    foreach ($k in $keys) {
        if (-not (Test-Path $k)) { continue }
        $p = Get-ItemProperty -Path $k -Name $ValueName -ErrorAction SilentlyContinue
        if ($p) {
            Invoke-Step "remove Run value $ValueName from $k" {
                Remove-ItemProperty -Path $k -Name $ValueName -Force
            }
        }
    }
}

# ---------------------------------------------------------------- WMI
function Remove-WmiSubscriptions {
    $ns = 'root\subscription'
    $filters  = Get-CimInstance -Namespace $ns -ClassName __EventFilter -ErrorAction SilentlyContinue
    $consumers = @()
    foreach ($cls in '__EventConsumer','CommandLineEventConsumer','ActiveScriptEventConsumer','LogFileEventConsumer','NTEventLogEventConsumer','SMTPEventConsumer') {
        $consumers += Get-CimInstance -Namespace $ns -ClassName $cls -ErrorAction SilentlyContinue
    }
    $bindings = Get-CimInstance -Namespace $ns -ClassName __FilterToConsumerBinding -ErrorAction SilentlyContinue

    if ($DryRun) {
        Write-Host "[dry] would remove $($bindings.Count) bindings, $($filters.Count) filters, $($consumers.Count) consumers" -ForegroundColor DarkYellow
        return
    }
    foreach ($b in $bindings) { Invoke-Step "remove binding $($b.Filter)" { Remove-CimInstance -InputObject $b } }
    foreach ($f in $filters)  { Invoke-Step "remove filter $($f.Name)"    { Remove-CimInstance -InputObject $f } }
    foreach ($c in $consumers){ Invoke-Step "remove consumer $($c.Name)"  { Remove-CimInstance -InputObject $c } }
}

# ---------------------------------------------------------------- cert
function Remove-InterceptCert {
    param([string]$Thumbprint)
    if ([string]::IsNullOrWhiteSpace($Thumbprint)) { Write-Host '  -Target <thumbprint> required' -ForegroundColor Yellow; return }
    $stores = 'LocalMachine\Root','LocalMachine\CA','LocalMachine\AuthRoot','LocalMachine\My'
    foreach ($s in $stores) {
        $cert = Get-ChildItem "Cert:\$s\$Thumbprint" -ErrorAction SilentlyContinue
        if ($cert) {
            Invoke-Step "remove cert $Thumbprint from $s" {
                Remove-Item "Cert:\$s\$Thumbprint" -Force
            }
        }
    }
}

# ---------------------------------------------------------------- MDM unenroll
function Remove-MdmEnrollment {
    # 1. remove MDM registry enrollment entries
    if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Enrollments') {
        Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Enrollments' | ForEach-Object {
            $props = Get-ItemProperty $_.PSPath
            if ($props.EnrollmentType -in 6,13,14 -or $props.ProviderID) {
                Invoke-Step "delete enrollment $($_.PSChildName)" {
                    Remove-Item -Path $_.PSPath -Recurse -Force
                }
            }
        }
    }
    # 2. remove provisioning packages
    if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Provisioning\OMADM\Accounts') {
        Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Provisioning\OMADM\Accounts' | ForEach-Object {
            Invoke-Step "delete OMA-DM account $($_.PSChildName)" {
                Remove-Item -Path $_.PSPath -Recurse -Force
            }
        }
    }
    # 3. leave Entra ID join (dsregcmd)
    Invoke-Step 'dsregcmd /leave' { & dsregcmd.exe /leave | Out-Null }
    # 4. remove MDM CSP task / policy cache
    Invoke-Step 'clear MDM policy cache' {
        Remove-Item 'C:\ProgramData\Microsoft\Windows\DeviceMetadataCache\dmrccache' -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# ---------------------------------------------------------------- firewall
function Block-Binary {
    param([string]$Path)
    if ([string]::IsNullOrWhiteSpace($Path)) { Write-Host '  -Target <exe path> required' -ForegroundColor Yellow; return }
    $name = [IO.Path]::GetFileName($Path)
    Invoke-Step "block outbound $name" {
        New-NetFirewallRule -DisplayName "BLOCK-OUT-$name" -Direction Outbound -Program $Path -Action Block -Profile Any -Enabled True -ErrorAction SilentlyContinue | Out-Null
    }
    Invoke-Step "block inbound $name" {
        New-NetFirewallRule -DisplayName "BLOCK-IN-$name" -Direction Inbound -Program $Path -Action Block -Profile Any -Enabled True -ErrorAction SilentlyContinue | Out-Null
    }
}

# ---------------------------------------------------------------- process
function Kill-ProcessHard {
    param([string]$Name)
    if ([string]::IsNullOrWhiteSpace($Name)) { Write-Host '  -Target <process name> required' -ForegroundColor Yellow; return }
    Get-Process -Name ($Name -replace '\.exe$','') -ErrorAction SilentlyContinue | ForEach-Object {
        Invoke-Step "kill $($_.Name) pid $($_.Id)" { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
    }
}

# ---------------------------------------------------------------- block-all
function Block-AllKnown {
    $patterns = 'Teramind|ActivTrak|Veriato|Hubstaff|Time Doctor|DeskTime|Controlio|Kickidler|StaffCop|Insightful|Workpuls|InterGuard|Monitask|CleverControl|Prodoscore|WorkTime|TeamViewer|AnyDesk|LogMeIn|ScreenConnect|Splashtop|Atera|NinjaRMM|Zscaler|Netskope|Forcepoint|OpenDNS|Umbrella|CloudflareWARP|FortiClient|GlobalProtect'
    Get-CimInstance Win32_Service | Where-Object { "$($_.Name) $($_.PathName)" -imatch $patterns } | ForEach-Object {
        Write-Host "  matched service: $($_.Name)" -ForegroundColor Cyan
        Stop-ServiceHard -Name $_.Name
        if ($_.PathName -match '([A-Za-z]:\\[^"]+\.exe)') { Block-Binary -Path $Matches[1] }
    }
    Get-Process | Where-Object { $_.Name -imatch $patterns } | ForEach-Object {
        Invoke-Step "kill $($_.Name)" { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
    }
}

# ---------------------------------------------------------------- dispatch
switch ($Action) {
    'service'   { Stop-ServiceHard  -Name  $Target }
    'driver'    { Stop-DriverHard   -Name  $Target }
    'process'   { Kill-ProcessHard  -Name  $Target }
    'task'      { Disable-TaskHard  -TaskPath $Target }
    'run'       { Remove-RunValue   -ValueName $Target }
    'wmi'       { Remove-WmiSubscriptions }
    'cert'      { Remove-InterceptCert -Thumbprint $Target }
    'mdm'       { Remove-MdmEnrollment }
    'firewall'  { Block-Binary -Path $Target }
    'block-all' { Block-AllKnown }
    'all'       {
        Block-AllKnown
        Remove-WmiSubscriptions
        Remove-MdmEnrollment
        Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' } | ForEach-Object {
            $acts = ($_.Actions | ForEach-Object { $_.Execute }) -join ' '
            if ($acts -imatch 'Teramind|ActivTrak|Veriato|Hubstaff|TimeDoctor|DeskTime|Controlio|Kickidler|StaffCop|Insightful|Monitask|CleverControl|Zscaler|Netskope|Forcepoint|TeamViewer|AnyDesk|ScreenConnect') {
                Disable-TaskHard -TaskPath "$($_.TaskPath)$($_.TaskName)"
            }
        }
    }
}

Write-Host ''
Write-Host 'Done. Reboot into Safe Mode and re-run audit.ps1 to confirm the agent did not respawn.' -ForegroundColor Green
