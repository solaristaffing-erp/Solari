param(
  [int]$Port = 8080
)

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($scriptDir) -and $MyInvocation.MyCommand.Path) {
  $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
if ([string]::IsNullOrWhiteSpace($scriptDir)) {
  $scriptDir = (Get-Location).Path
}
$root = [System.IO.Path]::GetFullPath($scriptDir)

# Prefer Node.js QA server when installed (enables /api/slack/test and /api/slack/import proxy)
$nodeExe = (Get-Command node -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $nodeExe -and (Test-Path "C:\Program Files\nodejs\node.exe")) {
  $nodeExe = "C:\Program Files\nodejs\node.exe"
}
$qaServerJs = Join-Path $root "server-qa.mjs"
if ($nodeExe -and (Test-Path $qaServerJs)) {
  $env:PORT = "$Port"
  & $nodeExe $qaServerJs
  exit $LASTEXITCODE
}

$listener = $null
$boundPort = $null

foreach ($candidate in @($Port, 8081, 8082, 8088, 8090, 3000, 5500)) {
  try {
    $tryListener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $candidate)
    $tryListener.Start()
    $listener = $tryListener
    $boundPort = $candidate
    break
  } catch {
    if ($tryListener) {
      try { $tryListener.Stop() } catch {}
    }
  }
}

if (-not $listener) {
  Write-Error "Could not bind to any local port ($Port, 8081, 8082, 8088, 8090, 3000, 5500)."
  exit 1
}

$url = "http://127.0.0.1:$boundPort/"
Write-Host "Solari web app running at $url (also http://localhost:$boundPort/) - press Ctrl+C to stop"

$mimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".ico"  = "image/x-icon"
}

function Send-HttpResponse {
  param(
    [System.Net.Sockets.NetworkStream]$Stream,
    [int]$StatusCode,
    [string]$StatusText,
    [string]$ContentType,
    [byte[]]$BodyBytes
  )
  $header = "HTTP/1.1 $StatusCode $StatusText`r`n" +
            "Content-Type: $ContentType`r`n" +
            "Content-Length: $($BodyBytes.Length)`r`n" +
            "Connection: close`r`n`r`n"
  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if ($BodyBytes.Length -gt 0) {
    $Stream.Write($BodyBytes, 0, $BodyBytes.Length)
  }
  $Stream.Flush()
}

try {
  while ($true) {
    if (-not $listener.Pending()) {
      Start-Sleep -Milliseconds 25
      continue
    }

    $client = $listener.AcceptTcpClient()
    try {
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
      $requestLine = $reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($requestLine)) {
        continue
      }

      # Drain remaining HTTP headers
      while ($true) {
        $line = $reader.ReadLine()
        if ([string]::IsNullOrEmpty($line)) { break }
      }

      $parts = $requestLine.Split(' ')
      $rawTarget = if ($parts.Length -ge 2) { $parts[1] } else { "/" }
      $cleanPath = ($rawTarget.Split('?')[0]).TrimStart('/')
      if ([string]::IsNullOrWhiteSpace($cleanPath)) { $cleanPath = "index.html" }
      $cleanPath = [System.Uri]::UnescapeDataString($cleanPath).Replace('/', [System.IO.Path]::DirectorySeparatorChar)

      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $root $cleanPath))
      if (-not $fullPath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $fullPath -PathType Leaf)) {
        $notFound = [System.Text.Encoding]::UTF8.GetBytes("Not Found")
        Send-HttpResponse -Stream $stream -StatusCode 404 -StatusText "Not Found" -ContentType "text/plain; charset=utf-8" -BodyBytes $notFound
        continue
      }

      $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
      $contentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
      $bytes = [System.IO.File]::ReadAllBytes($fullPath)
      Send-HttpResponse -Stream $stream -StatusCode 200 -StatusText "OK" -ContentType $contentType -BodyBytes $bytes
    } finally {
      $client.Close()
    }
  }
} finally {
  $listener.Stop()
}
