# XK-Terminal 鸿蒙 NEXT 构建脚本
# 用法: .\scripts\build-harmony.ps1 [-Release]
# 前提:
#   1. 安装 DevEco Studio，确保 OHOS SDK 已下载
#   2. 设置 OHOS_SDK_HOME 指向 native SDK 根目录
#   3. rustup target add aarch64-unknown-linux-ohos

param(
    [switch]$Release
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Resolve-Path "$PSScriptRoot\.."
$HarmonyDir = "$ProjectRoot\apps\harmony"
$LibsDir = "$HarmonyDir\entry\libs\arm64-v8a"

$BuildFlag = if ($Release) { "--release" } else { $null }
$BuildProfile = if ($Release) { "release" } else { "debug" }

# 检查 OHOS SDK
if (-not $env:OHOS_SDK_HOME) {
    Write-Error "OHOS_SDK_HOME not set. Example: C:\Users\<you>\AppData\Local\OpenHarmony\Sdk\12\native"
    exit 1
}

$OhosSdkNative = $env:OHOS_SDK_HOME
if (-not (Test-Path "$OhosSdkNative\llvm\bin\clang.exe")) {
    Write-Error @"
OHOS SDK not found at: $OhosSdkNative
Please install DevEco Studio, download OHOS SDK, and set OHOS_SDK_HOME to the native SDK path.
"@
    exit 1
}

$env:PATH = "$OhosSdkNative\llvm\bin;$env:PATH"
$env:CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_LINKER = "$OhosSdkNative\llvm\bin\clang.exe"
$env:CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_RUSTFLAGS = "-C link-arg=--target=aarch64-linux-ohos -C link-arg=--sysroot=$OhosSdkNative\sysroot"
$env:CC_aarch64_unknown_linux_ohos = "$OhosSdkNative\llvm\bin\clang.exe"
$env:AR_aarch64_unknown_linux_ohos = "$OhosSdkNative\llvm\bin\llvm-ar.exe"

Write-Host "=== Building xk-napi for HarmonyOS NEXT ===" -ForegroundColor Cyan

# 构建 aarch64 (arm64-v8a)
Write-Host "[1/2] Building aarch64-unknown-linux-ohos..." -ForegroundColor Yellow
$args1 = @("build", "-p", "xk-napi", "--target", "aarch64-unknown-linux-ohos", "--lib")
if ($BuildFlag) { $args1 += $BuildFlag }
& cargo $args1
if ($LASTEXITCODE -ne 0) { Write-Error "aarch64-ohos build failed"; exit 1 }

# 复制 .so 到鸿蒙项目
Write-Host "[2/2] Copying .so to HarmonyOS project..." -ForegroundColor Yellow
$TargetDir = "$ProjectRoot\target"
$SoFile = "$TargetDir\aarch64-unknown-linux-ohos\$BuildProfile\libxk_napi.so"

if (-not (Test-Path $LibsDir)) {
    New-Item -ItemType Directory -Path $LibsDir -Force | Out-Null
}

Copy-Item $SoFile "$LibsDir\libxk_napi.so" -Force

Write-Host "=== HarmonyOS build complete ===" -ForegroundColor Green
Write-Host "  .so file: $LibsDir\libxk_napi.so"
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "  1. Open apps/harmony in DevEco Studio"
Write-Host "  2. Ensure entry/libs/arm64-v8a/libxk_napi.so is detected"
Write-Host "  3. Create NAPI type declarations in entry/src/main/ets/"
Write-Host "  4. Build and run on device/emulator"
