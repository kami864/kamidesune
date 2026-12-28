@echo off
chcp 65001 >nul
title 题炼 - 本地刷题工作台
cd /d "%~dp0"

rem ============================================================
rem 题炼本地版启动脚本
rem 用法：将本文件与完整的题炼文件放在同一文件夹，双击运行。
rem 如果双击只打开了记事本，说明这台电脑把 .bat 关联到了编辑器：
rem   方法一：右键本文件 -> 打开方式 -> 命令提示符；
rem   方法二：在本文件夹的资源管理器地址栏输入 cmd 并回车，
rem           然后运行：启动题炼.bat
rem   方法三：在文件夹中打开终端，运行：node server.mjs
rem 注意：单独复制本文件无效，它需要同目录下的 server.mjs、index.html 等文件。
rem AI 代理、旧版 .doc 解析和手机同步需要 Node.js 18 或更高版本。
rem ============================================================

rem 检查 Node.js；没有 Node.js 时退化为直接打开静态页面
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [提示] 未检测到 Node.js。
  echo  将直接用浏览器打开页面；AI 出题功能需要 Node.js 18 或更高版本，
  echo  安装后请重新运行本脚本。
  echo.
  start "" "%~dp0index.html"
  pause
  exit /b 0
)

rem 启动题炼本地服务；保持此窗口开启，关闭窗口即停止服务
node server.mjs
if errorlevel 1 (
  echo.
  echo  服务异常退出，请查看上面的提示。
  pause
)
