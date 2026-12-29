Unicode true
ManifestDPIAware true
RequestExecutionLevel user
!include "MUI2.nsh"
!include "WordFunc.nsh"
AllowSkipFiles off
!include "x64.nsh"
!include "WinVer.nsh"
Name "VODLoot Beta"
OutFile "${OUTPUT}"
Icon "${MARK}"
UninstallIcon "${MARK}"
BrandingText "VODLoot · Private beta"
Caption "VODLoot Setup"
SetCompressor /SOLID lzma
SetCompressorDictSize 16
CRCCheck force
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "VODLoot"
VIAddVersionKey "FileDescription" "VODLoot Beta Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "VODLoot"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\VODLootBeta"
!define MUI_ICON "${MARK}"
!define MUI_UNICON "${MARK}"
!define MUI_BGCOLOR "161619"
!define MUI_TEXTCOLOR "F5F5F7"
!define MUI_INSTFILESPAGE_COLORS "B69BFF 161619"
!define MUI_FINISHPAGE_RUN "$INSTDIR\VODLoot.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open VODLoot"
!define MUI_FINISHPAGE_TEXT "VODLoot ${VERSION} is ready. Open the app to continue. Remove it later in Settings > Apps > Installed apps or by running Setup again."
!define MUI_WELCOMEFINISHPAGE_BITMAP "${ART}"
!define MUI_ABORTWARNING
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Quit VODLoot before continuing. Removing the app leaves your saved projects and original recordings in place."
Var Installed
Var Current
Var Target
Var Stage
Var Staged
Var Previous
Var RemoveButton
!include "${REMOVEFILES}"
Page custom Intro IntroLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Only allow a current-user install in the fixed folder. Never run registry text.
!macro SafePath PATH MASK
  System::Call 'kernel32::GetFileAttributesW(w "${PATH}") i.r8'
  IntOp $8 $8 & 0x410
  ${If} $8 <> ${MASK}
    MessageBox MB_OK|MB_ICONSTOP "Setup could not verify the VODLoot files. No changes were made."
    Abort
  ${EndIf}
!macroend

!macro VerifyInstalled
  ReadRegStr $7 HKCU "${REGKEY}" "UninstallString"
  ReadRegStr $8 HKCU "${REGKEY}" "DisplayName"
  ReadRegStr $9 HKCU "${REGKEY}" "DisplayIcon"
  ${If} $7 != '"$INSTDIR\Uninstall.exe"'
  ${OrIf} $8 != "VODLoot Beta"
  ${OrIf} $9 != "$INSTDIR\VODLoot.exe"
    MessageBox MB_OK|MB_ICONSTOP "This folder does not match a registered VODLoot installation. Check Settings > Apps > Installed apps before continuing."
    Abort
  ${EndIf}
  !insertmacro SafePath "$LOCALAPPDATA\Programs" 0x10
  !insertmacro SafePath "$INSTDIR" 0x10
  !insertmacro SafePath "$INSTDIR\VODLoot.exe" 0
  !insertmacro SafePath "$INSTDIR\Uninstall.exe" 0
  ReadRegStr $7 HKCU "${REGKEY}" "InstallLocation"
  StrCmp $7 "$INSTDIR" +2
    Abort
  ReadRegStr $7 HKCU "${REGKEY}" "DisplayVersion"
  ClearErrors
  GetDLLVersion "$INSTDIR\VODLoot.exe" $8 $9
  IfErrors 0 +2
    Abort
  IntOp $4 $8 >> 16
  IntOp $5 $8 & 0xFFFF
  IntOp $6 $9 >> 16
  StrCmp $7 "$4.$5.$6" +2
    Abort
  ${If} $Current != ""
  ${AndIf} $Current != $7
    MessageBox MB_OK|MB_ICONSTOP "The installed version changed. Close Setup and open it again."
    Abort
  ${EndIf}
  StrCpy $Current $7
!macroend

Function .onInit
  ${IfNot} ${IsNativeAMD64}
  ${OrIfNot} ${AtLeastWin11}
    MessageBox MB_OK|MB_ICONSTOP "This beta requires Windows 11 on an Intel or AMD 64-bit PC."
    Abort
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\VODLoot Beta"
  ${If} ${FileExists} "$LOCALAPPDATA\Programs"
    !insertmacro SafePath "$LOCALAPPDATA\Programs" 0x10
  ${EndIf}
  StrCpy $Target "$INSTDIR"
  System::Call 'kernel32::GetCurrentProcessId() i.r1'
  StrCpy $Stage "$Target.stage-${VERSION}-$1"
  StrCpy $Staged 0
  StrCpy $Previous "$Target.previous-${VERSION}"
  StrCpy $Installed 0
  ${If} ${FileExists} "$INSTDIR"
    !insertmacro VerifyInstalled
    ${VersionCompare} "$Current" "${VERSION}" $0
    ${If} $0 == 1
      MessageBox MB_OK|MB_ICONSTOP "A newer version of VODLoot is already installed. Keep using $Current."
      Abort
    ${EndIf}
    StrCpy $Installed 1
    IfSilent 0 +2
      Abort
  ${EndIf}
FunctionEnd

Function Intro
  !insertmacro MUI_HEADER_TEXT "VODLoot for Windows" "Version ${VERSION} · Private beta"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  SetCtlColors $0 F5F5F7 161619
  ${If} $Installed == 1
    GetDlgItem $3 $HWNDPARENT 1
    ${If} $Current == "${VERSION}"
      ${NSD_SetText} $3 "&Uninstall"
      ${NSD_CreateLabel} 10u 10u 94% 24u "VODLoot $Current is installed"
    ${Else}
      ${NSD_SetText} $3 "&Update"
      ${NSD_CreateLabel} 10u 10u 94% 24u "Update VODLoot from $Current to ${VERSION}"
    ${EndIf}
  ${Else}
    ${NSD_CreateLabel} 10u 10u 94% 24u "Install VODLoot for your Windows account"
  ${EndIf}
  Pop $1
  CreateFont $2 "Segoe UI" 13 500
  SendMessage $1 ${WM_SETFONT} $2 1
  SetCtlColors $1 B69BFF 161619
  ${If} $Installed == 1
    ${If} $Current == "${VERSION}"
      ${NSD_CreateLabel} 10u 42u 94% 36u "Quit VODLoot, then choose Uninstall to review and confirm removal. Saved projects and original recordings stay on this PC."
    ${Else}
      ${NSD_CreateLabel} 10u 42u 94% 36u "Finish any exports and quit VODLoot. Choose Update to keep your projects, saved settings and account on this computer."
    ${EndIf}
  ${Else}
    ${NSD_CreateLabel} 10u 42u 94% 36u "Recordings stay on this PC. Leave at least 4 GiB free after setup. Choose Continue with Trial when the app opens."
  ${EndIf}
  Pop $1
  SetCtlColors $1 F5F5F7 161619
  ${If} $Installed == 1
    ${If} $Current == "${VERSION}"
      ${NSD_CreateLabel} 10u 82u 94% 32u "Choose Cancel to keep the current app."
    ${Else}
      ${NSD_CreateButton} 10u 82u 100u 20u "Uninstall instead..."
      Pop $RemoveButton
      ${NSD_OnClick} $RemoveButton RemoveClicked
      ${NSD_CreateLabel} 118u 84u 155u 30u "Opens a separate confirmation."
    ${EndIf}
  ${Else}
    ${NSD_CreateLabel} 10u 82u 94% 32u "Your Windows login protects your encrypted workspace. We recommend Device Encryption or BitLocker for extra protection."
  ${EndIf}
  Pop $1
  SetCtlColors $1 F5F5F7 161619
  ${NSD_CreateLabel} 10u 119u 94% 20u "Installed for the current Windows account"
  Pop $1
  SetCtlColors $1 AAAAB4 161619
  nsDialogs::Show
FunctionEnd

Function RemoveClicked
  Pop $0
  Call RemoveInstead
FunctionEnd

Function RemoveInstead
  !insertmacro VerifyInstalled
  ClearErrors
  Exec '"$INSTDIR\Uninstall.exe"'
  IfErrors 0 +3
    MessageBox MB_OK|MB_ICONSTOP "Could not open the uninstaller. Check Settings > Apps > Installed apps."
    Abort
  Quit
FunctionEnd

Function CheckClosed
  !insertmacro VerifyInstalled
  ; Opening with write access and no sharing rejects a running image.
  System::Call 'kernel32::CreateFileW(w "$INSTDIR\VODLoot.exe", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p.r0'
  ${If} $0 = -1
    MessageBox MB_OK|MB_ICONSTOP "Quit VODLoot and finish all exports, then try the update again."
    Abort
  ${EndIf}
  System::Call 'kernel32::CloseHandle(p r0)'
FunctionEnd

Function IntroLeave
  ${If} $Installed == 1
    ${If} $Current == "${VERSION}"
      Call RemoveInstead
    ${Else}
      Call CheckClosed
    ${EndIf}
  ${EndIf}
FunctionEnd

; Cleanup accepts only a fixed sibling of the app. Never follow a junction,
; enumerate an untrusted manifest or remove a directory recursively.
Function CleanupManaged
  !insertmacro SafePath "$LOCALAPPDATA\Programs" 0x10
  !insertmacro SafePath "$INSTDIR" 0x10
  !insertmacro CheckManagedFolders
  Delete "$INSTDIR\VODLoot.exe"
  Delete "$INSTDIR\Uninstall.exe"
  ${If} $INSTDIR == $Previous
  ${AndIf} $Current == "0.2.6"
    !insertmacro RemoveLegacy026
  ${EndIf}
  !insertmacro RemoveManagedAssets
  RMDir "$INSTDIR"
  ${If} ${FileExists} "$INSTDIR"
    MessageBox MB_OK "Setup kept additional files in $INSTDIR."
  ${EndIf}
  ClearErrors
FunctionEnd

Function .onInstFailed
  ; A second lock check may fail if the app reopened during extraction.
  ${If} $Staged == 1
  ${AndIfNot} ${FileExists} "$Previous"
    SetOutPath "$LOCALAPPDATA\Programs"
    StrCpy $INSTDIR $Stage
    Call CleanupManaged
    StrCpy $INSTDIR $Target
  ${EndIf}
FunctionEnd

Section
  CreateDirectory "$LOCALAPPDATA\Programs"
  !insertmacro SafePath "$LOCALAPPDATA\Programs" 0x10
  ${If} ${FileExists} "$Previous"
  ${OrIf} ${FileExists} "$Stage"
    MessageBox MB_OK|MB_ICONSTOP "A previous update folder remains. Contact support before trying again."
    Abort
  ${EndIf}
  ; Reserve a new, empty folder next to the installation on the same volume.
  System::Call 'kernel32::CreateDirectoryW(w "$Stage", p 0) i.r0'
  StrCmp $0 1 +2
    Abort
  StrCpy $INSTDIR $Stage
  !insertmacro SafePath "$INSTDIR" 0x10
  ClearErrors
  SetOutPath "$INSTDIR"
  IfErrors failed
  SetOverwrite off
  File /r "${APP}/*"
  IfErrors failed
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors failed
  SetOutPath "$LOCALAPPDATA\Programs"
  IfErrors failed
  !insertmacro CheckManagedFolders
  !insertmacro SafePath "$INSTDIR\VODLoot.exe" 0
  !insertmacro SafePath "$INSTDIR\Uninstall.exe" 0
  StrCpy $Staged 1
  StrCpy $INSTDIR $Target
  ${If} $Installed == 1
    ; Check again after extraction. No existing executable runs during update.
    Call CheckClosed
    !insertmacro CheckManagedFolders
    ClearErrors
    Rename "$Target" "$Previous"
    IfErrors failed
    Rename "$Stage" "$Target"
    IfErrors rollback
    StrCpy $Staged 0
    ; Existing shortcuts and uninstall paths already point at the fixed folder.
    WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
    IfErrors undoNew
    StrCpy $INSTDIR $Previous
    Call CleanupManaged
    StrCpy $INSTDIR $Target
    Goto done
  ${EndIf}
  ClearErrors
  Rename "$Stage" "$Target"
  IfErrors failed
  StrCpy $Staged 0
  CreateShortcut "$SMPROGRAMS\VODLoot Beta.lnk" "$INSTDIR\VODLoot.exe"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "VODLoot Beta"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\VODLoot.exe"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
  IfErrors 0 done
  DeleteRegKey HKCU "${REGKEY}"
  Delete "$SMPROGRAMS\VODLoot Beta.lnk"
  Call CleanupManaged
  Abort
undoNew:
  ClearErrors
  Rename "$Target" "$Stage"
  IfErrors recovery
rollback:
  ClearErrors
  Rename "$Previous" "$Target"
  IfErrors recovery
failed:
  StrCpy $Staged 0
  SetOutPath "$LOCALAPPDATA\Programs"
  StrCpy $INSTDIR $Stage
  Call CleanupManaged
  MessageBox MB_OK|MB_ICONSTOP "Setup could not finish. Check available space and close VODLoot before trying again."
  Abort
recovery:
  MessageBox MB_OK|MB_ICONSTOP "Setup could not finish restoring the app. Keep $Previous and contact support@vodloot.com. Your workspace is separate."
  Abort
done:
  SetOutPath "$INSTDIR"
SectionEnd

Function un.onInit
  StrCpy $Current "${VERSION}"
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\VODLoot Beta"
  !insertmacro VerifyInstalled
FunctionEnd

Section "Uninstall"
  !insertmacro VerifyInstalled
  !insertmacro CheckManagedFolders
  ClearErrors
  Delete "$INSTDIR\VODLoot.exe"
  IfErrors 0 +3
    MessageBox MB_OK|MB_ICONSTOP "Close VODLoot before removing it."
    Abort
  !insertmacro RemoveManagedAssets
  Delete "$SMPROGRAMS\VODLoot Beta.lnk"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${REGKEY}"
SectionEnd
