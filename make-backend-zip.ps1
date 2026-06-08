Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = "C:\Users\ADY\Desktop\companion-tool\backend"
$zipPath = "C:\Users\ADY\Desktop\clipmoney-backend.zip"
$oneDrive = Join-Path $env:USERPROFILE "OneDrive\Desktop\clipmoney-backend.zip"

if (Test-Path $zipPath) { [System.IO.File]::Delete($zipPath) }

$backslash = [char]92
$forward   = [char]47

# Exclude these (secrets, deps, local db, vcs)
$excludeDirs  = @("node_modules", ".git")
$excludeFiles = @(".env", "companion.db", "companion.db-journal")

$fs = [System.IO.File]::Open($zipPath, [System.IO.FileMode]::Create)
$archive = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)

$files = Get-ChildItem -Path $root -Recurse -File -Force
foreach ($f in $files) {
    $rel = $f.FullName.Substring($root.Length + 1).Replace($backslash, $forward)
    $skip = $false
    foreach ($d in $excludeDirs)  { if ($rel.StartsWith($d + "/")) { $skip = $true } }
    foreach ($x in $excludeFiles) { if ($rel -eq $x) { $skip = $true } }
    if ($skip) { continue }
    $entry = $archive.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
    $es = $entry.Open()
    $in = [System.IO.File]::OpenRead($f.FullName)
    $in.CopyTo($es)
    $in.Close()
    $es.Close()
    Write-Output ("added: " + $rel)
}
$archive.Dispose()
$fs.Close()

Write-Output "=== entries in zip ==="
$z = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$z.Entries | ForEach-Object { $_.FullName }
$z.Dispose()

Copy-Item $zipPath $oneDrive -Force
Write-Output ("Copied to: " + $oneDrive)
