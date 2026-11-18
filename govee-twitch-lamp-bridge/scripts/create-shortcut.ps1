# Run once, from PowerShell, inside the project folder:
#   powershell -ExecutionPolicy Bypass -File scripts\create-shortcut.ps1
#
# (Or right-click this file in File Explorer -> "Run with PowerShell".)
#
# Creates a "Govee Twitch Bridge" shortcut on your Desktop that launches
# the tray app directly -- no terminal window, no VS Code. Double-click it
# before you go live; right-click the icon that appears in your system
# tray (near the clock) for status and Quit.
#
# Safe to run again any time (e.g. after moving the project folder) -- it
# just overwrites the old shortcut with a correct one.

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$electronExe = Join-Path $projectRoot "node_modules\electron\dist\electron.exe"
$iconPath = Join-Path $projectRoot "electron\assets\tray-icon.ico"

if (-not (Test-Path $electronExe)) {
    Write-Host ""
    Write-Host "Can't find Electron yet at:" -ForegroundColor Red
    Write-Host "  $electronExe"
    Write-Host ""
    Write-Host "Run 'npm install' in this folder first, then run this script again."
    exit 1
}

if (-not (Test-Path $iconPath)) {
    Write-Host "Warning: tray icon not found at $iconPath -- the shortcut will use a default icon instead." -ForegroundColor Yellow
    $iconPath = $electronExe
}

$desktop = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktop "Govee Twitch Bridge.lnk"

$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($shortcutPath)
$Shortcut.TargetPath = $electronExe
$Shortcut.Arguments = "`"$projectRoot`""
$Shortcut.WorkingDirectory = $projectRoot
$Shortcut.IconLocation = $iconPath
$Shortcut.Description = "Start the Govee Twitch Bridge (runs in your system tray)"
$Shortcut.Save()

Write-Host ""
Write-Host "Done! Created a shortcut on your Desktop:" -ForegroundColor Green
Write-Host "  $shortcutPath"
Write-Host ""
Write-Host "Double-click it before you go live. Look for the icon in your system tray"
Write-Host "(near the clock, bottom-right) -- right-click it for status and Quit."
