# Paste each app channel's Discord webhook URL once; they go straight into the Worker's secrets.
# Nothing is written to disk or echoed. Press Enter on an app to skip it.
# Run from tools/play-notify:  powershell -ExecutionPolicy Bypass -File .\set-secrets.ps1
$apps = [ordered]@{
  HOGICAM = "#hogicam"; DOMI = "#domi"; COLORUMI = "#colorumi"; BATTERY = "#battery-buddy"
  BITARCADE = "#bitarcade"; JAVA = "#java-pocket"; PALETTRY = "#palettry"; ARART = "#ar-art"; CHESS = "#chess-island"; MAGIC = "#magic-fingers"; MARKLY = "#markly"; MOCHI = "#mochi"
}
foreach ($key in $apps.Keys) {
  $secure = Read-Host "Webhook URL of $($apps[$key])" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  $url = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  if (-not $url) { Write-Host "skipped $key"; continue }
  $url | npx wrangler secret put "DISCORD_$key"
}
Write-Host "Done. Reviews also need:  Get-Content ..\..\.secrets\play-service-account.json -Raw | npx wrangler secret put PLAY_SA_JSON"
