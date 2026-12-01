# Registers (or replaces) the Task Scheduler task that keeps biblen's agent runner going on this PC: at log-on, and
# every 15 minutes in case it stopped (scripts/agent-runner.js leaves at once when one is already running). Runs as the
# logged-on user, because the agents use this user's Outlook, Navision workbook and Claude Code login.
#
# powershell -ExecutionPolicy Bypass -File scripts\register-agent-runner.ps1
#
# Afterwards it copies this PC's agent key to the clipboard: paste it once into biblen (Agents -> Kontrolrum ->
# "Forbind denne browser"). Only a browser holding the key can start agents on this PC.
$name = "Westpack Kontrolrum - agent-runner"
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction Stop).Source
$runner = Join-Path $root "scripts\agent-runner.js"
$action = New-ScheduledTaskAction -Execute $node -Argument "`"$runner`"" -WorkingDirectory $root

$logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$every = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)

# No time limit: the runner is a loop. A second start while it runs is ignored by the task and by the runner's own lock.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -MultipleInstances IgnoreNew -Hidden
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $name -Action $action -Trigger $logon, $every -Settings $settings -Principal $principal -Description "Runs the agents started from biblen's Kontrolrum (Agents -> Kontrolrum) with Claude Code in this repository. Only runs started from a browser holding this PC's agent key." -Force | Out-Null
Start-ScheduledTask -TaskName $name
$key = & $node $runner --key
Set-Clipboard -Value $key
Get-ScheduledTask -TaskName $name | Get-ScheduledTaskInfo | Select-Object TaskName, LastRunTime, NextRunTime
"Agent-nøglen er kopieret til udklipsholderen. Sæt den ind i biblen: Agents -> Kontrolrum -> Forbind denne browser."
