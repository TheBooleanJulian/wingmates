# Rasterise art/board.svg to art/board.png (2048 x 2048) with headless Edge.
$art = Join-Path (Split-Path $PSScriptRoot) 'art'
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$prof = Join-Path $env:TEMP "wingmates-edge-$PID"
$url = ([Uri](Join-Path $art 'board.html')).AbsoluteUri
Start-Process $edge -Wait -ArgumentList '--headless=new', '--disable-gpu', '--hide-scrollbars', '--disable-sync', '--disable-extensions', '--force-device-scale-factor=1',
  "--user-data-dir=`"$prof`"", '--window-size=2048,2048', "--screenshot=`"$art\board.png`"", $url
Remove-Item -Recurse -Force $prof -ErrorAction SilentlyContinue
