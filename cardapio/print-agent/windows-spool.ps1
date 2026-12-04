$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$input64 = [Console]::In.ReadToEnd().Trim()
$ticket = ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($input64))) | ConvertFrom-Json
$doc = [Drawing.Printing.PrintDocument]::new()
try {
  $doc.PrinterSettings.PrinterName = $ticket.queue
  if (-not $doc.PrinterSettings.IsValid) { throw 'Fila indisponivel.' }
  if ($ticket.probe) { [Console]::WriteLine('SPOOL_OK'); return }
  $doc.PrintController = [Drawing.Printing.StandardPrintController]::new()
  $doc.DocumentName = $ticket.title
  $doc.DefaultPageSettings.Margins = [Drawing.Printing.Margins]::new(8,8,8,8)
  $width = [int][Math]::Round([double]$ticket.width * 100 / 25.4)
  $chars = if ($ticket.width -eq 58) { 32 } else { 42 }
  $pointSize = [float](($width - 24) * 72 / (100 * 0.61 * $chars))
  $normal = [Drawing.Font]::new('Consolas',$pointSize,[Drawing.FontStyle]::Regular)
  $bold = [Drawing.Font]::new('Consolas',$pointSize,[Drawing.FontStyle]::Bold)
  $large = [Drawing.Font]::new('Consolas',($pointSize*2),[Drawing.FontStyle]::Bold)
  $logo = if ($ticket.logo) { [Drawing.Image]::FromFile([string]$ticket.logo) } else { $null }
  $script:rowIndex = 0
  $script:logoPrinted = $false
  $height = [Math]::Min(1100,[Math]::Max(220,($ticket.rows.Count+4)*[Math]::Ceiling($pointSize*2.2)+90))
  $doc.DefaultPageSettings.PaperSize = [Drawing.Printing.PaperSize]::new('Comanda',$width,$height)
  $doc.add_PrintPage({
    param($sender,$page)
    $bounds = $page.MarginBounds
    $y = [float]$bounds.Top
    if ($logo -and -not $script:logoPrinted) {
      $page.Graphics.DrawImage($logo,[float]($bounds.Left+($bounds.Width-52)/2),$y,52,52)
      $y += 55
      $script:logoPrinted = $true
    }
    while ($script:rowIndex -lt $ticket.rows.Count) {
      $row = $ticket.rows[$script:rowIndex]
      $font = if ($row.large) { $large } elseif ($row.bold) { $bold } else { $normal }
      $lineHeight = $page.Graphics.MeasureString('Ag',$font).Height + 1
      if (($y+$lineHeight) -gt $bounds.Bottom -and $y -gt $bounds.Top) { $page.HasMorePages = $true; return }
      $left = [float]$bounds.Left
      if ($row.center) { $left += [Math]::Max(0,($bounds.Width-$page.Graphics.MeasureString($row.text,$font).Width)/2) }
      $page.Graphics.DrawString([string]$row.text,$font,[Drawing.Brushes]::Black,$left,$y)
      $y += $lineHeight
      $script:rowIndex++
    }
    $page.HasMorePages = $false
  })
  [Console]::WriteLine('SPOOL_STARTED')
  $doc.Print()
  [Console]::WriteLine('SPOOL_OK')
} catch {
  [Console]::Error.WriteLine('Falha de acesso ao driver ou ao spooler.')
  exit 1
} finally {
  if ($logo) { $logo.Dispose() }
  if ($normal) { $normal.Dispose(); $bold.Dispose(); $large.Dispose() }
  $doc.Dispose()
}

