; Sedge's Windows installer (Inno Setup 6), built by scripts/package.ts from the app's folder:
;
;   ISCC.exe /DAppVersion=0.18.0 /DSourceDir=<the app's folder> /DOutputDir=<out> /DOutputName=<name> sedge.iss
;
; Per user, with no administrator prompt: into %LOCALAPPDATA%\Programs\Sedge, where the app's own
; updater can replace it. A Start menu shortcut, a desktop one if you tick it, and an uninstaller
; in Apps & features, which offers to stop sedge and leaves your sedge (~\.sedge) where it is.

#ifndef AppVersion
  #error Pass /DAppVersion=<version>
#endif

[Setup]
AppId={{6E1E0F5C-3B5B-4E52-9A8F-5D2C1A7B9E31}
AppName=Sedge
AppVersion={#AppVersion}
AppVerName=Sedge {#AppVersion}
AppPublisher=sedge
AppPublisherURL=https://sedge.sh
AppSupportURL=https://sedge.sh/docs/desktop
DefaultDirName={localappdata}\Programs\Sedge
DefaultGroupName=Sedge
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename={#OutputName}
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\Sedge.exe
UninstallDisplayName=Sedge
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Sedge"; Filename: "{app}\Sedge.exe"
Name: "{userdesktop}\Sedge"; Filename: "{app}\Sedge.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Sedge.exe"; Description: "Open Sedge"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; What NSH registered for the app (its notifications' AppUserModelID and the class a pressed one
; starts): removed, so Settings stops listing it and an old notification doesn't start a removed app.
Filename: "{app}\Sedge.exe"; Parameters: "--nsh-unregister"; RunOnceId: "NshUnregister"; Flags: waituntilterminated

[Code]
// Uninstalling: the app goes, your sedge (~\.sedge: settings, memory, conversations) stays. If
// the sedge inside the app is running, it can be stopped first, or left running until you sign
// out.
function InitializeUninstall(): Boolean;
var
  Code: Integer;
begin
  Result := True;
  if FileExists(ExpandConstant('{app}\sedge\sedge.exe')) then
    if MsgBox('Stop sedge too?' + #13#10#13#10 +
              'Sedge keeps working in the background. Stop it now, so its files can be removed?' + #13#10 +
              'Your sedge folder (' + ExpandConstant('{%USERPROFILE}') + '\.sedge) stays either way: ' +
              'remove it with "sedge uninstall" if you want it gone.',
              mbConfirmation, MB_YESNO) = IDYES then
      Exec(ExpandConstant('{app}\sedge\sedge.exe'), 'stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;
