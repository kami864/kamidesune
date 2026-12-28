param(
  [Parameter(Mandatory = $true)][string]$InputFile,
  [Parameter(Mandatory = $true)][string]$OutputFile
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$payload = Get-Content -LiteralPath $InputFile -Raw -Encoding UTF8 | ConvertFrom-Json
$tempDir = Join-Path ([IO.Path]::GetTempPath()) ('tilian-formula-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
$results = New-Object System.Collections.Generic.List[object]
$index = 0

try {
  foreach ($item in @($payload.items)) {
    $sourcePath = ''
    $bitmap = $null
    $graphics = $null
    $stream = $null
    try {
      $bytes = [Convert]::FromBase64String([string]$item.base64)
      $extension = if ([string]$item.mime -eq 'image/x-emf') { '.emf' } else { '.wmf' }
      $sourcePath = Join-Path $tempDir ('formula-' + $index + $extension)
      [IO.File]::WriteAllBytes($sourcePath, $bytes)

      $image = [System.Drawing.Image]::FromFile($sourcePath)
      try {
        $width = [double]$item.width
        $height = [double]$item.height
        if ([double]::IsNaN($width) -or [double]::IsInfinity($width) -or $width -le 0) { $width = [Math]::Max(24, $image.Width / 12) }
        if ([double]::IsNaN($height) -or [double]::IsInfinity($height) -or $height -le 0) { $height = [Math]::Max(12, $image.Height / 12) }
        $width = [Math]::Max(4, [Math]::Min(1200, $width))
        $height = [Math]::Max(4, [Math]::Min(1200, $height))

        # Render vector formulas at 2-3x their displayed size for a clear result without bloating local storage.
        $density = if ($width -le 80) { 3 } else { 2 }
        $pixelWidth = [Math]::Max(1, [int][Math]::Round($width * $density))
        $pixelHeight = [Math]::Max(1, [int][Math]::Round($height * $density))
        $maxDimension = 1800
        if ($pixelWidth -gt $maxDimension -or $pixelHeight -gt $maxDimension) {
          $scale = [Math]::Min($maxDimension / $pixelWidth, $maxDimension / $pixelHeight)
          $pixelWidth = [Math]::Max(1, [int][Math]::Floor($pixelWidth * $scale))
          $pixelHeight = [Math]::Max(1, [int][Math]::Floor($pixelHeight * $scale))
        }

        $bitmap = New-Object System.Drawing.Bitmap($pixelWidth, $pixelHeight, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        $graphics.Clear([System.Drawing.Color]::Transparent)
        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
        $graphics.DrawImage($image, [System.Drawing.Rectangle]::new(0, 0, $pixelWidth, $pixelHeight))

        $stream = New-Object System.IO.MemoryStream
        $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
        $pngBytes = $stream.ToArray()
        $base64 = [Convert]::ToBase64String($pngBytes)
        $results.Add([pscustomobject]@{
          id           = $item.id
          ok           = $true
          dataUrl      = 'data:image/png;base64,' + $base64
          width        = [Math]::Round($width, 2)
          height       = [Math]::Round($height, 2)
          pixelWidth   = $pixelWidth
          pixelHeight  = $pixelHeight
        })
      } finally {
        $image.Dispose()
      }
    } catch {
      $results.Add([pscustomobject]@{
        id    = $item.id
        ok    = $false
        error = [string]$_.Exception.Message
      })
    } finally {
      if ($stream) { $stream.Dispose() }
      if ($graphics) { $graphics.Dispose() }
      if ($bitmap) { $bitmap.Dispose() }
      if ($sourcePath -and (Test-Path -LiteralPath $sourcePath)) {
        Remove-Item -LiteralPath $sourcePath -Force -ErrorAction SilentlyContinue
      }
    }
    $index += 1
  }
} finally {
  if (Test-Path -LiteralPath $tempDir) {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$output = [pscustomobject]@{
  ok    = $true
  items = $results.ToArray()
}
$json = $output | ConvertTo-Json -Depth 6 -Compress
[IO.File]::WriteAllText($OutputFile, $json, [Text.UTF8Encoding]::new($false))
