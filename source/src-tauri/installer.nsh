; Tunepane was called Byco up to 1.7. Takes that app off first, so there's one copy and one
; Start menu entry. Settings, themes and the sign-in live elsewhere, and a silent uninstall keeps them.
!macro NSIS_HOOK_PREINSTALL
  Push $0
  Push $1
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Byco" "UninstallString"
  ReadRegStr $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Byco" "InstallLocation"
  ${If} $0 != ""
  ${AndIf} $1 != ""
    ; The location is stored in quotes, which _?= can't have.
    StrCpy $1 $1 "" 1
    StrCpy $1 $1 -1
    ${If} ${FileExists} "$1\uninstall.exe"
      ; _?= makes it wait, but then it can't delete itself.
      ExecWait '$0 /S _?=$1'
      Delete "$1\uninstall.exe"
      RMDir "$1"
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
!macroend
