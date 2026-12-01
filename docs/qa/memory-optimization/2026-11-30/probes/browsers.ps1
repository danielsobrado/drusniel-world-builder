# Lists the user's own open browsers. Test browsers live under ms-playwright, and msedgewebview2 belongs to other apps.
Get-Process chrome, msedge, firefox, brave, opera, vivaldi -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -notmatch 'ms-playwright' } |
  ForEach-Object { $_.ProcessName } | Sort-Object -Unique
exit 0
