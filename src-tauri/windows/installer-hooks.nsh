!define MUI_LANGDLL_ALLLANGUAGES
!define MUI_LANGDLL_WINDOWTITLE "Anvil Space"
!define MUI_LANGDLL_INFO "Language / Idioma / Langue / 语言 / Язык"

; Tauri includes hooks before MUI_LANGUAGE defines the language constants.
LangString AnvilCloseMcp 1033 "Close any MCP client using this installation, then run the installer again."
LangString AnvilCloseMcp 1046 "Feche os clientes MCP que usam esta instalação e execute o instalador novamente."
LangString AnvilCloseMcp 1036 "Fermez les clients MCP qui utilisent cette installation, puis relancez le programme d’installation."
LangString AnvilCloseMcp 1034 "Cierra los clientes MCP que usen esta instalación y vuelve a ejecutar el instalador."
LangString AnvilCloseMcp 2052 "请关闭正在使用此安装目录的所有 MCP 客户端，然后重新运行安装程序。"
LangString AnvilCloseMcp 1049 "Закройте все клиенты MCP, использующие эту установку, и снова запустите программу установки."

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
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(AnvilCloseMcp)"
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

!macro NSIS_HOOK_POSTINSTALL
  ; Silent installs skip the language dialog. Remember the resolved language
  ; so a future passive update does not stop at the first-run prompt.
  ${If} ${Silent}
    ReadRegStr $R0 "${MUI_LANGDLL_REGISTRY_ROOT}" "${MUI_LANGDLL_REGISTRY_KEY}" "${MUI_LANGDLL_REGISTRY_VALUENAME}"
    ${If} $R0 == ""
      WriteRegStr "${MUI_LANGDLL_REGISTRY_ROOT}" "${MUI_LANGDLL_REGISTRY_KEY}" "${MUI_LANGDLL_REGISTRY_VALUENAME}" $LANGUAGE
    ${EndIf}
  ${EndIf}
!macroend
