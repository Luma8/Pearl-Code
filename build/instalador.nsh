; Põe o comando "pearl" no PATH da pessoa, como o "code" do VS Code. Só o PATH do usuário, nunca o do sistema.
!macro pearlPath ACAO
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\bin\caminho.ps1" -${ACAO} "$INSTDIR\resources\bin"'
  Pop $0
  ; Avisa as janelas abertas; os terminais que já estavam abertos continuam com o PATH antigo.
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
!macroend

!macro customInstall
  !insertmacro pearlPath Adicionar
!macroend

!macro customUnInstall
  !insertmacro pearlPath Remover
!macroend
