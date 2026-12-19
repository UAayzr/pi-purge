@echo off
setlocal
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul
if errorlevel 1 (
  echo vcvars64.bat not found
  exit /b 1
)
cl /nologo /std:c++17 /EHsc /O2 /W3 /utf-8 keylog.cpp /link user32.lib
exit /b %errorlevel%
