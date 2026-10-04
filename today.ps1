# WORKLOG.md 맨 위 항목의 "다음에 할 것" 을 작은 창으로 띄운다.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
# 고DPI 화면에서 흐리지 않게 직접 배율을 맞춘다
Add-Type -Name Dpi -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
[W.Dpi]::SetProcessDPIAware() | Out-Null
$k = [Drawing.Graphics]::FromHwnd([IntPtr]::Zero).DpiX / 96
function px([double]$v) { [int]($v * $k) }

$worklog = Join-Path $PSScriptRoot '..\WORKLOG.md'

# --- 읽기 --------------------------------------------------------------
$date  = $null
$items = @()
if (Test-Path $worklog) {
    $lines   = Get-Content $worklog -Encoding UTF8
    $inEntry = $false
    $inTodo  = $false
    foreach ($line in $lines) {
        if ($line -match '^## (\d{4}-\d{2}-\d{2}.*)') {
            if ($inEntry) { break }          # 두 번째 항목에 닿으면 끝
            $inEntry = $true
            $date = $Matches[1].Trim()
            continue
        }
        if (-not $inEntry) { continue }
        if ($line -match '^###') { $inTodo = ($line -match '^### 다음에 할 것'); continue }
        if ($line -match '^---') { break }
        if ($inTodo) { $items += $line }
    }
}

while ($items.Count -and -not $items[-1].Trim()) { $items = $items[0..($items.Count - 2)] }

if (-not $date) {
    $header = 'WORKLOG.md 를 찾지 못했습니다'
    $items  = @($worklog)
} else {
    $days = ((Get-Date).Date - [datetime]$date.Substring(0, 10)).Days
    $ago  = if ($days -eq 0) { '오늘' } elseif ($days -eq 1) { '어제' } else { "$($days)일 전" }
    $header = "다음에 할 것  ·  $date 기록 ($ago)"
    if (-not $items.Count) { $items = @('(비어 있음)') }
}

# --- 창 ----------------------------------------------------------------
$bg     = [Drawing.Color]::FromArgb(32, 33, 36)
$fg     = [Drawing.Color]::FromArgb(232, 234, 237)
$dim    = [Drawing.Color]::FromArgb(154, 160, 166)
$accent = if ($date -and $days -ge 7) { [Drawing.Color]::FromArgb(242, 139, 130) } else { $dim }

$font     = New-Object Drawing.Font('맑은 고딕', 10.5)
$bold     = New-Object Drawing.Font('맑은 고딕', 10.5, [Drawing.FontStyle]::Bold)
$codeFont = New-Object Drawing.Font('Consolas', 10)

$width = px 520
$form = New-Object Windows.Forms.Form
$form.Text            = '오늘 할 일'
$form.FormBorderStyle = 'FixedToolWindow'
$form.StartPosition   = 'Manual'
$form.BackColor       = $bg
$form.KeyPreview      = $true
$form.TopMost         = $true
$form.ShowInTaskbar   = $true

$title = New-Object Windows.Forms.Label
$title.Text      = $header
$title.ForeColor = $accent
$title.Font      = New-Object Drawing.Font('맑은 고딕', 9)
$title.AutoSize  = $true
$title.Location  = New-Object Drawing.Point((px 16), (px 12))
$form.Controls.Add($title)

$box = New-Object Windows.Forms.RichTextBox
$box.ReadOnly    = $true
$box.BorderStyle = 'None'
$box.BackColor   = $bg
$box.ForeColor   = $fg
$box.Font        = $font
$box.ScrollBars  = 'Vertical'
$box.DetectUrls  = $false
$box.Location    = New-Object Drawing.Point((px 16), (px 40))
$box.Width       = $width - (px 32)
$box.Height      = 100
$form.Controls.Add($box)
$null = $box.Handle   # 높이 계산(GetPositionFromCharIndex)에 핸들이 필요하다

# **굵게** 와 `코드` 만 해석한다
function Add-Run([string]$text, $runFont) {
    $box.SelectionStart  = $box.TextLength
    $box.SelectionLength = 0
    $box.SelectionFont   = $runFont
    $box.SelectionColor  = $fg
    $box.AppendText($text)
}
$first = $true
foreach ($line in $items) {
    if (-not $first) { Add-Run "`n" $font }
    $first = $false
    $line = $line -replace '^(\s*)- ', '$1• '
    $isBold = $false
    foreach ($part in ($line -split '\*\*')) {
        $isCode = $false
        foreach ($seg in ($part -split '`')) {
            if ($seg) {
                $f = if ($isCode) { $codeFont } elseif ($isBold) { $bold } else { $font }
                Add-Run $seg $f
            }
            $isCode = -not $isCode
        }
        $isBold = -not $isBold
    }
}

# 내용 높이에 맞춰 창 크기를 정하고 오른쪽 위에 둔다
$area   = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$maxH   = [int]($area.Height * 0.7)
$box.SelectionStart = 0; $box.ScrollToCaret()     # 맨 위 기준으로 재야 한다
$last   = $box.GetPositionFromCharIndex([Math]::Max(0, $box.TextLength - 1)).Y
$textH  = $last + $box.Font.Height * 2
$boxH   = [Math]::Min($textH, $maxH - (px 60))
$box.Height = $boxH
$form.ClientSize = New-Object Drawing.Size($width, ($boxH + (px 56)))
$form.Location   = New-Object Drawing.Point(($area.Right - $form.Width - (px 16)), ($area.Top + (px 16)))

$close = { $form.Close() }
$form.Add_KeyDown({ if ($_.KeyCode -eq 'Escape') { $form.Close() } })
$form.Add_DoubleClick($close)
$box.Add_DoubleClick($close)
$title.Add_DoubleClick($close)
# 처음엔 맨 앞에 띄우고, 다른 창을 누르면 뒤로 물러나게 한다
$form.Add_Shown({ $form.Activate(); $form.ActiveControl = $title; $form.TopMost = $false })

[Windows.Forms.Application]::Run($form)
