!macro AnvilWaitForMcp
  ${If} ${FileExists} "$INSTDIR\anvil-space-mcp.exe"
    StrCpy $R4 1
    !insertmacro RestartManager_StartSession $R0
    ${If} $R0 != ""
      !insertmacro RestartManager_RegisterFile $R0 "$INSTDIR\anvil-space-mcp.exe"
      ${If} $0 = 0
        System::Call 'RSTRTMGR::RmGetList(p R0, *i .r1, *i .r2, p 0, *i .r3) i .R4'
      ${EndIf}
      !insertmacro RestartManager_EndSession $R0
    ${EndIf}
    ${If} $R4 != 0
      IfSilent +2
      MessageBox MB_OK|MB_ICONEXCLAMATION "Close any MCP client using this installation, then run the installer again."
      SetErrorLevel 5
      Abort
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro AnvilWaitForMcp
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro AnvilWaitForMcp
!macroend
