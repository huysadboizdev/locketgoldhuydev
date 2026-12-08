# Start Flask independently of the calling terminal/tool. Logs stay in storage.
param([string]$PythonExecutable)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'python_probe.ps1')

$backendRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$backendDirectory = Join-Path $backendRoot 'backend'
$backendPython = $PythonExecutable
if (-not $backendPython) { $backendPython = Join-Path $backendRoot '.venv\Scripts\python.exe' }
$backendHealthUrl = 'http://127.0.0.1:5001/api/site-settings'
$backendRequiredRoutes = @(
    '/api/me/login-notice',
    '/api/admin/login-notice',
    '/api/admin/login-notice/preview'
)

function Test-LocalBackend {
    try {
        $settings = Invoke-RestMethod -Uri $backendHealthUrl -TimeoutSec 2
        if ($settings.success -ne $true) { return $false }
        foreach ($route in $backendRequiredRoutes) {
            $probe = Invoke-WebRequest -Uri ('http://127.0.0.1:5001' + $route) `
                -Method Options -TimeoutSec 2 -UseBasicParsing
            if ($probe.StatusCode -ne 200) { return $false }
        }
        return $true
    } catch {
        return $false
    }
}

if (Test-LocalBackend) {
    [pscustomobject]@{ Started = $false; ProcessId = $null; Stdout = $null; Stderr = $null }
    return
}

# Do not terminate an existing server or create another worker pool on its DB.
$backendPortProbe = New-Object System.Net.Sockets.TcpClient
try {
    $backendPortOpen = $backendPortProbe.ConnectAsync('127.0.0.1', 5001).Wait(1000)
} catch {
    $backendPortOpen = $false
} finally {
    $backendPortProbe.Dispose()
}
if ($backendPortOpen) {
    throw 'Port 5001 is occupied by an outdated/unhealthy backend. Stop that backend, then run this script again.'
}

if (-not (Test-PythonImport -Executable $backendPython -Code 'import flask, requests, dotenv, jwt, PIL, cloudinary, pillow_heif')) {
    throw 'Backend dependencies are missing. Install backend/requirements.txt into the project .venv first.'
}
$backendPython = (Get-Command -Name $backendPython -CommandType Application).Source

$backendRuntime = Join-Path $backendDirectory 'storage\dev-runtime'
New-Item -ItemType Directory -Path $backendRuntime -Force | Out-Null
$backendStamp = (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '-' + $PID
$backendStdout = Join-Path $backendRuntime ('backend-' + $backendStamp + '.stdout.log')
$backendStderr = Join-Path $backendRuntime ('backend-' + $backendStamp + '.stderr.log')
$backendCommand = 'cmd.exe /d /s /c ""' + $backendPython + '" -u wsgi.py 1>"' + $backendStdout + '" 2>"' + $backendStderr + '""'

# WMI starts outside the caller's process tree. CREATE_NEW_CONSOLE isolates
# Ctrl+C while preserving redirected logs through the Python venv launcher.
$backendStartup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{
    CreateFlags = [uint32]0x00000010
    ShowWindow = [uint16]0
}
$backendLaunch = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
    CommandLine = $backendCommand
    CurrentDirectory = $backendDirectory
    ProcessStartupInformation = $backendStartup
}
if ($backendLaunch.ReturnValue -ne 0) {
    throw "Unable to start Flask (Windows result $($backendLaunch.ReturnValue))."
}

$backendReady = $false
$backendDeadline = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $backendDeadline) {
    if (Test-LocalBackend) { $backendReady = $true; break }
    if (-not (Get-Process -Id $backendLaunch.ProcessId -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 500
}

if (-not $backendReady) {
    if (Get-Process -Id $backendLaunch.ProcessId -ErrorAction SilentlyContinue) {
        & taskkill.exe /F /T /PID $backendLaunch.ProcessId 2>$null | Out-Null
    }
    throw "Flask did not become ready. See $backendStderr and $backendStdout."
}

$backendResult = [pscustomobject]@{
    Started = $true
    ProcessId = [int]$backendLaunch.ProcessId
    Stdout = $backendStdout
    Stderr = $backendStderr
}
$backendResult | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backendRuntime 'backend-process.json') -Encoding UTF8
$backendResult
