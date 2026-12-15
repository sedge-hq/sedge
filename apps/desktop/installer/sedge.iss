; Sedge's Windows installer (Inno Setup 6), built by scripts/package.ts from the app's folder:
;
;   ISCC.exe /DAppVersion=0.18.0 /DSourceDir=<the app's folder> /DOutputDir=<out> /DOutputName=<name> sedge.iss
;
; Per user, with no administrator prompt: into %LOCALAPPDATA%\Programs\Sedge, where the app's own
; updater can replace it. A Start menu shortcut, a desktop one if you tick it, and an uninstaller
; in Apps & features. Uninstalling never starts the app: it closes the app and its chat processes,
; then (asked first, unless silent) removes sedge's start at login and stops the sedge inside the
; app, then removes what NSH registered for the app and the install folder, and leaves your sedge
; (~\.sedge) where it is. The app's own settings
; (%APPDATA%\sh.sedge.desktop) go only when you say so, or with /REMOVESETTINGS when silent.
; scripts/installer-check.ts installs and uninstalls it silently in CI.

#ifndef AppVersion
  #error Pass /DAppVersion=<version>
#endif

#define AppId "sh.sedge.desktop"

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
MinVersion=10.0.17763
OutputDir={#OutputDir}
OutputBaseFilename={#OutputName}
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\Sedge.exe
UninstallDisplayName=Sedge
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
#ifdef SedgeSign
SignTool=sedge
SignedUninstaller=yes
#endif

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: unchecked

[InstallDelete]
; The previous version's bundle and assets: a file it had and this one hasn't must not stay.
Type: filesandordirs; Name: "{app}\nsh"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
; The app's id as the shortcuts' AppUserModelID, as NSH's own installer does: the taskbar groups
; the app by it and its notifications show under it.
Name: "{userprograms}\Sedge"; Filename: "{app}\Sedge.exe"; AppUserModelID: "{#AppId}"
Name: "{userdesktop}\Sedge"; Filename: "{app}\Sedge.exe"; AppUserModelID: "{#AppId}"; Tasks: desktopicon

[Run]
Filename: "{app}\Sedge.exe"; Description: "Open Sedge"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; What the app or its updater left in the install folder: the folder goes whole.
Type: filesandordirs; Name: "{app}"

[Code]
const
  RunKey = 'Software\Microsoft\Windows\CurrentVersion\Run';

var
  StopSedge: Boolean;
  RemoveSettings: Boolean;

function CmdTailHas(const Flag: String): Boolean;
begin
  Result := Pos(Uppercase(Flag), Uppercase(GetCmdTail)) > 0;
end;

// PowerShell, hidden, waited for. Paths in Script are single-quoted ('' inside).
procedure PowerShell(const Script: String);
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
       '-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "' + Script + '"',
       '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function Quoted(const Path: String): String;
begin
  Result := Path;
  StringChangeEx(Result, '''', '''''', True);
  Result := '''' + Result + '''';
end;

// Asked before anything is removed (silent: sedge is stopped, the settings stay unless
// /REMOVESETTINGS). Never starts Sedge.exe: an uninstaller that did opened the app's window.
function InitializeUninstall(): Boolean;
begin
  Result := True;
  StopSedge := True;
  RemoveSettings := CmdTailHas('/REMOVESETTINGS');
  if UninstallSilent() then
    Exit;
  if FileExists(ExpandConstant('{app}\sedge\sedge.exe')) then
    StopSedge := MsgBox('Stop sedge too?' + #13#10#13#10 +
      'The sedge inside the app may be working in the background. Stop it now, so its files ' +
      'can be removed? If you keep it running, it stays until you sign out, and its files ' +
      'are removed after a restart.' + #13#10#13#10 +
      'Your sedge folder (' + ExpandConstant('{%USERPROFILE}') + '\.sedge: chats, memory, ' +
      'settings) stays either way: remove it with "sedge uninstall" if you want it gone.',
      mbConfirmation, MB_YESNO) = IDYES;
  RemoveSettings := MsgBox('Also remove the app''s own settings?' + #13#10#13#10 +
    'The window, drafts and projects the app remembers (' +
    ExpandConstant('{userappdata}') + '\{#AppId}). Your sedge folder is not touched.',
    mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
end;

// The app itself (only this installation's Sedge.exe, never a sedge.exe of yours): asked to
// close, then ended after 5 seconds; then its chat processes (this installation's sedge.exe in
// `--mode rpc`), which would otherwise start sedge again once it's stopped. First, so nothing
// of the app's is left to bring sedge back.
procedure CloseApp();
begin
  PowerShell('$app = ' + Quoted(ExpandConstant('{app}\Sedge.exe')) + '; ' +
    '$sedge = ' + Quoted(ExpandConstant('{app}\sedge\sedge.exe')) + '; ' +
    '$ps = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $app }); ' +
    '$ps | ForEach-Object { [void]$_.CloseMainWindow() }; ' +
    '$ps | ForEach-Object { if (-not $_.WaitForExit(5000)) { $_.Kill() } }; ' +
    'Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { ' +
    '$_.ExecutablePath -eq $sedge -and $_.CommandLine -like ''*--mode rpc*'' } | ' +
    'ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }');
end;

// The sedge inside the app, stopped with its own command (30 seconds at most), then whatever
// still runs from the installation ended, twice a couple of seconds apart in case one was on its
// way up.
procedure StopBundledSedge();
var
  Sedge: String;
begin
  Sedge := ExpandConstant('{app}\sedge\sedge.exe');
  if FileExists(Sedge) then
    PowerShell('$p = Start-Process -FilePath ' + Quoted(Sedge) + ' -ArgumentList ''stop'' ' +
      '-WindowStyle Hidden -PassThru; if (-not $p.WaitForExit(30000)) { $p.Kill() }');
  PowerShell('$dir = ' + Quoted(ExpandConstant('{app}') + '\') + '; ' +
    'foreach ($round in 1..2) { ' +
    'Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and ' +
    '$_.Path.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) } | ' +
    'ForEach-Object { $_.Kill(); [void]$_.WaitForExit(5000) }; Start-Sleep -Seconds 2 }');
end;

// What NSH registered for the app: its notifications' AppUserModelID and the COM class a pressed
// notification starts, and its login item when it starts this installation.
procedure RemoveRegistrations();
var
  Activator, Command: String;
begin
  if RegQueryStringValue(HKEY_CURRENT_USER, 'Software\Classes\AppUserModelId\{#AppId}',
                         'CustomActivator', Activator) and (Activator <> '') then
    RegDeleteKeyIncludingSubkeys(HKEY_CURRENT_USER, 'Software\Classes\CLSID\' + Activator);
  RegDeleteKeyIncludingSubkeys(HKEY_CURRENT_USER, 'Software\Classes\AppUserModelId\{#AppId}');
  if RegQueryStringValue(HKEY_CURRENT_USER, RunKey, '{#AppId}', Command) and
     (Pos(Uppercase(ExpandConstant('{app}\Sedge.exe')), Uppercase(Command)) > 0) then
    RegDeleteValue(HKEY_CURRENT_USER, RunKey, '{#AppId}');
end;

// sedge's own start at login (`sedge start --service` on Windows) when it starts this
// installation's sedge, which is going: it would fail at every sign-in.
procedure RemoveSedgeLogin();
var
  Command, Script, Text: String;
  Lines: TArrayOfString;
  I: Integer;
begin
  if not RegQueryStringValue(HKEY_CURRENT_USER, RunKey, 'sedge', Command) then
    Exit;
  Script := ExpandConstant('{%USERPROFILE}\.sedge\start-at-login.vbs');
  Text := '';
  if LoadStringsFromFile(Script, Lines) then
    for I := 0 to GetArrayLength(Lines) - 1 do
      Text := Text + Lines[I];
  if Pos(Uppercase(ExpandConstant('{app}\sedge\sedge.exe')), Uppercase(Text)) > 0 then
  begin
    RegDeleteValue(HKEY_CURRENT_USER, RunKey, 'sedge');
    DeleteFile(Script);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  // In order: the app (nothing left to start sedge again), sign-in's entry (nothing to start it
  // at the next one), then sedge.
  if CurUninstallStep = usUninstall then
  begin
    CloseApp();
    if StopSedge then
    begin
      RemoveSedgeLogin();
      StopBundledSedge();
    end;
    RemoveRegistrations();
  end;
  if (CurUninstallStep = usPostUninstall) and RemoveSettings then
  begin
    DelTree(ExpandConstant('{userappdata}\{#AppId}'), True, True, True);
    DelTree(ExpandConstant('{localappdata}\{#AppId}'), True, True, True);
  end;
end;
