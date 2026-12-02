# Native stderr becomes an ErrorRecord in Windows PowerShell 5.1. Limit the
# preference override to this probe so a missing import can select a fallback.
function Test-PythonImport {
    param(
        [Parameter(Mandatory = $true)][string]$Executable,
        [Parameter(Mandatory = $true)][string]$Code
    )
    $probePreviousPreference = $ErrorActionPreference
    try {
        $probeCommand = Get-Command -Name $Executable -CommandType Application -ErrorAction Stop
        $probeExecutable = $probeCommand.Source
        $ErrorActionPreference = 'Continue'
        & $probeExecutable -c $Code 2>$null | Out-Null
        $probeExitCode = $LASTEXITCODE
        return ($probeExitCode -eq 0)
    } catch {
        return $false
    } finally {
        $ErrorActionPreference = $probePreviousPreference
    }
}
