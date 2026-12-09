param([string]$EnvFile = '.env')

$ErrorActionPreference = 'Stop'
$repoRoot = $PSScriptRoot
Set-Location -LiteralPath $repoRoot
[System.IO.Directory]::CreateDirectory((Join-Path $repoRoot '.local-data')) | Out-Null
$setupLock = $null
try {
    $setupLock = [System.IO.File]::Open((Join-Path $repoRoot '.local-data/setup.lock'), [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    $dockerCommand = Get-Command docker -ErrorAction SilentlyContinue
    if ($dockerCommand) { $docker = $dockerCommand.Source }
    else {
        $docker = @(
            (Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/resources/bin/docker.exe'),
            (Join-Path $env:ProgramFiles 'Docker/Docker/resources/bin/docker.exe')
        ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    }
    if (-not $docker) { throw 'Install Docker Desktop first, then run setup again.' }
    & $docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Open Docker Desktop, wait for the engine to start, then run setup again.' }
    & $docker compose version | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Docker Compose is required. Update Docker Desktop.' }

    $envPath = [System.IO.Path]::GetFullPath((Join-Path $repoRoot $EnvFile))
    $required = @('CUSTOMER_DB_PASSWORD', 'AUTH_DB_PASSWORD', 'DEVICE_DB_PASSWORD', 'WARRANTY_DB_PASSWORD', 'TICKET_DB_PASSWORD', 'TECHNICIAN_DB_PASSWORD', 'PARTS_DB_PASSWORD', 'NOTIFICATION_DB_PASSWORD', 'JWT_SECRET', 'SERVICE_KEY', 'ADMIN_PASSWORD', 'RECEPTION_PASSWORD')
    if (-not (Test-Path -LiteralPath $envPath)) {
        [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($envPath)) | Out-Null
        $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try {
            $lines = foreach ($key in $required) {
                $bytes = New-Object byte[] 24
                $random.GetBytes($bytes)
                $key + '=' + [System.BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
            }
        } finally { $random.Dispose() }
        [System.IO.File]::WriteAllText($envPath, (($lines + 'QUOTE_RESPONSE_DAYS=7') -join "`n") + "`n", (New-Object System.Text.UTF8Encoding($false)))
        Write-Host 'Created local .env with new random passwords.'
    } else { Write-Host 'Kept existing environment file unchanged.' }

    $settings = @{}
    foreach ($line in [System.IO.File]::ReadAllLines($envPath)) {
        if ($line -match '^\s*([A-Z_][A-Z0-9_]*)\s*=(.*)$') { $settings[$matches[1]] = $matches[2].Trim().Trim('"').Trim("'") }
    }
    foreach ($key in $required) { if (-not $settings[$key]) { throw "Missing value for $key in the environment file. Existing configuration was not changed." } }
    if ($settings['JWT_SECRET'].Length -lt 32) { throw 'JWT_SECRET must contain at least 32 bytes.' }

    $composeArgs = @('compose', '--project-directory', $repoRoot, '--env-file', $envPath, '-f', (Join-Path $repoRoot 'docker-compose.yml'))
    $configJson = & $docker @composeArgs config --format json
    if ($LASTEXITCODE -ne 0) { throw 'Invalid Docker Compose configuration.' }
    $config = ($configJson -join "`n") | ConvertFrom-Json
    $composeArgs += @('-p', $config.name)
    $port = $config.services.frontend.ports[0].published
    Write-Host 'Building and starting services. The first run may take several minutes.'
    & $docker @composeArgs up --build -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'Startup failed. Check the Docker output above; existing volumes were kept.' }

    & $docker @composeArgs run --rm -T --no-deps --volume "${repoRoot}:/workspace" --workdir /workspace --entrypoint node -e API_BASE_URL=http://gateway:8080 auth-service scripts/refresh-data.mjs --setup-seed
    if ($LASTEXITCODE -ne 0) { throw 'Sample setup did not finish. Run setup again to continue; no cleanup or volume deletion was performed.' }
    Write-Host "Ready: http://localhost:$port"
    Write-Host 'Admin/reception passwords: your environment file. Sample staff/customer passwords: .local-data/accounts.json'
} finally {
    if ($setupLock) { $setupLock.Dispose() }
}
