# The night run of January 1, 2027: see run-list.md beside this file.
# Lines stay under 80 characters, so that no window can break them.
$lines = git show FETCH_HEAD:night-run/night.ps1
if ($lines) {
    Invoke-Expression ($lines -join "`n")
} else {
    Write-Host 'STOPPED: could not read the script. Paste the line again.'
}
