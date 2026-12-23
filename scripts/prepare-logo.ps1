Add-Type -AssemblyName System.Drawing

$srcPath = $args[0]
$outDir = "C:\Users\sofia\CoPark\assets"
$webDir = "C:\Users\sofia\CoPark\web\public"
New-Item -ItemType Directory -Force -Path $outDir, $webDir | Out-Null

$src = [System.Drawing.Bitmap]::FromFile($srcPath)
$w = $src.Width
$h = $src.Height
$work = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)

$minX = $w; $minY = $h; $maxX = -1; $maxY = -1
$threshold = 150.0

for ($y = 0; $y -lt $h; $y++) {
  for ($x = 0; $x -lt $w; $x++) {
    $p = $src.GetPixel($x, $y)
    $luma = 0.299 * $p.R + 0.587 * $p.G + 0.114 * $p.B
    if ($luma -ge $threshold) {
      $work.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(0, 0, 0, 0))
    } else {
      $alpha = [int][Math]::Min(255, [Math]::Round(255.0 * (1.0 - $luma / $threshold)))
      $work.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($alpha, 0, 0, 0))
      if ($alpha -gt 24) {
        if ($x -lt $minX) { $minX = $x }
        if ($y -lt $minY) { $minY = $y }
        if ($x -gt $maxX) { $maxX = $x }
        if ($y -gt $maxY) { $maxY = $y }
      }
    }
  }
}

$pad = 12
$minX = [Math]::Max(0, $minX - $pad)
$minY = [Math]::Max(0, $minY - $pad)
$maxX = [Math]::Min($w - 1, $maxX + $pad)
$maxY = [Math]::Min($h - 1, $maxY + $pad)
$cw = $maxX - $minX + 1
$ch = $maxY - $minY + 1
Write-Output "crop=$minX,$minY ${cw}x${ch}"

function Copy-Crop([System.Drawing.Bitmap]$from, [int]$x, [int]$y, [int]$width, [int]$height) {
  $dest = New-Object System.Drawing.Bitmap $width, $height, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($dest)
  $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
  $g.DrawImage($from, (New-Object System.Drawing.Rectangle 0, 0, $width, $height), $x, $y, $width, $height, [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  return $dest
}

function Recolor-Ink([System.Drawing.Bitmap]$from, [int]$r, [int]$g, [int]$b) {
  $dest = New-Object System.Drawing.Bitmap $from.Width, $from.Height, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  for ($yy = 0; $yy -lt $from.Height; $yy++) {
    for ($xx = 0; $xx -lt $from.Width; $xx++) {
      $p = $from.GetPixel($xx, $yy)
      $dest.SetPixel($xx, $yy, [System.Drawing.Color]::FromArgb($p.A, $r, $g, $b))
    }
  }
  return $dest
}

function Save-Png([System.Drawing.Bitmap]$img, [string]$path) {
  $img.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output "wrote $path $($img.Width)x$($img.Height)"
}

$wordmark = Copy-Crop $work $minX $minY $cw $ch
$cream = Recolor-Ink $wordmark 244 239 230
$greenInk = Recolor-Ink $wordmark 15 61 46

Save-Png $wordmark (Join-Path $outDir "logo.png")
Save-Png $cream (Join-Path $outDir "logo-cream.png")
Save-Png $greenInk (Join-Path $outDir "logo-green.png")
Copy-Item (Join-Path $outDir "logo.png") (Join-Path $webDir "logo.png") -Force
Copy-Item (Join-Path $outDir "logo-cream.png") (Join-Path $webDir "logo-cream.png") -Force
Copy-Item (Join-Path $outDir "logo-green.png") (Join-Path $webDir "logo-green.png") -Force

$col = New-Object int[] $cw
for ($x = 0; $x -lt $cw; $x++) {
  $count = 0
  for ($y = 0; $y -lt $ch; $y++) {
    if ($wordmark.GetPixel($x, $y).A -gt 24) { $count++ }
  }
  $col[$x] = $count
}
$segments = @()
$in = $false
$start = 0
for ($x = 0; $x -lt $cw; $x++) {
  if (-not $in -and $col[$x] -gt 4) { $in = $true; $start = $x }
  elseif ($in -and $col[$x] -le 4) {
    $segments += , @($start, ($x - 1))
    $in = $false
  }
}
if ($in) { $segments += , @($start, ($cw - 1)) }
Write-Output ("segments=" + (($segments | ForEach-Object { "$($_[0])-$($_[1])" }) -join ", "))

$markSeg = $segments | Where-Object { ($_[1] - $_[0]) -gt 12 } | Select-Object -First 1
if (-not $markSeg) { $markSeg = $segments[0] }
$mx0 = [Math]::Max(0, $markSeg[0] - 8)
$mx1 = [Math]::Min($cw - 1, $markSeg[1] + 8)
$mark = Copy-Crop $wordmark $mx0 0 ($mx1 - $mx0 + 1) $ch
$markCream = Recolor-Ink $mark 244 239 230
Save-Png $markCream (Join-Path $outDir "logo-mark.png")

function Fit-OnSquare([System.Drawing.Bitmap]$fg, [int]$size, [int]$br, [int]$bg, [int]$bb, [double]$scale) {
  $dest = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $gfx = [System.Drawing.Graphics]::FromImage($dest)
  $gfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gfx.Clear([System.Drawing.Color]::FromArgb(255, $br, $bg, $bb))
  $maxW = [int]($size * $scale)
  $maxH = [int]($size * $scale)
  $ratio = [Math]::Min($maxW / $fg.Width, $maxH / $fg.Height)
  $dw = [int]($fg.Width * $ratio)
  $dh = [int]($fg.Height * $ratio)
  $dx = [int](($size - $dw) / 2)
  $dy = [int](($size - $dh) / 2)
  $gfx.DrawImage($fg, $dx, $dy, $dw, $dh)
  $gfx.Dispose()
  return $dest
}

$icon = Fit-OnSquare $markCream 1024 15 61 46 0.72
Save-Png $icon (Join-Path $outDir "icon.png")
Save-Png $icon (Join-Path $outDir "adaptive-icon.png")

$splash = Fit-OnSquare $cream 1024 15 61 46 0.82
Save-Png $splash (Join-Path $outDir "splash-icon.png")

$favicon = Fit-OnSquare $markCream 64 15 61 46 0.78
Save-Png $favicon (Join-Path $webDir "favicon.png")
Save-Png $favicon (Join-Path $outDir "favicon.png")

$src.Dispose()
$work.Dispose()
$wordmark.Dispose()
$cream.Dispose()
$greenInk.Dispose()
$mark.Dispose()
$markCream.Dispose()
$icon.Dispose()
$splash.Dispose()
$favicon.Dispose()
