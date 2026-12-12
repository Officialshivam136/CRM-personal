' Desktop shortcut target: starts the CRM if it isn't running, then opens it in the browser.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
url = "http://localhost:3100"

Function Running()
  On Error Resume Next
  Set req = CreateObject("MSXML2.ServerXMLHTTP")
  req.setTimeouts 1000, 1000, 1000, 2000
  req.open "GET", url & "/api/auth/status", False
  req.send
  Running = (Err.Number = 0)
  If Running Then Running = (req.status = 200)
  On Error GoTo 0
End Function

If Not Running() Then
  sh.Run "wscript.exe """ & fso.GetParentFolderName(WScript.ScriptFullName) & "\start-hidden.vbs""", 0, False
  For i = 1 To 40
    WScript.Sleep 500
    If Running() Then Exit For
  Next
End If

If Running() Then
  sh.Run url
Else
  MsgBox "Shivam-CRM could not start. Look at data\server.log in the CRM folder.", vbExclamation, "Shivam-CRM"
End If
