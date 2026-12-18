#define AppName "SAEED OS"
#define AppVersion "3.0"
#define AppPublisher "SAEED OS"
#define AppExeName "SAEED.Desktop.exe"
#define PublishDir "..\build\windows\publish"

[Setup]
AppId={{8D1D08E8-5B6D-4C8C-9EA8-7E5A7A9F3D30}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\SAEED OS
DefaultGroupName=SAEED OS
OutputDir=..\build\installer
OutputBaseFilename=SAEED-OS-Desktop-3.0-Setup
ArchitecturesInstallIn64BitMode=x64
ArchitecturesAllowed=x64
PrivilegesRequired=lowest
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
Uninstallable=yes

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{group}\SAEED OS"; Filename: "{app}\{#AppExeName}"
Name: "{autodesktop}\SAEED OS"; Filename: "{app}\{#AppExeName}"

[Run]
Filename: "{app}\{#AppExeName}"; Description: "تشغيل SAEED OS"; Flags: nowait postinstall skipifsilent
