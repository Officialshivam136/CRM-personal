' Starts Shivam-CRM with no console window. Output goes to data\server.log.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = root
If Not fso.FolderExists(root & "\data") Then fso.CreateFolder(root & "\data")
sh.Environment("Process")("PORT") = "3100"
sh.Environment("Process")("HOST") = "127.0.0.1"
sh.Run "cmd /c node node_modules\tsx\dist\cli.mjs server\index.ts >> data\server.log 2>&1", 0, True
