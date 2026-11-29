# ---------------------------------------------------------------------------
# Custom NSIS hooks for the FuckTypora assisted (oneClick: false) installer.
#
# electron-builder picks this file up by itself: NsisTarget
# .computeCommonInstallerScriptHeader() calls
# packager.getResource(options.include, "installer.nsh"), which resolves to
# <buildResources>/installer.nsh and emits "!include <that path>" into the
# shared script header. The header is prepended to both the installer and the
# uninstaller compile.
#
# That include position is before templates/nsis/installer.nsi, so MUI2.nsh and
# LogicLib.nsh are not loaded yet at this point. Nothing that expands a MUI2 or
# LogicLib macro may sit at the top level here; every such statement lives
# inside a macro body and is only expanded where electron-builder inserts it:
#
#   customFinishPage -> templates/nsis/assistedInstaller.nsh (installer only)
#   customUnInstall  -> templates/nsis/uninstaller.nsh (uninstaller only)
# ---------------------------------------------------------------------------

# ProgID this installer owns for ".md". It is deliberately not the ProgID
# electron-builder generates from package.json "fileAssociations" - that one is
# the association entry's "name" ("Markdown Document") and is registered
# unconditionally by the generated registerFileAssociations macro. Reusing it
# would make the finish-page checkbox a no-op on a fresh install, and it is
# dropped by the stock unregisterFileAssociations hook on uninstall, which this
# file does not control.
!ifndef FT_MD_PROGID
  !define FT_MD_PROGID "io.fucktypora.editor.md"
!endif

!macro customFinishPage
  # Defining customFinishPage replaces the whole finish-page block in
  # assistedInstaller.nsh, so the stock "run FuckTypora" checkbox has to be
  # reproduced here. Body is the template's own StartApp
  # (assistedInstaller.nsh lines 51-61), guarded the same way.
  !ifndef HIDE_RUN_AFTER_FINISH
    Function FuckTyporaStartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd

    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "FuckTyporaStartApp"
  !endif

  # Second checkbox. MUI2 renders it checked unless
  # MUI_FINISHPAGE_SHOWREADME_NOTCHECKED is defined, and only calls this
  # function if the box is still checked when Finish is pressed
  # (MUI2 Pages/Finish.nsh: BM_GETCHECK, then Call "${MUI_FINISHPAGE_SHOWREADME_FUNCTION}").
  # That click is also why nothing of this happens on a silent install or an
  # auto-updater run: those never show the finish page.
  Function FuckTyporaSetMdDefault
    # Per-user on purpose. On Windows 10/11 the effective default program for
    # an extension is resolved from the current user's hive, so HKCU is also
    # the only hive where this has a chance against Typora. No elevation needed.
    # Paths come from $INSTDIR + ${APP_EXECUTABLE_FILENAME} rather than from
    # $appExe, because $appExe is only set inside the install section, which may
    # have run in the elevated inner instance.
    WriteRegStr HKCU `Software\Classes\${FT_MD_PROGID}` "" `Markdown 文档 (${PRODUCT_NAME})`
    WriteRegStr HKCU `Software\Classes\${FT_MD_PROGID}\DefaultIcon` "" `"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0`
    WriteRegStr HKCU `Software\Classes\${FT_MD_PROGID}\shell` "" `open`
    WriteRegStr HKCU `Software\Classes\${FT_MD_PROGID}\shell\open` "" `用 ${PRODUCT_NAME} 打开`
    WriteRegStr HKCU `Software\Classes\${FT_MD_PROGID}\shell\open\command` "" `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"`
    WriteRegStr HKCU `Software\Classes\.md` "" "${FT_MD_PROGID}"
    # Also list the ProgID in the "Open with" candidates, as the stock
    # APP_ASSOCIATE macro does.
    WriteRegNone HKCU `Software\Classes\.md\OpenWithProgids` "${FT_MD_PROGID}"

    # Windows 10/11 store the user's real choice in a hash-signed UserChoice
    # value, and an installer cannot produce that hash. While it exists it wins
    # over everything written above, so the only way the checkbox can do what it
    # says is to delete it and let Explorer fall back to HKCU\Software\Classes
    # \.md. That is a deliberate tradeoff: it throws away whatever app the user
    # had picked for .md before, and a later choice made in Settings or through
    # "Open with" -> "Always" will override this again. Ticking the box is the
    # consent for it. Skipping the delete would leave the checkbox silently
    # ineffective whenever another editor is already the default.
    DeleteRegKey HKCU `Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.md\UserChoice`

    !insertmacro UPDATEFILEASSOC
  FunctionEnd

  # The value is irrelevant - MUI2 only requires the define to exist to create
  # the checkbox, and ignores it because a function is set.
  !define MUI_FINISHPAGE_SHOWREADME ""
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "将 ${PRODUCT_NAME} 设为 .md 的默认打开方式"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION "FuckTyporaSetMdDefault"

  !insertmacro MUI_PAGE_FINISH
!macroend

# Uninstall hook, see templates/nsis/uninstaller.nsh
# ("!ifmacrodef customUnInstall" inside Section "un.*").
!macro customUnInstall
  # Undo only what the finish page wrote. The ".md" default value is dropped
  # when - and only when - it still points at our ProgID, so an association
  # another app owns is left alone.
  ReadRegStr $R4 HKCU `Software\Classes\.md` ""
  ${if} $R4 == "${FT_MD_PROGID}"
    DeleteRegValue HKCU `Software\Classes\.md` ""
  ${endif}
  DeleteRegValue HKCU `Software\Classes\.md\OpenWithProgids` "${FT_MD_PROGID}"
  DeleteRegKey HKCU `Software\Classes\${FT_MD_PROGID}`
  # Explorer\FileExts\.md\UserChoice is never touched here: recreating or
  # clearing it during uninstall would rewrite the user's current default-app
  # choice, which this installer has no claim over once the app is gone.
!macroend
