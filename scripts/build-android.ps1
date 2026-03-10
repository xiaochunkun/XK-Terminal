# XK-Terminal Android 构建脚本
# 用法: .\scripts\build-android.ps1 [-Release]
# 前提:
#   1. 安装 Android NDK，设置 ANDROID_NDK_HOME 环境变量
#   2. rustup target add aarch64-linux-android x86_64-linux-android
#   3. 将 NDK toolchain/bin 加入 PATH

param(
    [switch]$Release
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Resolve-Path "$PSScriptRoot\.."

$BridgeDir = "$ProjectRoot\apps\android\xk-bridge"
$JniLibsDir = "$BridgeDir\src\main\jniLibs"
$KotlinDir = "$BridgeDir\src\main\kotlin"

$BuildFlag = if ($Release) { "--release" } else { $null }
$BuildProfile = if ($Release) { "release" } else { "debug" }

# 检查 NDK 环境
if (-not $env:ANDROID_NDK_HOME) {
    Write-Error "ANDROID_NDK_HOME not set. Install Android NDK first."
    exit 1
}

$NdkBin = "$env:ANDROID_NDK_HOME\toolchains\llvm\prebuilt\windows-x86_64\bin"
if (-not (Test-Path $NdkBin)) {
    Write-Error "NDK toolchain not found at $NdkBin"
    exit 1
}
$env:PATH = "$NdkBin;$env:PATH"
$env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = "$NdkBin\aarch64-linux-android26-clang.cmd"
$env:CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER = "$NdkBin\x86_64-linux-android26-clang.cmd"
$env:CC_aarch64_linux_android = $env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER
$env:AR_aarch64_linux_android = "$NdkBin\llvm-ar.exe"
$env:CC_x86_64_linux_android = $env:CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER
$env:AR_x86_64_linux_android = "$NdkBin\llvm-ar.exe"

Write-Host "=== Building xk-core for Android ===" -ForegroundColor Cyan

# 构建 aarch64 (arm64-v8a)
Write-Host "[1/4] Building aarch64-linux-android..." -ForegroundColor Yellow
$args1 = @("build", "-p", "xk-core", "--features", "uniffi", "--target", "aarch64-linux-android", "--lib")
if ($BuildFlag) { $args1 += $BuildFlag }
& cargo $args1
if ($LASTEXITCODE -ne 0) { Write-Error "aarch64 build failed"; exit 1 }

# 构建 x86_64
Write-Host "[2/4] Building x86_64-linux-android..." -ForegroundColor Yellow
$args2 = @("build", "-p", "xk-core", "--features", "uniffi", "--target", "x86_64-linux-android", "--lib")
if ($BuildFlag) { $args2 += $BuildFlag }
& cargo $args2
if ($LASTEXITCODE -ne 0) { Write-Error "x86_64 build failed"; exit 1 }

# 复制 .so 到 jniLibs
Write-Host "[3/4] Copying .so files..." -ForegroundColor Yellow
$TargetDir = "$ProjectRoot\target"

Copy-Item "$TargetDir\aarch64-linux-android\$BuildProfile\libxk_core.so" `
    "$JniLibsDir\arm64-v8a\libxk_core.so" -Force
Copy-Item "$TargetDir\x86_64-linux-android\$BuildProfile\libxk_core.so" `
    "$JniLibsDir\x86_64\libxk_core.so" -Force

# 生成 UniFFI Kotlin 绑定
Write-Host "[4/4] Generating UniFFI Kotlin bindings..." -ForegroundColor Yellow
$LibPath = "$TargetDir\aarch64-linux-android\$BuildProfile\libxk_core.so"
& cargo run -p uniffi-bindgen -- generate `
    --library $LibPath `
    --language kotlin `
    --out-dir $KotlinDir
if ($LASTEXITCODE -ne 0) {
    Write-Host "UniFFI bindgen failed, trying with uniffi-bindgen-cli..." -ForegroundColor Yellow
    & uniffi-bindgen generate `
        --library $LibPath `
        --language kotlin `
        --out-dir $KotlinDir
    if ($LASTEXITCODE -ne 0) { Write-Error "UniFFI binding generation failed"; exit 1 }
}

Write-Host "=== Android build complete ===" -ForegroundColor Green
Write-Host "  .so files: $JniLibsDir"
Write-Host "  Kotlin bindings: $KotlinDir"
