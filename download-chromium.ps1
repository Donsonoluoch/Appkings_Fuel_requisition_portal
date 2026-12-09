$url = 'https://cdn.playwright.dev/builds/cft/159.0.8154.6/win64/chrome-win64.zip'
$output = 'C:\Users\SAMWEL\AppData\Local\ms-playwright\chromium.zip'
Write-Host 'Downloading...'
Invoke-WebRequest -Uri $url -OutFile $output -UseBasicParsing
Write-Host 'Extracting...'
Expand-Archive -Path $output -DestinationPath 'C:\Users\SAMWEL\AppData\Local\ms-playwright\' -Force
Write-Host 'Done'