# What start.ps1 runs, in Windows PowerShell 5.1 or PowerShell 7, in the game's folder. ASCII only.
# It works in a copy of the game beside that folder and changes nothing in it. A second start goes on where the first stopped.
# A short trial, at any hour: $env:NIGHT_RUN = 'trial' before the line in run-list.md.
& {
    $ErrorActionPreference = 'Stop'
    $PSNativeCommandUseErrorActionPreference = $false
    $branch = 'claude/project-thread-1izmuw'
    $plain = [Globalization.CultureInfo]::InvariantCulture
    $begin = [DateTimeOffset]::Parse($(if ($env:NIGHT_RUN_START) { $env:NIGHT_RUN_START } else { '2027-01-01T19:00:00Z' }), $plain)
    $stop = [DateTimeOffset]::Parse('2027-01-02T04:15:00Z', $plain)
    $trial = $env:NIGHT_RUN -eq 'trial'
    $env:NIGHT_RUN = ''
    $windows = $env:OS -eq 'Windows_NT'
    $npm = if ($windows) { 'npm.cmd' } else { 'npm' }
    $nodeFile = if ($windows) { 'node.exe' } else { 'node' }
    $script:log = $null

    function Say([string]$text) {
        $line = (Get-Date).ToString('HH:mm', $plain) + '  ' + $text
        Write-Host $line
        if ($script:log) { Add-Content -LiteralPath $script:log -Value $line -Encoding UTF8 }
    }
    function Need([string]$what) { if ($LASTEXITCODE -ne 0) { throw $what } }
    function NodeServes([string]$program) {
        if (-not (Get-Command $program -ErrorAction SilentlyContinue)) { return $false }
        $version = [version]((& $program --version).TrimStart('v') -replace '-.*$', '')
        return $version.Major -ge 24 -or ($version.Major -eq 22 -and $version.Minor -ge 13)
    }
    function FetchGame {
        git -C $game fetch --quiet origin '+refs/heads/main:refs/remotes/origin/main' "+refs/heads/${branch}:refs/remotes/origin/$branch"
        Need 'Could not fetch from GitHub.'
    }
    function InstallPackages {
        $lock = (Get-FileHash -LiteralPath (Join-Path $copy 'package-lock.json')).Hash
        if ((Test-Path -LiteralPath $installed) -and ((Get-Content -LiteralPath $installed -TotalCount 1) -eq $lock)) { return }
        Say 'Installing the packages of the copy (npm ci).'
        Push-Location -LiteralPath $copy
        try { & $npm ci --no-fund --no-audit; Need 'npm ci failed in the copy.' } finally { Pop-Location }
        Set-Content -LiteralPath $installed -Value $lock
    }
    function TakeScripts {
        git -C $copy restore "--source=origin/$branch" --worktree -- night-run
        Need 'Could not read the run scripts.'
    }

    try {
        # In the ISE editor and in remote windows every progress line of git or npm counts as an error.
        if ($Host.Name -match 'ISE Host|Remote') { throw 'Paste the line in an ordinary PowerShell window or in Windows Terminal.' }
        if ([DateTimeOffset]::UtcNow -gt $stop -and -not $trial) { throw 'The night is over: the run was set to end at 8:15 AM on January 2.' }
        foreach ($tool in 'git', 'node', $npm) { if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is not installed, or not on the path." } }
        $game = git rev-parse --show-toplevel
        Need 'This is not the game''s folder. Go to drusniel-world-builder first.'
        if ((git -C $game remote get-url origin) -notmatch 'drusniel-world-builder') { throw 'This is not the game''s folder. Go to drusniel-world-builder first.' }
        if (-not (NodeServes 'node')) {
            # Another installed Node serves this window alone; the one on the path stays as it is.
            $folders = @($env:NVM_HOME, $(if ($env:APPDATA) { Join-Path $env:APPDATA 'nvm' }), $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'nvm' })) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
            $candidates = @($folders | ForEach-Object { Get-ChildItem -LiteralPath $_ -Directory } | ForEach-Object { $_.FullName })
            if ($env:ProgramFiles) { $candidates += Join-Path $env:ProgramFiles 'nodejs' }
            $better = $candidates | Where-Object { NodeServes (Join-Path $_ $nodeFile) } | Select-Object -Last 1
            if (-not $better) { throw "The game needs Node 22.13, or 24 and newer. This is $(node --version), and no other was found." }
            $env:PATH = $better + [IO.Path]::PathSeparator + $env:PATH
            Say "Using Node $(node --version) from $better in this window."
        }

        $game = (Resolve-Path -LiteralPath $game).Path
        $copy = Join-Path (Split-Path -Parent $game) 'dwb-night'
        Say 'Fetching the game and the run scripts.'
        FetchGame
        if (Test-Path -LiteralPath $copy) {
            $owner = git -C $copy rev-parse --path-format=absolute --git-common-dir
            $mine = git -C $game rev-parse --path-format=absolute --git-common-dir
            if ($owner -ne $mine) { throw "$copy exists, but is not a copy of this game. Move it away first." }
        } else {
            Say "Making the copy $copy."
            git -C $game worktree add --quiet --detach $copy origin/main
            Need 'Could not make the copy.'
        }
        $work = Join-Path $copy 'tmp'
        New-Item -ItemType Directory -Force -Path $work | Out-Null
        $script:log = Join-Path $work 'night.log'
        $installed = Join-Path $work 'night-packages.txt'
        $begun = Join-Path $work 'night-begun.txt'
        InstallPackages
        TakeScripts

        Push-Location -LiteralPath $copy
        try {
            node night-run/check.mjs
            if ($LASTEXITCODE -eq 3) { $env:QA_BROWSER_CHANNEL = 'chrome'; Say 'The test browser is not installed, so the runs use Chrome.' }
            elseif ($LASTEXITCODE -eq 4) { throw 'Another game server is running on the port of the tests. Close it, then paste the line again.' }
            elseif ($LASTEXITCODE -ne 0) { throw 'No browser for the tests: see the lines above.' }
        } finally { Pop-Location }

        foreach ($name in 'chrome', 'msedge', 'firefox', 'LM Studio', 'ollama') {
            if (Get-Process -Name $name -ErrorAction SilentlyContinue) { Say "Please close $name before you go to bed: it can disturb the timings." }
        }
        # Holds the screen on while this window runs, as a film player does. No setting changes.
        if ($windows) {
            if (-not ('NightRun.KeepAwake' -as [type])) { Add-Type -Name KeepAwake -Namespace NightRun -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);' }
            [void][NightRun.KeepAwake]::SetThreadExecutionState([uint32]2147483651)
        }

        if ($trial) {
            git -C $copy checkout --quiet --force --detach origin/main
            Need 'Could not take the newest game.'
            InstallPackages
            TakeScripts
            $arguments = @('night-run/night.mjs', (git -C $copy rev-parse HEAD), '--trial')
        } else {
            if (-not (Test-Path -LiteralPath $begun)) {
                if ([DateTimeOffset]::UtcNow -lt $begin) { Say ('Ready. Leave this window open and the PC on, unlocked and plugged in. The tests begin at ' + $begin.ToLocalTime().ToString('HH:mm', $plain) + '.') }
                while ([DateTimeOffset]::UtcNow -lt $begin) { Start-Sleep -Seconds ([Math]::Min(30, [Math]::Max(1, ($begin - [DateTimeOffset]::UtcNow).TotalSeconds))) }
                try { FetchGame } catch { Say 'GitHub did not answer, so the run takes the game as fetched before.' }
                git -C $copy checkout --quiet --force --detach origin/main
                Need 'Could not take the newest game.'
                InstallPackages
                TakeScripts
                Set-Content -LiteralPath $begun -Value (git -C $copy rev-parse HEAD)
            }
            $arguments = @('night-run/night.mjs', (Get-Content -LiteralPath $begun -TotalCount 1))
        }
        Say "Running on $($arguments[1]). Leave the test windows in front."
        Push-Location -LiteralPath $copy
        try { node @arguments | ForEach-Object { Say $_ } } finally { Pop-Location }
    } catch {
        Say "STOPPED: $($_.Exception.Message)"
    } finally {
        if ('NightRun.KeepAwake' -as [type]) { [void][NightRun.KeepAwake]::SetThreadExecutionState([uint32]2147483648) }
    }
}
