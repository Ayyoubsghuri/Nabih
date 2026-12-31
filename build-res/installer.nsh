; "nabih" in cmd, and "Open Nabih here" on a right click in a folder. For this user only.
!macro customInstall
  nsExec::Exec '"$INSTDIR\resources\app\bin\node\node.exe" "$INSTDIR\resources\app\cli\install.mjs"'
  Pop $0
  WriteRegStr HKCU "Software\Classes\Directory\shell\Nabih" "" "Open Nabih here"
  WriteRegStr HKCU "Software\Classes\Directory\shell\Nabih" "Icon" "$INSTDIR\Nabih.exe"
  WriteRegStr HKCU "Software\Classes\Directory\shell\Nabih\command" "" '"$INSTDIR\resources\app\bin\node\node.exe" "$INSTDIR\resources\app\cli\nabih.mjs" --window "%V."'
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\Nabih" "" "Open Nabih here"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\Nabih" "Icon" "$INSTDIR\Nabih.exe"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\Nabih\command" "" '"$INSTDIR\resources\app\bin\node\node.exe" "$INSTDIR\resources\app\cli\nabih.mjs" --window "%V."'
!macroend

!macro customUnInstall
  ; An update removes the old version first: the command stays then.
  ${ifNot} ${isUpdated}
    nsExec::Exec '"$INSTDIR\resources\app\bin\node\node.exe" "$INSTDIR\resources\app\cli\install.mjs" --remove'
    Pop $0
    DeleteRegKey HKCU "Software\Classes\Directory\shell\Nabih"
    DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\Nabih"
  ${endIf}
!macroend
