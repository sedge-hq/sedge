# Public account information only. The signing key stays in Artifact Signing.
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_REF -ne 'refs/heads/main') {
    throw 'Windows signing is only for releases from main.'
}
foreach ($value in @($env:SEDGE_WINDOWS_PUBLISHER, $env:SEDGE_SIGNING_ACCOUNT, $env:SEDGE_SIGNING_PROFILE)) {
    if ([string]::IsNullOrWhiteSpace($value)) { throw 'Missing Windows publisher, account or profile.' }
}
if ($env:SEDGE_SIGNING_ENDPOINT -notmatch '^https://[a-z0-9-]+\.codesigning\.azure\.net/?$') {
    throw 'An Azure Artifact Signing endpoint is required.'
}
$tools = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
$signTool = Get-ChildItem -Path "$tools\10.*\x64\signtool.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending |
    Select-Object -First 1
if (!$signTool) { throw 'Install the Windows SDK with x64 SignTool.' }

$version = '1.0.151'
$hash = '35375a4bc4e1102da729fc3d8d9925f774c3baae6b8b7ff6398d948ca9ab0d8a'
$dir = Join-Path $env:RUNNER_TEMP 'artifact-signing'
$url = "https://api.nuget.org/v3-flatcontainer/microsoft.artifactsigning.client/$version/microsoft.artifactsigning.client.$version.nupkg"
Invoke-WebRequest -Uri $url -OutFile "$dir.zip"
if ((Get-FileHash -Algorithm SHA256 -LiteralPath "$dir.zip").Hash -ne $hash) {
    throw 'Unexpected Artifact Signing package hash.'
}
Expand-Archive -LiteralPath "$dir.zip" -DestinationPath $dir
$lib = Join-Path $dir 'bin\x64\Azure.CodeSigning.Dlib.dll'
if (!(Test-Path -LiteralPath $lib)) { throw 'Missing x64 signing library.' }
$metadata = Join-Path $dir 'metadata.json'
@{
    Endpoint = $env:SEDGE_SIGNING_ENDPOINT
    CodeSigningAccountName = $env:SEDGE_SIGNING_ACCOUNT
    CertificateProfileName = $env:SEDGE_SIGNING_PROFILE
    CorrelationId = "$env:GITHUB_RUN_ID-$env:GITHUB_RUN_ATTEMPT"
    ExcludeCredentials = @(
        'EnvironmentCredential', 'ManagedIdentityCredential', 'WorkloadIdentityCredential',
        'SharedTokenCacheCredential', 'VisualStudioCredential', 'VisualStudioCodeCredential',
        'AzurePowerShellCredential', 'AzureDeveloperCliCredential', 'InteractiveBrowserCredential'
    )
} | ConvertTo-Json | Set-Content -LiteralPath $metadata -Encoding utf8
@(
    "SEDGE_SIGNTOOL=$($signTool.FullName)"
    "SEDGE_SIGNING_DLIB=$lib"
    "SEDGE_SIGNING_METADATA=$metadata"
    "SEDGE_WINDOWS_PUBLISHER=$env:SEDGE_WINDOWS_PUBLISHER"
) | Out-File -LiteralPath $env:GITHUB_ENV -Encoding utf8 -Append
