using System;
using System.IO;
using System.Windows.Forms;
using System.Diagnostics;
using System.Reflection;
using Microsoft.Win32;
[assembly: AssemblyTitle("合筌 · GROUP WORK")]
[assembly: AssemblyProduct("GROUP WORK")]
[assembly: AssemblyVersion("0.9.2.0")]
class Launcher {
    static bool Usable(string path){
        if(!File.Exists(path))return false;
        var version=FileVersionInfo.GetVersionInfo(path);
        return version.FileMajorPart>=24;
    }
    static string FindNode() {
        string portable=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,@"runtime\node.exe");
        if(Usable(portable))return portable;
        string exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"nodejs\node.exe");
        if(Usable(exe))return exe;
        string reg = (string)Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Node.js","InstallPath",null);
        if(reg!=null && Usable(Path.Combine(reg,"node.exe")))return Path.Combine(reg,"node.exe");
        foreach(string entry in (Environment.GetEnvironmentVariable("PATH")??"").Split(';')){
            string folder=entry.Trim().Trim('"');
            if(!Path.IsPathRooted(folder))continue;
            string n=Path.Combine(folder,"node.exe");
            if(Usable(n))return n;
        }
        throw new Exception("请使用自带 Node.js 的便携包，或安装 Node.js 24 及以上版本。");
    }
    [STAThread]
    static int Main(string[] args){
        bool check = args.Length == 1 && args[0] == "--check";
        try {
            string root=AppDomain.CurrentDomain.BaseDirectory;
            foreach (var file in new [] { @"server\main.mjs", @"server\archives.mjs", @"server\native-history.mjs", @"public\index.html", @"public\app.js", @"public\app.css", @"public\import-worker.js", "memory.mjs", "workflow.mjs", @"server\workflow.mjs", "models.mjs", @"server\providers.mjs" })
                if(!File.Exists(Path.Combine(root,file)))throw new Exception("缺少程序文件。请先完整解压合筌文件夹，再运行此启动器。");
            var config=new ProcessStartInfo(FindNode(), check ? "--check server/main.mjs" : "server/main.mjs --open");
            config.WorkingDirectory=root;
            config.UseShellExecute=false;
            config.CreateNoWindow=true;
            config.RedirectStandardError=check;
            using (var server=Process.Start(config)){
                if(check){server.WaitForExit();return server.ExitCode;}
                if(server.WaitForExit(2300) && server.ExitCode!=0)
                    throw new Exception("启动失败。请确认 Node.js 版本与本机端口，或使用 start.cmd 查看详细提示。");
            }
            return 0;
        }catch(Exception e){ if(!check)MessageBox.Show(e.Message,"合筌",MessageBoxButtons.OK,MessageBoxIcon.Error); return 1; }
    }
}
