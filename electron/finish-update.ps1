$ErrorActionPreference = 'Stop'
try {
    $previous = Get-Process -Id ([int]$env:RAN_PID) -ErrorAction SilentlyContinue
    if ($previous -and !$previous.WaitForExit(30000)) {
        throw 'Не удалось закрыть предыдущую версию.'
    }
    $setup = Start-Process -FilePath $env:RAN_INSTALLER -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/LOG' -PassThru -Wait
    if ($setup.ExitCode -ne 0) { throw "Код установщика: $($setup.ExitCode)" }
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show("Не удалось установить обновление. $($_.Exception.Message)", 'Ранализатор')
} finally {
    Remove-Item -LiteralPath $env:RAN_INSTALLER -Force -ErrorAction SilentlyContinue
    try { [System.IO.Directory]::Delete($env:RAN_WORK) } catch { Write-Verbose $_ }
}
if (Test-Path -LiteralPath $env:RAN_APP) { Start-Process -FilePath $env:RAN_APP }
