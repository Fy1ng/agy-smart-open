param(
  [switch]$PurgeData
)
$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$argsList = @((Join-Path $scriptDir 'scripts\uninstall.mjs'))
if ($PurgeData) { $argsList += '--purge-data' }
node @argsList
