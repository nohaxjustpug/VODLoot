Unicode true
ManifestDPIAware true
RequestExecutionLevel user
!include "MUI2.nsh"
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
!define MUI_FINISHPAGE_TEXT "Choose Continue with Trial for a quick tour and a sample project. You can uninstall later in Settings > Apps > Installed apps or by running Setup again."
!define MUI_WELCOMEFINISHPAGE_BITMAP "${ART}"
!define MUI_ABORTWARNING
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Quit VODLoot before continuing. Removing the app leaves your saved projects and original recordings in place."
Var Installed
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
  StrCpy $Installed 0
  ${If} ${FileExists} "$INSTDIR"
    !insertmacro VerifyInstalled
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
    ${NSD_SetText} $3 "&Uninstall"
    ${NSD_CreateLabel} 10u 10u 94% 24u "VODLoot is installed on this PC"
  ${Else}
    ${NSD_CreateLabel} 10u 10u 94% 24u "Install VODLoot for your Windows account"
  ${EndIf}
  Pop $1
  CreateFont $2 "Segoe UI" 13 500
  SendMessage $1 ${WM_SETFONT} $2 1
  SetCtlColors $1 B69BFF 161619
  ${If} $Installed == 1
    ${NSD_CreateLabel} 10u 42u 94% 36u "Quit VODLoot, then choose Uninstall to review and confirm removal. Saved projects and original recordings stay on this PC."
  ${Else}
    ${NSD_CreateLabel} 10u 42u 94% 36u "Recordings stay on this PC. Leave at least 4 GiB free after setup. Choose Continue with Trial when the app opens."
  ${EndIf}
  Pop $1
  SetCtlColors $1 F5F5F7 161619
  ${If} $Installed == 1
    ${NSD_CreateLabel} 10u 82u 94% 32u "To install a new copy, reopen this setup file after uninstalling. Choose Cancel to keep the current app."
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

Function IntroLeave
  ${If} $Installed == 1
    !insertmacro VerifyInstalled
    ClearErrors
    Exec '"$INSTDIR\Uninstall.exe"'
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONSTOP "Could not open the uninstaller. Check Settings > Apps > Installed apps."
      Abort
    ${EndIf}
    Quit
  ${EndIf}
FunctionEnd

Section
  ${If} ${FileExists} "$INSTDIR"
    MessageBox MB_OK|MB_ICONSTOP "The VODLoot folder already exists. Run Setup again to review it."
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR"
  SetOverwrite off
  File /r "${APP}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\VODLoot Beta.lnk" "$INSTDIR\VODLoot.exe"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "VODLoot Beta"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\VODLoot.exe"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
SectionEnd

Function un.onInit
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\VODLoot Beta"
  !insertmacro VerifyInstalled
FunctionEnd

Section "Uninstall"
  !insertmacro VerifyInstalled
  !include "${REMOVEFILES}"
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
