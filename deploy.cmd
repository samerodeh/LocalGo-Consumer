@echo off
rem Publishes LocalGO: backend (Render deploys it from main), then both Android apps on Expo.
setlocal
cd /d "%~dp0"

echo.
echo [1/4] Customer app and backend: pushing to GitHub
git push origin HEAD:main || goto failed

echo.
echo [2/4] Driver app: pushing to GitHub
pushd ..\LocalGo-driver || goto failed
git push origin main || goto failed

echo.
echo [3/4] Building the driver app on Expo
call npx --yes eas-cli@latest whoami || call npx --yes eas-cli@latest login || goto failed
call npx --yes eas-cli@latest build --platform android --profile preview --no-wait || goto failed
popd

echo.
echo [4/4] Building the customer app on Expo
call npx --yes eas-cli@latest build --platform android --profile preview --no-wait || goto failed

echo.
echo Done. Render is updating the backend. Expo prints an install link for each app above.
pause
exit /b 0

:failed
echo.
echo Stopped. Nothing after this step ran. The message above says why.
pause
exit /b 1
