@echo off
rem Bấm đúp file này: chạy server và mở http://localhost:5173 trên trình duyệt.
cd /d "%~dp0.."
call npm run dev
pause
