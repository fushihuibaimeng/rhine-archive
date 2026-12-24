@echo off
chcp 65001 >nul
cd /d "%~dp0"
title RHINE LAB - 前端预览

echo.
echo    RHINE LAB - 前端预览（不需要后端、不需要数据库）
echo    ================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [错误] 没有找到 Node.js，请先安装：https://nodejs.org/
  pause
  exit /b 1
)

if not exist node_modules (
  echo   首次运行，安装依赖（约 1 分钟）...
  call npm install --registry=https://registry.npmmirror.com
  if errorlevel 1 (
    echo   [错误] 依赖安装失败，请检查网络
    pause
    exit /b 1
  )
)

echo   启动前端 :5181
start "rhine-preview" cmd /k "npm run dev"

echo   等待编译完成（最多 90 秒）...
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 180;$i++){ try{ $c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',5181); $c.Close(); $ok=$true; break } catch { Start-Sleep -Milliseconds 500 } }; if(-not $ok){ exit 1 }"
if errorlevel 1 (
  echo   [警告] 前端没有在 90 秒内就绪，请看那个黑窗口里的报错
  pause
  exit /b 1
)

start "" "http://127.0.0.1:5181/?mock=1"

echo.
echo   ================================================
echo    已打开 http://127.0.0.1:5181/?mock=1
echo.
echo    纯前端预览：数据在内存里，增删改不会保存。
echo    要看真实登录、权限与审批，请用「启动终端.cmd」。
echo.
echo    关闭那个黑窗口即可停止。
echo   ================================================
echo.
pause
