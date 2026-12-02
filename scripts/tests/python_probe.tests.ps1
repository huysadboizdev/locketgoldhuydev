$ErrorActionPreference = 'Stop'
$probeProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$probePython = Join-Path $probeProjectRoot '.venv\Scripts\python.exe'
. (Join-Path $probeProjectRoot 'scripts\python_probe.ps1')

if (-not (Test-PythonImport -Executable $probePython -Code 'import sys')) { throw 'Valid import rejected' }
if (Test-PythonImport -Executable $probePython -Code 'import __missing_netflix_test_dependency__') { throw 'Missing import accepted' }
if ($ErrorActionPreference -ne 'Stop') { throw 'Error preference leaked' }
if (Test-PythonImport -Executable (Join-Path $probeProjectRoot 'missing-python.exe') -Code 'import sys') { throw 'Stale native exit code accepted' }

$probeSelected = $null
foreach ($probeCandidate in @((Join-Path $probeProjectRoot 'missing-python.exe'), $probePython)) {
    if (Test-PythonImport -Executable $probeCandidate -Code 'import sys') { $probeSelected = $probeCandidate; break }
}
if ($probeSelected -ne $probePython) { throw 'Python fallback did not continue' }

$probeWarnings = 0
if (-not (Test-PythonImport -Executable $probePython -Code 'import __missing_netflix_test_dependency__')) { $probeWarnings++ }
if ($probeWarnings -ne 1) { throw 'Optional dependency warning path skipped' }
$probeTokens = $null
$probeErrors = $null
[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $probeProjectRoot 'scripts\start_dev.ps1'), [ref]$probeTokens, [ref]$probeErrors) | Out-Null
if ($probeErrors.Count -gt 0) { throw ($probeErrors | Out-String) }
Write-Output "PASS: imports, missing executable, fallback, warning, preference and script syntax (PowerShell $($PSVersionTable.PSVersion))"
