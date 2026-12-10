#ifndef AppRelease
  #error Build with npm run setup:windows
#endif
[Setup]
AppId=Soldatoff.Ranalizator.Universal
AppName=Ранализатор
AppVersion={#AppRelease}
DefaultDirName={localappdata}\Programs\Ranalizator-Universal
DefaultGroupName=Ранализатор
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
DisableDirPage=yes
DirExistsWarning=no
DisableWelcomePage=yes
DisableReadyPage=no
DisableFinishedPage=yes
ArchitecturesAllowed=x86os or x64os
MinVersion=6.2
OutputDir=..\release
OutputBaseFilename=Ranalizator-Setup-{#AppRelease}
Compression=lzma2/fast
SolidCompression=no
CloseApplications=yes
RestartApplications=no
SetupIconFile=Ranalizator.ico
UninstallDisplayIcon={app}\Ranalizator.ico
WizardStyle=modern

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"

[Files]
Source: "Ranalizator.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\.ran-build\legacy-ia32\*"; DestDir: "{app}"; OnlyBelowVersion: 10.0.17763; Check: not IsWin64; Flags: recursesubdirs ignoreversion
Source: "..\.ran-build\legacy-x64\*"; DestDir: "{app}"; OnlyBelowVersion: 10.0.17763; Check: IsWin64; Flags: recursesubdirs ignoreversion
Source: "..\.ran-build\modern-ia32\*"; DestDir: "{app}"; MinVersion: 10.0.17763; Check: not IsWin64; Flags: recursesubdirs ignoreversion
Source: "..\.ran-build\modern-x64\*"; DestDir: "{app}"; MinVersion: 10.0.17763; Check: IsWin64; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{userprograms}\Ранализатор"; Filename: "{app}\Ranalizator.exe"; IconFilename: "{app}\Ranalizator.ico"
Name: "{userdesktop}\Ранализатор"; Filename: "{app}\Ranalizator.exe"; IconFilename: "{app}\Ranalizator.ico"

[InstallDelete]
Type: files; Name: "{userprograms}\Ранализатор (универсальная версия).lnk"
Type: files; Name: "{userdesktop}\Ранализатор (универсальная версия).lnk"

[Code]
function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo,
  MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
var
  V: TWindowsVersion;
  OSName, Arch, Runtime: String;
begin
  GetWindowsVersionEx(V);
  if IsWin64 then Arch := 'x64 (64 бита)' else Arch := 'x86 (32 бита)';
  OSName := Format('Windows %d.%d', [V.Major, V.Minor]);
  if V.NTPlatform and (V.Major = 6) then begin
    if V.Minor = 2 then OSName := 'Windows 8';
    if V.Minor = 3 then OSName := 'Windows 8.1';
  end;
  if (V.Major = 10) and (V.Minor = 0) and (V.ProductType = 1) then begin
    if V.Build >= 22000 then OSName := 'Windows 11' else OSName := 'Windows 10';
  end;
  if InstallOnThisVersion('10.0.17763', '0') then begin
    if IsWin64 then Runtime := '44.12.2' else Runtime := '43.9.2';
  end else Runtime := '22.3.27';
  Result := 'Результат проверки системы' + NewLine + NewLine +
    OSName + ', сборка ' + IntToStr(V.Build) + NewLine +
    'Разрядность Windows: ' + Arch + NewLine + NewLine +
    'Выбрана версия приложения: Ранализатор для ' + Arch + NewLine +
    'Версия Electron: ' + Runtime + NewLine +
    'Папка установки: ' + ExpandConstant('{app}');
end;
