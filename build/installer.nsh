; Custom NSIS hooks for Morphe Media Toolkit
; Note: Uses per-user (HKCU) install cleanly without forcing file associations.
; Uninstaller asks the user whether to retain or remove settings, logs, downloaded models, and job history.

!macro customUnInstall
  ; Clean any opt-in HKCU file associations created from Morphe Settings
  DeleteRegKey HKCU "Software\Classes\Morphe.MediaFile"

  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION \
      "Do you want to remove Morphe user data as well?$\r$\n$\r$\nChoose YES to delete settings, job history, logs, cached previews, and downloaded AI models in %APPDATA%\morphe.$\r$\nChoose NO to keep your settings and models." \
      IDNO skip_user_data_removal
    RMDir /r "$APPDATA\morphe"
    RMDir /r "$LOCALAPPDATA\morphe"
    skip_user_data_removal:
  ${endif}
!macroend
