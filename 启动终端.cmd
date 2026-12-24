@echo off
chcp 65001 >nul
cd /d "%~dp0"
title RHINE LAB - ANALYSIS OS

echo.
echo    RHINE LAB - ANALYSIS OS
echo    ================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [错误] 没有找到 Node.js，请先安装 22 或更高版本：https://nodejs.org/
  pause
  exit /b 1
)

if not exist node_modules (
  echo   [1/3] 首次运行，安装依赖（约 1 分钟）...
  call npm install --registry=https://registry.npmmirror.com
  if errorlevel 1 (
    echo   [错误] 依赖安装失败，请检查网络
    pause
    exit /b 1
  )
) else (
  echo   [1/3] 依赖已就绪
)

echo   [2/3] 启动档案接口 :3200
start "archive-api" cmd /k "node server/index.mjs"

powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 60;$i++){ try{ $c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',3200); $c.Close(); $ok=$true; break } catch { Start-Sleep -Milliseconds 500 } }; if(-not $ok){ exit 1 }"
if errorlevel 1 (
  echo   [警告] 档案接口没有起来，请看 archive-api 窗口的报错
  pause
  exit /b 1
)

echo   [3/3] 启动前端 :5181
start "vite" cmd /k "npm run dev"

echo   等待编译完成（最多 90 秒）...
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 180;$i++){ try{ $c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',5181); $c.Close(); $ok=$true; break } catch { Start-Sleep -Milliseconds 500 } }; if(-not $ok){ exit 1 }"
if errorlevel 1 (
  echo   [警告] 前端没有在 90 秒内就绪，请看 vite 窗口的报错
  pause
  exit /b 1
)

start "" "http://127.0.0.1:5181/"

echo.
echo   ================================================
echo    已打开 http://127.0.0.1:5181/
echo.
echo    账号        密码          密级
echo    joyce       rhine123      管理员 / 全部 120 条
echo    observer    observe123    内部   / 106 条
echo    guest       guest123      公开   / 80 条
echo.
echo    关闭那两个黑窗口即可停止服务。
echo   ================================================
echo.
pause
