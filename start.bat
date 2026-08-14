@echo off
:: SalaryPet - Launch script
:: Unset problematic env vars and start Electron
set "NODE_OPTIONS="
set "ELECTRON_RUN_AS_NODE="
cd /d "%~dp0"
"node_modules\electron\dist\electron.exe" .
