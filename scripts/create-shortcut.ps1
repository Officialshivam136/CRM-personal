# Creates the "Shivam-CRM" desktop shortcut. With -AutoStart, the CRM also starts when you log in.
param([switch]$AutoStart)
$ErrorActionPreference = 'Stop'
$scripts = $PSScriptRoot
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Shivam-CRM.lnk'

$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = "$env:WINDIR\System32\wscript.exe"
$s.Arguments = "`"$scripts\open-crm.vbs`""
$s.WorkingDirectory = Split-Path $scripts
$s.IconLocation = "$scripts\shivam-crm.ico"
$s.Description = 'Open Shivam-CRM'
$s.Save()
"Shortcut created: $lnk"

if ($AutoStart) {
  $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$scripts\start-hidden.vbs`""
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName 'Shivam-CRM' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  'The CRM will start when you log in.'
}
